import type {BundledPicture} from '../pictures/bundledPicture';
import {playlistLoss} from '@core/media';
import type {AppProblem} from '@core/schema/app/appProblem';
import type {MediaChoice} from '@core/schema/live/live';
import type {EditRefusalReason} from '@core/schema/services/contentEdit';
import type {FileError} from '@core/schema/common/fileFormat';
import type {MediaId} from '@core/schema/common/ids';
import {
  mergeMediaDocument,
  type MediaDocument,
  type MediaEdit,
  type MediaEditResult,
} from '@core/schema/media/mediaEdit';
import {
  MEDIA_LIMITS,
  serializeMediaList,
  type MediaItem,
  type MediaList,
  type RemovedMedia,
} from '@core/schema/media/mediaList';
import {managedFile, namedFile, renamedPath} from './mediaFileNames';
import {
  fileChanges,
  planFolderChange,
  type Move,
  type DiskChange,
} from './folderChanges';
import {readdir} from 'node:fs/promises';
import {ioFailureDetails} from '@core/common/ioFailure';
import {isAbsolute, join} from 'node:path';
import type {Logger} from '../../base/log';
import type {DocumentFiles} from '../content/contentPersistence';
import {
  audioReferencesFit,
  editMediaList,
  hasPlaylist,
  mediaRefusal,
  playlistItemsValid,
  type MediaChange,
  type MediaListEdit,
  type PlaylistRef,
} from './mediaEdits';
import {
  captureMediaDeletion,
  deletionEdit,
  redoMediaDeletion,
  undoMediaDeletion,
  type MediaDeletion,
} from './mediaDeletionHistory';
import {isInside} from '../locations/locations';
import type {DeletionHold} from '../files/heldDeletions';
import {buildMediaLibrary, type MediaLibrary} from './mediaLibrary';
import {MediaRevisionHistory} from './mediaRevisionHistory';
import {SettingsPersistence} from '../settings/settingsPersistence';
import {InTurn} from '@core/common/inTurn';
import {pushUndoStep} from '@core/common/undoHistory';

/**
 * What the media store starts from: the media document, its file, the media
 * folder, the document files, the log, and optionally the save delay.
 */
export interface MediaStoreOptions {
  readonly report?: ((problem: AppProblem) => void) | undefined;
  readonly document: MediaDocument;
  readonly file: string;
  readonly mediaFolder: string;
  readonly files: DocumentFiles;
  readonly log: Logger;
  readonly delayMs?: number;
  readonly pictures?: readonly BundledPicture[] | undefined;
  readonly inUse?: ((id: string) => boolean) | undefined;
  readonly held?: DeletionHold | undefined;
}

/** Hears the media document after each change. */
export type MediaListener = (document: MediaDocument) => void;

/** Main-side commits from P6a, validated again before they can enter the list. */
export interface MediaItemsCommit {
  readonly items: readonly MediaItem[];
  readonly baseRevision: number;
}

/** Owns the revisioned list, current file lookup, and atomic debounced saves. */
export class MediaStore implements MediaLibrary {
  readonly startupProblems: readonly FileError[];
  private document: MediaDocument;
  private pendingRename: Promise<MediaEditResult> | undefined;
  private readonly moves = new Map<string, readonly Move[]>();

  async waitForFiles(): Promise<void> {
    await this.pendingRename;
  }
  private library: MediaLibrary;
  private readonly listeners = new Set<MediaListener>();
  private readonly saves: SettingsPersistence;
  private closing: Promise<void> | null = null;
  private readonly deleteUndo: MediaDeletion[] = [];
  private deleteRedo: MediaDeletion[] = [];
  private readonly files = new InTurn();
  private readonly history: MediaRevisionHistory;

  constructor(private readonly options: MediaStoreOptions) {
    this.history = new MediaRevisionHistory(options.mediaFolder);
    this.document = options.document;
    const built = this.buildLibrary(options.document);
    this.library = built.library;
    this.startupProblems = built.problems;
    this.saves = new SettingsPersistence(
      options.files,
      options.log,
      options.delayMs,
    );
  }

