import type {SkippedFiles} from '../files/skippedFiles';
import {SERVICE_EXTENSION} from '../locations/fileStore';
import {InTurn} from '@core/common/inTurn';
import type {
  LibrarySong,
  ServiceEntry,
  TemplateEntry,
} from '@core/schema/services/contentDocuments';
import type {
  ThemeVersionRequest,
  ThemeVersionReply,
} from '@core/schema/screens/themeVersions';
import {parseTheme} from '@core/schema/screens/theme';
import {themeFolder, THEME_EXTENSION} from '../settings/themeFiles';
import {DocumentVersions} from './documentVersions';
import type {
  SongVersionReply,
  SongVersionRequest,
} from '@core/schema/songs/songVersions';
import {SONG_EXTENSION, scanSongFolders} from '../files/songFolders';
import {copiedItems} from './contentEdits';
import {versionName} from '@core/services';
import type {
  VersionReply,
  VersionRequest,
} from '@core/schema/services/serviceVersions';
import type {ContentEdit, EditResult} from '@core/schema/services/contentEdit';
import {
  parseSong,
  songSlidesOf,
  serializeSong,
  type Song,
} from '@core/schema/songs/song';
import {
  parseThemeId,
  parseSongId,
  parseServiceId,
  createServiceId,
  type ServiceId,
  type SongId,
} from '@core/schema/common/ids';
import {
  parseService,
  serializeService,
  serializeTemplate,
  type Service,
  type Template,
} from '@core/schema/services/service';
import type {LabelRename} from '@core/schema/app/settingsDocuments';
import {randomUUID} from 'node:crypto';
import {normalizeSongTitle} from '@core/songs';
import {basename, dirname, extname, join} from 'node:path';
import type {Logger} from '../../base/log';
import {fileExists} from '../../base/files/fileExists';
import {
  createContentAnnouncements,
  type ContentAnnouncements,
} from './contentAnnouncements';
import type {
  ContentCommand,
  ContentCommandContext,
  ContentEvents,
  ContentHandlers,
  Kind,
} from './contentCommands';
import {
  librarySongs,
  serviceDocument,
  serviceEntries,
  songDocument,
  templateDocument,
  templateEntries,
} from './contentLists';
import {type DocumentFiles} from './contentPersistence';
import {
  addService,
  createServiceContentCommands,
} from './contentServiceCommands';
import {createSongContentCommands} from './contentSongCommands';
import {
  answer,
  checkEditable,
  checkUpdate,
  createContentWrites,
  refuse,
  type ContentWritePort,
} from './contentWriteCoordinator';
import {DocumentCollection, type StoredDocument} from '../files/documents';
import {prepareLabelRename} from '../settings/labelRenameTransaction';
import type {StoredFile} from '../files/library';
import {FOLDER_NAMES, type DataLocations} from '../locations/locations';
import type {SettingsStore} from '../settings/settingsStore';
import {pushUndoStep} from '@core/common/undoHistory';
import {LibraryDisk} from './libraryDisk';
import {SongFolderEdits, type SongFolderEdit} from './songFolderEdits';

/**
 * What the content store starts from: the settings store, the data folders, the
 * songs, 예배 순서 and templates read at launch, and the writer of their files.
 */
export interface ContentStoreOptions {
  readonly skipped?: Pick<SkippedFiles, 'backupFor'> | undefined;
  readonly settings?: SettingsStore | null;
  readonly locations: DataLocations;
  readonly songs: ReadonlyMap<string, StoredFile<Song>>;
  readonly songFolders?: readonly string[] | undefined;
  readonly services: ReadonlyMap<string, StoredFile<Service>>;
  readonly templates: ReadonlyMap<string, StoredFile<Template>>;
  readonly files: DocumentFiles;
  readonly events: ContentEvents;
  readonly log: Logger;
  readonly writeDelayMs?: number;
  readonly openServiceId?: string | null;
}

const SONG: Kind<Song> = {name: 'song', serialize: serializeSong};
const SERVICE: Kind<Service> = {name: 'service', serialize: serializeService};
const TEMPLATE: Kind<Template> = {
  name: 'template',
  serialize: serializeTemplate,
};

type DeleteArea = 'song' | 'service' | 'template';
interface DeleteStep {
  readonly id: string;
  undo(): Promise<EditResult>;
  redo(): Promise<EditResult>;
}
interface DeleteStack {
  undo: DeleteStep[];
  redo: DeleteStep[];
}

/**
 * Where an undone deletion writes its file back. A deleted file goes to the
 * 휴지통, so its own name is free again and it comes back under that name;
 * a copy restored from the 휴지통 later meets it instead of making a second
 * document. When a file has that name again, it comes back under a new one.
 */
async function restoredFile(
  file: string,
  deleteFailed: boolean,
): Promise<string> {
  return deleteFailed || !(await fileExists(file))
    ? file
    : join(dirname(file), `${randomUUID()}${extname(file)}`);
}

/**
 * The songs, 예배 순서, and 템플릿 in the main process, and the edits windows ask
 * for. A whole-document update applies over the stored file, so unknown
 * fields survive, and is saved half a second after the last change. An edit
 * that creates, deletes, or touches several files writes them at once, the
 * document it names first, then 예배 순서 and 템플릿, each in id order. A failed
 * write keeps the edit in memory and is answered with the files that didn't
 * change. Every change goes to the windows with its revision.
 */
export class ContentStore {
  private readonly disk: LibraryDisk;
  private libraryVersion = 0;
  private readonly serviceSongs = new Map<string, StoredDocument<Song>>();
  private readonly observed = new Map<string, StoredFile<Song> | null>();
  private readonly duplicateFiles = new Set<string>();
  private readonly conflicts = new Set<string>();
  private readonly songs: DocumentCollection<Song>;
  private readonly folders: SongFolderEdits;
  private readonly services: DocumentCollection<Service>;
  private readonly templates: DocumentCollection<Template>;
  private readonly editing = new InTurn();
  private currentServiceId: string | null;
  private readonly writes: ContentWritePort;
  private readonly announcements: ContentAnnouncements;
  private readonly commandContext: ContentCommandContext;
  private readonly commands: Omit<
    ContentHandlers,
    | 'saves.retry'
    | 'content.undoDelete'
    | 'content.redoDelete'
    | SongFolderEdit['type']
  >;
  private readonly deletions: Record<DeleteArea, DeleteStack> = {
    song: {undo: [], redo: []},
    service: {undo: [], redo: []},
    template: {undo: [], redo: []},
  };