  prepareBundleMedia(items: readonly MediaItem[]) {
    if (this.refusal(undefined)) throw new Error('Media unavailable');
    const value = this.document.value;
    const parsed = mergeMediaDocument(this.document, {
      ...value,
      items: [...value.items, ...items],
    });
    if (!parsed.ok) throw new Error('Invalid media');
    const next = parsed.value;
    const built = this.buildLibrary(next);
    if (items.some(item => !built.library.fileOf(item.id))) {
      throw new Error('Invalid media file');
    }
    const file = this.options.file;
    const text = serializeMediaList(next.value, file);
    if (!text.ok) throw new Error('Invalid media list');
    return {
      file,
      text: text.value,
      preserve: async () => {
        const result = await this.options.files.preserveBroken?.(file);
        if (result && !result.ok) throw new Error(result.error.message);
      },
      publish: () => {
        this.history.record(this.document, next.value, next.folders ?? []);
        this.document = next;
        this.library = built.library;
        this.notifyListeners(next);
      },
    };
  }

  get pictures(): readonly BundledPicture[] {
    return this.options.pictures ?? [];
  }

  get(): MediaDocument {
    return this.document;
  }
  get roots(): readonly string[] {
    return this.library.roots;
  }
  /** The media folder, where imports copy their files. */
  get folder(): string {
    return this.options.mediaFolder;
  }
  fileOf(mediaId: string): string | null {
    return this.library.fileOf(mediaId);
  }
  backgroundOf(mediaId: string): Promise<MediaChoice | null> {
    return this.waitForFiles().then(() => this.library.backgroundOf(mediaId));
  }