  constructor(private readonly options: ContentStoreOptions) {
    this.currentServiceId = options.openServiceId ?? null;
    this.songs = new DocumentCollection(options.songs);
    for (const song of this.songs.all()) {
      this.serviceSongs.set(song.data.id, song);
    }
    this.folders = new SongFolderEdits(
      options.locations.songs,
      this.songs,
      options.songFolders ?? [],
    );
    this.services = new DocumentCollection(options.services);
    this.templates = new DocumentCollection(options.templates);
    this.disk = new LibraryDisk(options.songs, id => this.reportConflict(id));
    this.writes = createContentWrites({
      disk: this.disk,
      songs: this.songs,
      services: this.services,
      templates: this.templates,
      files: options.files,
      log: options.log,
      writeDelayMs: options.writeDelayMs,
      onSaved: ({kind, id, file}) => {
        if (kind === SONG.name) this.libraryVersion++;
        if (kind === SERVICE.name && this.services.markSaved(id, file)) {
          this.announcements.announceList(
            'services',
            this.serviceList(),
            options.events.servicesListChanged,
          );
        }
        if (kind === TEMPLATE.name && this.templates.markSaved(id, file)) {
          this.announcements.announceList(
            'templates',
            this.templateList(),
            options.events.templatesListChanged,
          );
        }
      },
    });
    const events: ContentEvents = {
      ...options.events,
      songChanged: change => {
        this.libraryVersion++;
        const song = this.songs.get(change.songId);
        if (song) this.serviceSongs.set(change.songId, song);
        else this.serviceSongs.delete(change.songId);
        options.events.songChanged(change);
      },
    };
    this.announcements = createContentAnnouncements(
      {
        song: id => this.song(id),
        service: id => this.service(id),
        template: id => this.template(id),
        songList: () => this.songList(),
        serviceList: () => this.serviceList(),
        templateList: () => this.templateList(),
      },
      events,
    );

    this.commandContext = {
      songs: this.songs,
      services: this.services,
      templates: this.templates,
      locations: options.locations,
      settings: options.settings,
      events,
      kinds: {song: SONG, service: SERVICE, template: TEMPLATE},
      flushAutosave: () => this.writes.flushAutosave(),
      newId: () => randomUUID(),
      now: () => new Date().toISOString(),
      currentServiceId: () => this.currentServiceId,
      song: id => this.song(id),
      songList: () => this.songList(),
      savesFull: files => this.writes.savesFull(files),
      write: (kind, stored) => this.writes.write(kind, stored),
      remove: (kind, stored) => this.writes.remove(kind, stored),
      saveLater: (kind, documents, id) =>
        this.writes.saveLater(kind, documents, id),
      saveSoon: (kind, documents, id) =>
        this.writes.saveSoon(kind, documents, id),
      announceSong: id => this.announcements.announceSong(id),
      announceSongDocument: id => this.announcements.announceSongDocument(id),
      announceService: id => this.announcements.announceService(id),
      announceTemplate: id => this.announcements.announceTemplate(id),
      announceList: (name, value, send) =>
        this.announcements.announceList(name, value, send),
      checkEditable,
      checkUpdate,
      refuse,
      answer,
    };
    this.commands = {
      ...createSongContentCommands(this.commandContext),
      ...createServiceContentCommands(this.commandContext),
    };
  }

  /** Applies an edit and answers how it went. Never throws. */
  apply(edit: ContentEdit): Promise<EditResult> {
    return this.enqueue(() => this.applyEdit(edit));
  }

  /** Renames an app-wide label and matching groups, saving settings before songs. */
  renameLabel(settings: SettingsStore, edit: LabelRename): Promise<EditResult> {
    return this.serial(() =>
      prepareLabelRename(this.commandContext, settings, edit),
    )
      .then(prepared => ('saved' in prepared ? prepared.saved : prepared))
      .catch((error: unknown) => this.editFailure(error));
  }

  private serviceHistory(filename: string) {
    return new DocumentVersions(this.options.locations, this.options.log, {
      kind: 'service',
      parse: parseService,
      count: service =>
        service.order.filter(item => item.kind !== 'header').length,
      backupFiles: root => [join(root, FOLDER_NAMES.services, filename)],
    });
  }
  private songHistory(filename: string, score: true | undefined) {
    return new DocumentVersions(this.options.locations, this.options.log, {
      kind: 'song',
      parse: parseSong,
      count: song => songSlidesOf(song).length,
      backupFiles: async root => {
        const folder = join(
          root,
          score ? FOLDER_NAMES.scores : FOLDER_NAMES.songs,
        );
        const {files, problems} = await scanSongFolders(folder, [], filename);
        for (const error of problems) {
          this.options.log.warn('Could not list backup songs', error);
        }
        return files;
      },
      accepts: file => file.access === 'editable' && file.data.score === score,
    });
  }

  private themeHistory(filename: string) {
    return new DocumentVersions(this.options.locations, this.options.log, {
      kind: 'theme',
      parse: parseTheme,
      count: () => 1,
      backupFiles: root => [
        join(themeFolder(join(root, FOLDER_NAMES.settings)), filename),
      ],
      accepts: file => file.access === 'editable',
    });
  }

  async skippedBackup(file: string) {
    const filename = basename(file);
    const stem = basename(file, extname(file));
    if (
      dirname(file) === themeFolder(this.options.locations.settings) &&
      extname(file) === THEME_EXTENSION
    ) {
      const id = parseThemeId(stem);
      const current = this.options.settings?.get('themes');
      if (
        !id.ok ||
        current?.name !== 'themes' ||
        current.value.themes.some(theme => theme.id === id.value)
      ) {
        return;
      }
      return this.themeHistory(filename).skipped(
        {id: id.value, kind: 'theme'},
        theme => theme.name,
      );
    }
    if (
      dirname(file) === this.options.locations.services &&
      extname(file) === SERVICE_EXTENSION
    ) {
      const id = parseServiceId(stem);
      if (!id.ok) return;
      if (this.services.get(id.value)) return;
      return this.serviceHistory(filename).skipped(
        {id: id.value, kind: 'service'},
        service => service.name,
      );
    }
    if (extname(file) !== SONG_EXTENSION) return;
    const root = this.options.locations.songs;
    if (
      dirname(file) !== this.options.locations.scores &&
      dirname(file) !== root &&
      dirname(dirname(file)) !== root
    ) {
      return;
    }
    const id = parseSongId(stem);
    if (!id.ok) return;
    if (this.songs.get(id.value)) return;
    const score =
      dirname(file) === this.options.locations.scores ? true : undefined;
    return this.songHistory(filename, score).skipped(
      {id: id.value, kind: score ? 'score' : 'song'},
      song => song.title,
    );
  }

  themeVersions(request: ThemeVersionRequest): Promise<ThemeVersionReply> {
    return this.serial(async (): Promise<ThemeVersionReply> => {
      const {themeId} = request;
      const settings = this.options.settings;
      if (!settings || !this.options.skipped?.backupFor(themeId, 'theme')) {
        return {kind: 'failed'};
      }
      const history = this.themeHistory(themeId + THEME_EXTENSION);
      if (request.kind === 'list') {
        return {kind: 'list', versions: await history.list(themeId)};
      }
      const version = await history.read(themeId, request.key);
      if (!version) return {kind: 'failed'};
      if (request.kind === 'read') return {kind: 'read', theme: version.data};
      const current = settings.get('themes');
      if (
        current.name !== 'themes' ||
        current.value.themes.some(theme => theme.id === themeId)
      ) {
        return {kind: 'failed'};
      }
      const saved = await settings.apply({
        type: 'settings.update',
        name: 'themes',
        baseRevision: current.revision,
        value: {
          ...current.value,
          themes: [...current.value.themes, version.data],
        },
      });
      return saved.ok ? {kind: 'restore'} : {kind: 'failed'};
    });
  }

  private serviceTarget(id: ServiceId) {
    const current = this.services.get(id);
    if (current) {
      if (this.currentServiceId !== id) return;
      return {id, filename: basename(current.file), current: current.data};
    }
    if (!this.options.skipped?.backupFor(id, 'service')) return;
    return {id, filename: id + SERVICE_EXTENSION, current: undefined};
  }

  private songTarget(id: SongId) {
    const current = this.songs.get(id);
    if (current) {
      return {
        id,
        filename: basename(current.file),
        score: current.data.score,
        current: current.data,
      };
    }
    const backup = this.options.skipped?.backupFor(id, 'song');
    if (!backup) return;
    return {
      id,
      filename: id + SONG_EXTENSION,
      score: backup.kind === 'score' ? (true as const) : undefined,
      current: undefined,
    };
  }

  versions(request: VersionRequest): Promise<VersionReply> {
    return this.serial(async (): Promise<VersionReply> => {
      const target = this.serviceTarget(request.serviceId);
      if (!target) return {kind: 'failed'};
      const history = this.serviceHistory(target.filename);
      if (request.kind === 'list') {
        return {
          kind: 'list',
          versions: await history.list(target.id, target.current),
        };
      }
      const version = await history.read(target.id, request.key);
      if (version === null) return {kind: 'failed'};
      const name = versionName(
        target.current?.name ?? version.data.name,
        version.time,
        this.serviceList().map(entry => entry.name),
      );
      if (request.kind === 'read') {
        return {kind: 'read', service: version.data, copyName: name};
      }
      const id = createServiceId(this.commandContext.newId());
      const created = await addService(this.commandContext, {
        ...version.data,
        id,
        name,
        order: copiedItems(version.data.order),
      });
      return created.ok ? {kind: 'copy', id} : {kind: 'failed'};
    });
  }