  subscribe(listener: MediaListener): () => void {
    if (this.closing !== null) return () => undefined;
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  apply(
    edit:
      | MediaListEdit
      | Extract<
          MediaEdit,
          {type: 'media.undoDelete' | 'media.redoDelete' | 'media.folder'}
        >,
  ): Promise<MediaEditResult> {
    return this.safely(() => {
      if (edit.type === 'media.folder') {
        const refusal = this.refusal(edit);
        if (refusal) return Promise.resolve({ok: false, error: refusal});
        return this.diskEdit(async () => {
          const command = edit.command;
          const plan = await planFolderChange(this.folder, this.document, {
            command,
            history: this.moves,
            trash: async path => {
              if (!this.options.held?.trashFolder) {
                throw new Error('Recycle bin unavailable');
              }
              await this.options.held.trashFolder(path);
            },
          });
          if (!plan) return null;
          const folders = new Set(this.document.folders);
          if (command.kind === 'delete') folders.delete(command.folder);
          if (command.kind === 'create' || command.kind === 'restore') {
            folders.add(plan.change.id);
          }
          if (command.kind === 'rename') {
            for (const folder of this.document.folders ?? []) {
              if (
                folder === command.folder ||
                folder.startsWith(`${command.folder}/`)
              ) {
                folders.delete(folder);
                folders.add(
                  plan.change.id + folder.slice(command.folder.length),
                );
              }
            }
          }
          return {...plan, folders: [...folders].sort()};
        });
      }
      if (edit.type === 'media.undoDelete') return this.undoDeletion();
      if (edit.type === 'media.redoDelete') return this.replayDeletion(false);
      if (
        edit.type === 'media.properties.update' &&
        edit.changes.name !== undefined
      ) {
        const item = this.document.value.items.find(
          row => row.id === edit.mediaId,
        );
        const from = item && managedFile(this.folder, item);
        if (from && item.name !== edit.changes.name) {
          return this.renameItem(edit, from, edit.changes.name);
        }
      }
      return this.applyListEdit(edit);
    });
  }

  private async renameItem(
    edit: Extract<MediaListEdit, {type: 'media.properties.update'}>,
    from: string,
    name: string,
  ): Promise<MediaEditResult> {
    const refusal = this.refusal(edit);
    if (refusal) return {ok: false, error: refusal};
    const change = editMediaList(this.document.value, edit);
    if (!change.ok) return change;
    return this.diskEdit(() => {
      const to = renamedPath(from, name);
      if (
        change.value.value.items.some(
          item =>
            managedFile(this.folder, item)?.toLowerCase() ===
              from.toLowerCase() && this.options.inUse?.(item.id),
        )
      ) {
        throw new Error('Media file is in use');
      }
      return fileChanges(this.folder, change.value, [{from, to}]);
    });
  }

  private diskEdit(
    prepare: () =>
      | (DiskChange & {folders?: readonly string[]})
      | Promise<(DiskChange & {folders?: readonly string[]}) | null>,
  ): Promise<MediaEditResult> {
    const run = this.files
      .run(async (): Promise<MediaEditResult> => {
        await this.saves.flush();
        const plan = await prepare();
        if (!plan) return {ok: true, value: null};
        const folders = plan.folders ?? this.document.folders;
        const occupied: string[] = [];
        try {
          await plan.apply();
          for (const folder of folders ?? []) {
            if ((await readdir(join(this.folder, folder))).length) {
              occupied.push(folder);
            }
          }
          const result = await this.commit(plan.change, false, {
            folders,
            occupied,
            atomic: true,
            moved: plan.inverse !== undefined,
          });
          if (result.ok) {
            this.rememberMove(plan);
            return result;
          }
          await plan.rollback();
          return result;
        } catch (error: unknown) {
          await plan.rollback();
          throw error;
        }
      })
      .catch((error: unknown) => {
        this.options.log.warn('could not change media files', error);
        return {
          ok: false as const,
          error: {
            reason: 'invalid' as const,
            message:
              error instanceof Error
                ? error.message
                : 'Could not change media files',
            ...ioFailureDetails(error),
          },
        };
      })
      .finally(() => {
        this.pendingRename = undefined;
      });
    this.pendingRename = run;
    return run;
  }

  private rememberMove(plan: DiskChange & {folders?: readonly string[]}): void {
    if (!plan.inverse || !plan.folders) return;
    this.moves.set(plan.change.id, plan.inverse);
    const oldest = this.moves.keys().next().value;
    if (this.moves.size > 200 && oldest) this.moves.delete(oldest);
  }

  reconcileFolder(
    scan: {
      folders: readonly string[];
      occupied?: readonly string[] | undefined;
    },
    paths: ReadonlyMap<string, string>,
    revision: number,
  ): Promise<MediaEditResult> {
    const {folders} = scan;
    const occupied = scan.occupied ?? this.document.occupied;
    const refusal = this.refusal(revision);
    if (refusal) return Promise.resolve({ok: false, error: refusal});
    const previous = this.document.folders ?? [];
    const changed =
      JSON.stringify(occupied) !== JSON.stringify(this.document.occupied) ||
      previous.length !== folders.length ||
      previous.some((path, index) => path !== folders[index]);
    const items = this.document.value.items.map(item => {
      const file = this.fileOf(item.id);
      if (file === null || !isInside(file, this.folder)) return item;
      const path = paths.get(file.toLowerCase());
      return path ? namedFile(this.folder, item, path) : item;
    });
    if (
      !changed &&
      items.every((item, index) => item === this.document.value.items[index])
    ) {
      return Promise.resolve({ok: true, value: null});
    }
    return this.commit({id: '', value: {...this.document.value, items}}, true, {
      folders,
      occupied,
    });
  }

  private undoDeletion(): Promise<MediaEditResult> {
    const step = this.deleteUndo.at(-1);
    const {held} = this.options;
    if (step?.kind !== 'item' || held === undefined) {
      return this.replayDeletion(true);
    }
    // NOTE(0913vision): File checks and thumbnail requests start on publication.
    const restored = this.files.run(async () => {
      if (this.deleteUndo.at(-1) !== step) return false;
      if (this.refusal(undefined) !== null) return false;
      if (!undoMediaDeletion(this.document.value, step).ok) return false;
      await held.restore(this.recordFile(step));
      return true;
    });
    return restored.then(
      ready =>
        ready && this.deleteUndo.at(-1) === step
          ? this.replayDeletion(true)
          : mediaRefusal('stale', 'The media deletion changed'),
      (error: unknown) => {
        this.options.log.warn('could not restore a deleted media file', error);
        return mediaRefusal('invalid', 'Could not restore the media file');
      },
    );
  }

  /**
   * Brings the latest deletion back (`undo`) or deletes it again, and moves
   * it to the other history.
   */
  private replayDeletion(undo: boolean): Promise<MediaEditResult> {
    const from = undo ? this.deleteUndo : this.deleteRedo;
    const to = undo ? this.deleteRedo : this.deleteUndo;
    const step = from.at(-1);
    const refusal = this.refusal(undefined);
    if (refusal !== null) return Promise.resolve({ok: false, error: refusal});
    if (!step) {
      return Promise.resolve(
        mediaRefusal('not-found', 'No media deletion to undo'),
      );
    }
    const before = this.document.value;
    const change = undo
      ? undoMediaDeletion(before, step)
      : redoMediaDeletion(before, step);
    if (!change.ok) return Promise.resolve(change);
    const revision = this.document.revision;
    const inUse =
      step.kind === 'item' && this.options.inUse?.(step.item.id) === true;
    const file = step.kind === 'item' ? this.fileOf(step.item.id) : null;
    const result = this.commit(
      step.kind !== 'item'
        ? change.value
        : {
            ...change.value,
            value: undo
              ? withoutRecord(change.value.value, step.item.id)
              : withRecord(change.value.value, step),
          },
      true,
    );
    if (this.document.revision !== revision) {
      from.pop();
      const next = undo
        ? step
        : (captureMediaDeletion(before, deletionEdit(step)) ?? step);
      to.push(next);
      if (!undo && next.kind === 'item') {
        return this.finishDeletion(result, next, {file, inUse});
      }
    }
    return result;
  }

  /**
   * Applies an edit of the list; a deletion keeps its step for 실행 취소 and
   * an undo link for the deleted file.
   */
  private applyListEdit(edit: MediaListEdit): Promise<MediaEditResult> {
    const refusal = this.refusal('baseRevision' in edit ? edit : undefined);
    if (refusal !== null) return Promise.resolve({ok: false, error: refusal});
    const change = editMediaList(this.document.value, edit);
    if (!change.ok) return Promise.resolve(change);
    if (edit.type === 'media.duplicate') {
      const original = this.document.value.items.find(
        item => item.id === edit.mediaId,
      );
      if (original && managedFile(this.folder, original)) {
        return this.commit({
          ...change.value,
          value: {
            ...change.value.value,
            items: change.value.value.items.map(item =>
              item.id === change.value.id
                ? {...item, name: original.name}
                : item,
            ),
          },
        });
      }
    }
    const before = this.document.value;
    const revision = this.document.revision;
    const deleting =
      edit.type === 'media.delete' || edit.type === 'media.playlist.delete';
    const inUse =
      edit.type === 'media.delete' &&
      this.options.inUse?.(edit.mediaId) === true;
    const file =
      edit.type === 'media.delete' ? this.fileOf(edit.mediaId) : null;
    const step = deleting ? captureMediaDeletion(before, edit) : undefined;
    const result = this.commit(
      step?.kind === 'item'
        ? {...change.value, value: withRecord(change.value.value, step)}
        : change.value,
      deleting,
    );
    const applied = this.document.revision !== revision;
    if (deleting && applied) {
      if (step) pushUndoStep(this.deleteUndo, step);
      this.deleteRedo = [];
      if (step?.kind === 'item') {
        return this.finishDeletion(result, step, {file, inUse});
      }
    }
    return result;
  }

  /**
   * Takes items whose file left the media folder out of the list, each kept
   * as a record with its places, so it comes back when its file does. Not a
   * step of 실행 취소: nobody chose it.
   */
  retire(mediaIds: readonly MediaId[]): Promise<MediaEditResult> {
    return this.safely(async () => {
      const refusal = this.refusal(undefined);
      if (refusal !== null) return Promise.resolve({ok: false, error: refusal});
      const before = this.document.value;
      let value = before;
      const retired = new Set<MediaId>();
      for (const mediaId of mediaIds) {
        const edit = {type: 'media.delete', mediaId} as const;
        const step = captureMediaDeletion(value, edit);
        const change = editMediaList(value, edit);
        if (step?.kind !== 'item' || !change.ok) continue;
        value = withRecord(change.value.value, step, true);
        retired.add(mediaId);
      }
      if (retired.size === 0) return {ok: true, value: null};
      const result = await this.commit({id: mediaIds[0] ?? '', value}, true);
      if (result.ok || result.error.reason === 'write-failed') {
        const loss = playlistLoss(before, retired, this.document.revision);
        if (loss) this.options.report?.(loss);
      }
      return result;
    });
  }

  /**
   * Brings back removed items by their records, in the order given, with their
   * ids, names, settings and playlist places, as when their files are in the
   * media folder again: one change and one save for all of them, as `retire`
   * takes them out. Null when the list keeps no record of any of them.
   */
  revive(
    mediaIds: readonly MediaId[],
    paths?: ReadonlyMap<MediaId, string>,
  ): Promise<MediaEditResult> | null {
    const removed = this.document.value.removed ?? [];
    const byId = new Map(removed.map(row => [row.item.id, row]));
    const records = mediaIds.flatMap(id => {
      const record = byId.get(id);
      return record === undefined ? [] : [record];
    });
    const first = records[0];
    if (first === undefined) return null;
    return this.safely(() => {
      const refusal = this.refusal(undefined);
      if (refusal !== null) return Promise.resolve({ok: false, error: refusal});
      let value = this.document.value;
      for (const record of records) {
        const file = this.recordFile(record);
        if (this.options.held?.holds(file)) {
          this.files
            .run(() => this.options.held?.restore(file))
            .catch((error: unknown) =>
              this.options.log.warn(
                'could not release a restored media file',
                error,
              ),
            );
        }
        const without = withoutRecord(value, record.item.id);
        const path = paths?.get(record.item.id);
        const item =
          path && record.retired && isInside(path, this.folder)
            ? namedFile(this.folder, record.item, path)
            : record.item;
        const change = undoMediaDeletion(without, {
          kind: 'item',
          ...record,
          item,
        });
        value = change.ok ? change.value.value : without;
      }
      return this.commit({id: first.item.id, value}, true);
    });
  }

  /** Whether a deleted item's file waits in its place for the 휴지통. */
  holdsDeleted(file: string): boolean {
    return (
      this.options.held?.inPlace?.(file) ??
      this.options.held?.holds(file) ??
      false
    );
  }

  /** The absolute file of a removed item's record. */
  private recordFile({item}: RemovedMedia): string {
    return isAbsolute(item.file)
      ? item.file
      : join(this.options.mediaFolder, item.file);
  }

  /**
   * Why a commit of imported or relinked items can't apply to the list as it
   * is now, or null when it can.
   */
  private commitRefusal(commit: MediaItemsCommit): MediaEditResult | null {
    if (!Number.isSafeInteger(commit.baseRevision) || commit.baseRevision < 1) {
      return mediaRefusal('invalid', 'Expected a positive list revision');
    }
    if (commit.items.length > MEDIA_LIMITS.importBatch) {
      return mediaRefusal('invalid', 'Too many media items in one commit');
    }
    const refusal = this.refusal(commit.baseRevision);
    if (refusal !== null) return {ok: false, error: refusal};
    if (!audioReferencesFit(this.document.value, commit.items)) {
      return mediaRefusal('invalid', 'Audio playlists accept only audio');
    }
    return null;
  }

  /** Adds completed imports with reserved IDs and optionally selects their destination playlist. */
  add(
    commit: MediaItemsCommit,
    playlist: PlaylistRef | null,
  ): Promise<MediaEditResult> {
    return this.safely(() => {
      const refused = this.commitRefusal(commit);
      if (refused !== null) return Promise.resolve(refused);
      const current = this.document.value;
      if (
        commit.items.length === 0 ||
        commit.items.some(item =>
          current.items.some(existing => existing.id === item.id),
        )
      ) {
        return Promise.resolve(
          mediaRefusal('invalid', 'Imports need new, nonempty media IDs'),
        );
      }
      const incoming = commit.items.map(item => {
        const file = managedFile(this.folder, item);
        return file ? namedFile(this.folder, item, file) : item;
      });
      let value = {...current, items: [...current.items, ...incoming]};
      if (playlist !== null) {
        if (!hasPlaylist(value, playlist)) {
          return Promise.resolve(
            mediaRefusal('not-found', 'This playlist no longer exists'),
          );
        }
        const ids = commit.items.map(item => item.id);
        if (!playlistItemsValid(value, playlist, ids)) {
          return Promise.resolve(
            mediaRefusal('invalid', 'Audio playlists accept only audio'),
          );
        }
        value =
          playlist.kind === 'media'
            ? {
                ...value,
                playlists: value.playlists.map(item =>
                  item.id === playlist.id
                    ? {...item, items: [...item.items, ...ids]}
                    : item,
                ),
              }
            : {
                ...value,
                audioPlaylists: value.audioPlaylists.map(item =>
                  item.id === playlist.id
                    ? {...item, items: [...item.items, ...ids]}
                    : item,
                ),
              };
      }
      return this.commit({id: commit.items[0]?.id ?? '', value});
    });
  }

  /** Replaces analysed items after relinking, against the list revision P6a read. */
  replace(commit: MediaItemsCommit): Promise<MediaEditResult> {
    return this.safely(() => {
      const refused = this.commitRefusal(commit);
      if (refused !== null) return Promise.resolve(refused);
      const replacements = new Map(commit.items.map(item => [item.id, item]));
      if (
        commit.items.length === 0 ||
        replacements.size !== commit.items.length
      ) {
        return Promise.resolve(
          mediaRefusal(
            'invalid',
            'Expected distinct, nonempty replacement media IDs',
          ),
        );
      }
      if (
        commit.items.some(
          item =>
            !this.document.value.items.some(
              existing => existing.id === item.id,
            ),
        )
      ) {
        return Promise.resolve(
          mediaRefusal('not-found', 'This media no longer exists'),
        );
      }
      const value = {
        ...this.document.value,
        items: this.document.value.items.map(item => {
          const replacement = replacements.get(item.id);
          if (!replacement) return item;
          const file = managedFile(this.folder, replacement);
          return file ? namedFile(this.folder, replacement, file) : replacement;
        }),
      };
      return this.commit({id: commit.items[0]?.id ?? '', value});
    });
  }

  async flush(): Promise<void> {
    await this.pendingRename?.catch(() => undefined);
    await this.files.idle();
    await this.saves.flush();
  }

  dispose(): Promise<void> {
    this.listeners.clear();
    this.closing ??= this.flush().finally(() => this.saves.dispose());
    return this.closing;
  }

  private refusal(
    base: number | Extract<MediaEdit, {baseRevision: number}> | undefined,
  ): {readonly reason: EditRefusalReason; readonly message: string} | null {
    if (this.pendingRename !== undefined) {
      return {reason: 'stale', message: 'Media rename in progress'};
    }
    if (this.closing !== null) {
      return {reason: 'not-found', message: 'Media list is unavailable'};
    }
    if (this.document.access === 'readOnly') {
      return {
        reason: 'read-only',
        message: 'A newer app version wrote this file',
      };
    }
    const current = this.document.revision;
    const stale =
      typeof base === 'object'
        ? !this.history.accepts(current, base, this.moves)
        : base !== undefined && base !== current;
    return stale
      ? {
          reason: 'stale',
          message: `The media list is at revision ${this.document.revision}`,
        }
      : null;
  }

  private safely(
    work: () => Promise<MediaEditResult>,
  ): Promise<MediaEditResult> {
    try {
      return work();
    } catch (error: unknown) {
      this.options.log.error('could not apply a media list edit', error);
      return Promise.resolve(
        mediaRefusal(
          'invalid',
          error instanceof Error ? error.message : String(error),
        ),
      );
    }
  }

  /** Only managed files with no remaining library references can be trashed. */
  private async finishDeletion(
    result: Promise<MediaEditResult>,
    step: Extract<MediaDeletion, {kind: 'item'}>,
    {file, inUse}: {file: string | null; inUse: boolean},
  ): Promise<MediaEditResult> {
    const {held, mediaFolder} = this.options;
    if (file === null) return result;
    if (held === undefined || !isInside(file, mediaFolder)) return result;
    if (this.document.value.items.some(item => this.fileOf(item.id) === file)) {
      return result;
    }
    const outcome = await this.files.run(() => held.hold(file, inUse));
    if (outcome !== 'no-undo') return result;
    const index = this.deleteUndo.indexOf(step);
    if (index !== -1) this.deleteUndo.splice(index, 1);
    const done = await result;
    if (done.ok) {
      return done.value === null
        ? done
        : {ok: true, value: {...done.value, noUndo: true}};
    }
    if (done.error.reason !== 'write-failed') return done;
    return {
      ok: false,
      error: {...done.error, applied: {...done.error.applied, noUndo: true}},
    };
  }

  private buildLibrary(document: MediaDocument) {
    return buildMediaLibrary({
      items: document.value.items,
      mediaFolder: this.options.mediaFolder,
      listFile: this.options.file,
      pictures: this.pictures,
    });
  }

  private commit(
    change: MediaChange,
    keepDeleteHistory = false,
    options: {
      atomic?: boolean;
      moved?: boolean;
      occupied?: readonly string[] | undefined;
      folders?: readonly string[] | undefined;
    } = {},
  ): Promise<MediaEditResult> {
    const {folders = this.document.folders, occupied = this.document.occupied} =
      options;
    const moved: MediaId[] = [];
    if (options.moved) {
      const previousFiles = new Map(
        this.document.value.items.map(item => [item.id, item.file]),
      );
      for (const item of change.value.items) {
        const previous = previousFiles.get(item.id);
        if (previous !== undefined && previous !== item.file) {
          moved.push(item.id);
        }
      }
    }
    const parsed = mergeMediaDocument(
      {
        ...this.document,
        ...(occupied === undefined ? {} : {occupied}),
        ...(folders === undefined ? {} : {folders}),
      },
      change.value,
      moved,
    );
    if (!parsed.ok) {
      return Promise.resolve(
        mediaRefusal(
          'invalid',
          `${parsed.error.field}: ${parsed.error.message}`,
        ),
      );
    }
    const next = parsed.value;
    const built = this.buildLibrary(next);
    // NOTE(0913vision): Existing refused paths must not block unrelated list repairs.
    const previousProblems = new Map(
      this.document.value.items
        .filter(item => this.library.fileOf(item.id) === null)
        .map(item => [item.id, item.file]),
    );
    if (
      built.problems.some(problem => {
        const index = Number(problem.field.split('.')[1]);
        const item = next.value.items[index];
        return (
          item === undefined || previousProblems.get(item.id) !== item.file
        );
      })
    ) {
      return Promise.resolve(
        mediaRefusal(
          'invalid',
          'A media file path is outside the allowed folders',
        ),
      );
    }
    const text = serializeMediaList(next.value, this.options.file);
    if (!text.ok) {
      return Promise.resolve(mediaRefusal('invalid', text.error.message));
    }
    const request = {
      target: {file: this.options.file, kind: 'settings' as const, id: 'media'},
      text: text.value,
    };
    const publish = (): Promise<MediaEditResult> => {
      if (!keepDeleteHistory) {
        this.deleteRedo = [];
      }
      this.history.record(this.document, change.value, next.folders ?? []);
      this.document = next;
      this.library = built.library;
      const written = options.atomic
        ? Promise.resolve({ok: true as const})
        : this.saves.save(request);
      this.notifyListeners(next);
      const applied = {id: change.id, revision: next.revision};
      return written.then(result =>
        result.ok
          ? {ok: true, value: applied}
          : {
              ok: false,
              error: {
                reason: 'write-failed',
                message: result.error.message,
                applied,
                unchangedFiles: [this.options.file],
              },
            },
      );
    };
    if (
      !options.atomic ||
      change.value.items.every(
        (item, index) => item === this.document.value.items[index],
      )
    ) {
      return publish();
    }
    return this.options.files.write(request).then(result =>
      result.ok
        ? publish()
        : {
            ok: false as const,
            error: {
              reason: 'invalid' as const,
              message: result.error.message,
              ...(result.error.reasonKind
                ? {reasonKind: result.error.reasonKind}
                : {}),
            },
          },
    );
  }

  private notifyListeners(next: MediaDocument) {
    for (const listener of this.listeners) {
      if (this.closing !== null) break;
      try {
        listener(next);
      } catch (error: unknown) {
        this.options.log.error('media change listener failed', error);
      }
    }
  }
}

/**
 * The list with a removed item's record, newest last and within
 * `MEDIA_LIMITS.removed`; a retirement keeps all the items that shared the file.
 */
function withRecord(
  value: MediaList,
  {kind: _kind, ...record}: Extract<MediaDeletion, {kind: 'item'}>,
  retired = false,
): MediaList {
  const others = (value.removed ?? []).filter(
    row =>
      row.item.id !== record.item.id &&
      (row.item.file !== record.item.file || (retired && row.retired)),
  );
  return {
    ...value,
    removed: [
      ...others,
      retired ? {...record, retired: true as const} : record,
    ].slice(-MEDIA_LIMITS.removed),
  };
}

/** The list without the record of an item that came back. */
function withoutRecord(value: MediaList, mediaId: string): MediaList {
  const removed = value.removed?.filter(row => row.item.id !== mediaId);
  if (removed === undefined || removed.length === value.removed?.length) {
    return value;
  }
  const {removed: _old, ...rest} = value;
  return removed.length === 0 ? rest : {...rest, removed};
}