  songVersions(request: SongVersionRequest): Promise<SongVersionReply> {
    return this.serial(async (): Promise<SongVersionReply> => {
      const target = this.songTarget(request.songId);
      if (!target) return {kind: 'failed'};
      const history = this.songHistory(target.filename, target.score);
      if (request.kind === 'list') {
        return {
          kind: 'list',
          versions: await history.list(target.id, target.current),
        };
      }
      const version = await history.read(target.id, request.key);
      return version === null
        ? {kind: 'failed'}
        : {kind: 'read', song: version.data};
    });
  }

  get openServiceId(): string | null {
    return this.currentServiceId;
  }

  /** Saves the current service before switching, publishing its projection through the callback. */
  openService(
    serviceId: ServiceId,
    publishCurrent: () => Promise<void>,
  ): Promise<EditResult> {
    return this.enqueue(async () => {
      const target = this.services.get(serviceId);
      if (target === undefined) {
        return refuse('not-found', 'No service has this id');
      }
      const pendingFile =
        this.currentServiceId === null
          ? undefined
          : this.services.get(this.currentServiceId)?.file;
      const finish =
        pendingFile === undefined
          ? () => undefined
          : this.writes.takePending(pendingFile);
      if (pendingFile !== undefined) await this.writes.idle(pendingFile);
      const current =
        this.currentServiceId === null
          ? undefined
          : this.services.get(this.currentServiceId);
      if (current !== undefined) {
        if (current.access === 'editable') {
          const saved = await this.writes.write(SERVICE, current);
          finish(saved.result);
          if (!saved.result.ok) {
            return answer({id: current.data.id, revision: current.revision}, [
              saved,
            ]);
          }
        } else finish({ok: true, value: undefined});
        this.announcements.announceService(current.data.id);
        await publishCurrent();
      }
      this.currentServiceId = serviceId;
      return {ok: true, value: {id: serviceId, revision: target.revision}};
    });
  }

  private enqueue(
    work: () => EditResult | Promise<EditResult>,
  ): Promise<EditResult> {
    return this.serial(work).catch((error: unknown) => this.editFailure(error));
  }

  private serial<T>(work: () => T | Promise<T>): Promise<T> {
    return this.editing.run(work);
  }

  private editFailure(error: unknown): EditResult {
    this.options.log.error('could not apply a content edit', error);
    return refuse(
      'invalid',
      error instanceof Error ? error.message : String(error),
    );
  }

  private async applyEdit(edit: ContentEdit): Promise<EditResult> {
    if (
      edit.type === 'library.folder.restore' ||
      edit.type === 'library.folder.distribute' ||
      edit.type === 'library.folder.create' ||
      edit.type === 'library.folder.rename' ||
      edit.type === 'library.folder.delete' ||
      edit.type === 'library.folder.move' ||
      edit.type === 'library.folder.sort'
    ) {
      await this.writes.flushAutosave();
      try {
        const result = await this.folders.apply(
          edit,
          this.writes.pendingPaths(),
        );
        if (
          !result.ok ||
          edit.type === 'library.folder.move' ||
          edit.type === 'library.folder.distribute'
        ) {
          return result;
        }
        const settings = this.options.settings;
        const current = settings?.get('preferences');
        if (!settings || current?.name !== 'preferences') return result;
        const sorts = current.value.libraryFolderSorts ?? [];
        const folder =
          edit.type === 'library.folder.create' ||
          edit.type === 'library.folder.restore'
            ? edit.name
            : edit.folder;
        const oldSort = sorts.find(row => row.folder === folder)?.sort;
        const sort =
          edit.type === 'library.folder.create' ||
          edit.type === 'library.folder.restore' ||
          edit.type === 'library.folder.sort'
            ? edit.sort
            : oldSort;
        const next = sorts.filter(
          row =>
            row.folder !== folder &&
            (edit.type !== 'library.folder.rename' || row.folder !== edit.name),
        );
        if (edit.type !== 'library.folder.delete' && sort === 'hymn') {
          next.push({
            folder: edit.type === 'library.folder.rename' ? edit.name : folder,
            sort,
          });
        }
        if (
          next.length === sorts.length &&
          oldSort === undefined &&
          sort !== 'hymn'
        ) {
          return result;
        }
        const saved = await settings.apply({
          type: 'settings.update',
          name: 'preferences',
          baseRevision: current.revision,
          value: {...current.value, libraryFolderSorts: next},
        });
        return saved.ok ? result : saved;
      } finally {
        this.libraryVersion++;
        this.announcements.announceList(
          'songs',
          this.songList(),
          this.options.events.songsListChanged,
        );
        const push = this.options.events.songFoldersChanged;
        if (push !== undefined) {
          this.announcements.announceList(
            'song-folders',
            this.folderList(),
            push,
          );
        }
      }
    }
    if (edit.type === 'saves.retry') {
      await this.writes.flushAutosave();
      const settings = (await this.options.settings?.retryPending()) ?? [];
      const content = await this.writes.retryPending();
      return answer({id: 'saves', revision: null}, [...settings, ...content]);
    }
    if (
      edit.type === 'content.undoDelete' ||
      edit.type === 'content.redoDelete'
    ) {
      const undo = edit.type === 'content.undoDelete';
      const stack = this.deletions[edit.area];
      const from = undo ? stack.undo : stack.redo;
      const to = undo ? stack.redo : stack.undo;
      const step = from.at(-1);
      if (!step) return refuse('not-found', 'No deletion to restore');
      if (step.id !== edit.id) {
        return refuse('stale', 'Another document was deleted more recently');
      }
      const result = await (undo ? step.undo() : step.redo());
      if (result.ok || result.error.reason === 'write-failed') {
        from.pop();
        if (!result.ok || !result.value.noUndo) to.push(step);
      }
      return result;
    }
    const deletion = this.prepareDeletion(edit);
    const result = await this.applyDocumentEdit(edit);
    if (deletion && (result.ok || result.error.reason === 'write-failed')) {
      deletion.record(!result.ok, result.ok && result.value.noUndo === true);
    }
    return result;
  }

  private prepareDeletion(
    edit: Exclude<
      ContentEdit,
      {type: 'saves.retry' | 'content.undoDelete' | 'content.redoDelete'}
    >,
  ): {record: (failed: boolean, noUndo: boolean) => void} | undefined {
    if (edit.type === 'song.delete') {
      return this.deletionStep({
        area: 'song',
        documents: this.songs,
        kind: SONG,
        id: edit.songId,
        announce: () => this.announcements.announceSong(edit.songId),
      });
    }
    if (edit.type === 'service.delete') {
      return this.deletionStep({
        area: 'service',
        documents: this.services,
        kind: SERVICE,
        id: edit.serviceId,
        announce: () => this.announcements.announceService(edit.serviceId),
      });
    }
    if (edit.type === 'template.delete') {
      return this.deletionStep({
        area: 'template',
        documents: this.templates,
        kind: TEMPLATE,
        id: edit.templateId,
        announce: () => this.announcements.announceTemplate(edit.templateId),
      });
    }
    return undefined;
  }

  /** Whether a restored song's title is free: no song has it, as titles compare. */
  private songTitleFree(title: unknown): boolean {
    return (
      typeof title === 'string' &&
      !this.songs
        .all()
        .some(
          song =>
            normalizeSongTitle(song.data.title) === normalizeSongTitle(title),
        )
    );
  }

  private deletionStep<T extends {readonly id: string}>({
    area,
    documents,
    kind,
    id,
    announce,
  }: {
    area: DeleteArea;
    documents: DocumentCollection<T>;
    kind: Kind<T>;
    id: string;
    announce: () => void;
  }): {record: (failed: boolean, noUndo: boolean) => void} | undefined {
    const original = documents.get(id);
    if (!original) return undefined;
    let saved: StoredDocument<T> = original;
    let deleteFailed = false;
    const step: DeleteStep = {
      id,
      undo: async () => {
        if (documents.get(id)) {
          return refuse('stale', 'The deleted document already exists');
        }
        if (
          area === 'song' &&
          !this.songTitleFree(Reflect.get(saved.data, 'title'))
        ) {
          return refuse(
            'duplicate-title',
            'Another song already has this title',
          );
        }
        const intendedFile =
          area === 'song' ? this.folders.restorePath(saved.file) : saved.file;
        const file = await restoredFile(
          intendedFile,
          deleteFailed && intendedFile === saved.file,
        );
        const full = this.writes.savesFull([file]);
        if (full) return full;
        saved = documents.restore(saved, file);
        const written = await this.writes.write(kind, saved);
        announce();
        return answer({id, revision: saved.revision}, [written]);
      },
      redo: async () => {
        const current = documents.get(id);
        if (
          current?.revision !== saved.revision ||
          current.data !== saved.data
        ) {
          return refuse('stale', 'The restored document changed');
        }
        if (area === 'service' && id === this.currentServiceId) {
          return refuse('invalid', 'The open service cannot be deleted');
        }
        const full = this.writes.savesFull([current.file]);
        if (full) return full;
        saved = current;
        documents.remove(id);
        const written = await this.writes.remove(kind, current);
        deleteFailed = !written.result.ok;
        announce();
        return answer({id, revision: null}, [written]);
      },
    };
    return {
      record: (failed, noUndo) => {
        deleteFailed = failed;
        const stack = this.deletions[area];
        if (!noUndo) pushUndoStep(stack.undo, step);
        stack.redo = [];
      },
    };
  }

  private applyDocumentEdit<
    K extends Exclude<
      ContentEdit['type'],
      | 'saves.retry'
      | 'content.undoDelete'
      | 'content.redoDelete'
      | SongFolderEdit['type']
    >,
  >(edit: ContentCommand<K>): EditResult | Promise<EditResult> {
    return this.commands[edit.type](edit);
  }

  songList(): readonly LibrarySong[] {
    return librarySongs(
      this.songs.all(),
      this.services.all(),
      this.options.locations.songs,
    );
  }

  folderList(): readonly string[] {
    return this.folders.list();
  }

  serviceList(): readonly ServiceEntry[] {
    return serviceEntries(this.services.all());
  }

  templateList(): readonly TemplateEntry[] {
    return templateEntries(this.templates.all());
  }

  song(id: string) {
    const stored = this.songs.get(id);
    return stored === undefined ? null : songDocument(stored);
  }

  service(id: string) {
    const stored = this.services.get(id);
    return stored === undefined ? null : serviceDocument(stored);
  }

  template(id: string) {
    const stored = this.templates.get(id);
    return stored === undefined ? null : templateDocument(stored);
  }

  /** A 예배 순서 as it is now, for the open one in 진행. */
  storedService(id: string): StoredDocument<Service> | undefined {
    return this.services.get(id);
  }

  /** Every 예배 순서 as it is now, for the places that use a media item. */
  storedServices(): ReadonlyArray<StoredDocument<Service>> {
    return this.services.all();
  }

  /** Keeps the service projection on its own copies across disk changes. */
  songsForService(): ReadonlyMap<string, StoredDocument<Song>> {
    return this.serviceSongs;
  }

  get libraryRevision(): number {
    return this.libraryVersion;
  }

  startFollowing(): void {
    this.disk.start();
  }

  /** Applies a settled scan in the same turn as edits, without saving or recording undo. */
  followLibrary(
    files: ReadonlyMap<string, StoredFile<Song> | null>,
    folders: readonly string[],
    {
      settling = false,
      revision = this.libraryVersion,
    }: {settling?: boolean; revision?: number | undefined} = {},
  ): Promise<boolean> {
    return this.serial(() => {
      if (revision !== this.libraryVersion) return false;
      const changed = new Set<SongId>();
      const previous = new Map(this.observed);
      this.observed.clear();
      for (const [file, entry] of files) this.observed.set(file, entry);
      const candidates = this.libraryCandidates(files);
      for (const current of this.songs.all()) {
        const id = current.data.id;
        const next = candidates.get(id);
        if (!next && (settling || files.get(current.file) === null)) continue;
        if (
          next?.file === current.file &&
          previous.get(current.file) === next
        ) {
          candidates.delete(id);
          continue;
        }
        if (
          current.access === next?.access &&
          JSON.stringify(current.data) === JSON.stringify(next.data)
        ) {
          if (current.file !== next.file) {
            this.songs.relocate(current, next.file);
            changed.add(id);
          }
          this.conflicts.delete(id);
          candidates.delete(id);
          continue;
        }
        if (this.writes.pending(current.file)) {
          const replacement = files.get(current.file);
          if (replacement) candidates.delete(replacement.data.id);
          if (this.disk.matches(current, next)) {
            candidates.delete(id);
            continue;
          }
          if (!this.conflicts.has(id)) this.reportConflict(id);
          candidates.delete(id);
          continue;
        }
        this.conflicts.delete(id);
        if (!next) {
          this.songs.remove(id);
          changed.add(id);
        }
      }
      for (const [id, entry] of candidates) {
        if (this.writes.pending(entry.file)) continue;
        this.songs.reload(entry);
        changed.add(id);
      }
      for (const songId of changed) {
        this.disk.record(songId, this.songs.get(songId));
        this.options.events.songChanged({
          songId,
          document: this.song(songId),
          external: true,
        });
      }
      if (changed.size) {
        this.announcements.announceList(
          'songs',
          this.songList(),
          this.options.events.songsListChanged,
        );
      }
      const before = this.folderList();
      this.folders.follow(folders);
      const push = this.options.events.songFoldersChanged;
      if (
        push &&
        JSON.stringify(before) !== JSON.stringify(this.folderList())
      ) {
        this.announcements.announceList(
          'song-folders',
          this.folderList(),
          push,
        );
      }
      return true;
    });
  }

  private libraryCandidates(
    files: ReadonlyMap<string, StoredFile<Song> | null>,
  ): Map<SongId, StoredFile<Song>> {
    const duplicates = new Set<string>();
    const candidates = new Map<SongId, StoredFile<Song>>();
    for (const entry of files.values()) {
      if (!entry) continue;
      const id = entry.data.id;
      const current = this.songs.get(id);
      const prior = candidates.get(id);
      const occupied = current && files.has(current.file);
      if ((occupied && current.file !== entry.file) || prior) {
        duplicates.add(entry.file);
        if (!this.duplicateFiles.has(entry.file)) {
          this.options.log.warn('Ignored duplicate library id', {
            file: entry.file,
            id,
          });
        }
        continue;
      }
      candidates.set(id, entry);
    }
    this.duplicateFiles.clear();
    for (const file of duplicates) this.duplicateFiles.add(file);
    return candidates;
  }

  private reportConflict(songId: SongId): void {
    if (this.conflicts.has(songId)) return;
    this.conflicts.add(songId);
    this.options.events.songChanged({
      songId,
      document: this.song(songId),
      external: true,
      conflict: true,
    });
  }

  /** The current songs, for the open 예배 순서 in 진행. */
  storedSongs(): ReadonlyMap<string, StoredDocument<Song>> {
    return new Map(this.songs.all().map(song => [song.data.id, song]));
  }

  get bundleLocations() {
    return this.options.locations;
  }
  get bundleSettings() {
    return this.options.settings;
  }
  inContentTurn<T>(work: () => Promise<T>) {
    return this.serial(work);
  }
  publishBundle(
    songs: ReadonlyArray<{data: Song; file: string}>,
    service: {data: Service; file: string} | null,
  ) {
    for (const {data, file} of songs) this.songs.add(data, file);
    if (service) this.services.add(service.data, service.file);
    for (const {data} of songs) {
      this.announcements.announceSongDocument(data.id);
    }
    if (songs.length) {
      this.announcements.announceList(
        'songs',
        this.songList(),
        this.options.events.songsListChanged,
      );
    }
    if (service) this.announcements.announceService(service.data.id);
  }

  /** Saves every change that waits, for quitting. */
  async flush(): Promise<void> {
    await this.editing.idle();
    await this.writes.flushAutosave();
    await this.writes.flushPersistence();
  }

  dispose(): void {
    this.writes.dispose();
  }
}
