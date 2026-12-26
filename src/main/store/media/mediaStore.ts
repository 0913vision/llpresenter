import type {BundledPicture} from '../pictures/bundledPicture';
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
import {
  managedFile,
  namedFile,
  renameFile,
  renamedPath,
} from './mediaFileNames';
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
import {SettingsPersistence} from '../settings/settingsPersistence';
import {InTurn} from '@core/common/inTurn';
import {pushUndoStep} from '@core/common/undoHistory';

/**
 * What the media store starts from: the media document, its file, the media
 * folder, the document files, the log, and optionally the save delay.
 */
export interface MediaStoreOptions {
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
  private pendingRename: Promise<void> | undefined;
  private library: MediaLibrary;
  private readonly listeners = new Set<MediaListener>();
  private readonly saves: SettingsPersistence;
  private closing: Promise<void> | null = null;
  private readonly deleteUndo: MediaDeletion[] = [];
  private deleteRedo: MediaDeletion[] = [];
  private readonly files = new InTurn();

  constructor(private readonly options: MediaStoreOptions) {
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
      publish: () => {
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
    return this.library.backgroundOf(mediaId);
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
      | Extract<MediaEdit, {type: 'media.undoDelete' | 'media.redoDelete'}>,
  ): Promise<MediaEditResult> {
    return this.safely(() => {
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
    const refusal = this.refusal(edit.baseRevision);
    if (refusal) return {ok: false, error: refusal};
    const change = editMediaList(this.document.value, edit);
    if (!change.ok) return change;
    try {
      const to = renamedPath(from, name);
      const items = change.value.value.items.map(item =>
        managedFile(this.folder, item)?.toLowerCase() === from.toLowerCase()
          ? namedFile(this.folder, item, to)
          : item,
      );
      if (
        items.some(
          item =>
            managedFile(this.folder, item) === to &&
            this.options.inUse?.(item.id),
        )
      ) {
        return mediaRefusal('invalid', 'Media file is in use');
      }
      return await this.commit(
        {...change.value, value: {...change.value.value, items}},
        false,
        {
          beforePublish: async () => {
            this.pendingRename = renameFile(this.folder, from, to);
            await this.pendingRename;
            this.pendingRename = undefined;
          },
        },
      );
    } catch (error: unknown) {
      this.pendingRename = undefined;
      this.options.log.warn('could not rename media file', error);
      return mediaRefusal('invalid', 'Could not rename media file');
    }
  }

  reconcileFolder(
    folders: readonly string[],
    paths: ReadonlyMap<string, string>,
    revision: number,
  ): Promise<MediaEditResult> {
    const refusal = this.refusal(revision);
    if (refusal) return Promise.resolve({ok: false, error: refusal});
    const previous = this.document.folders ?? [];
    const changed =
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
    const refusal = this.refusal(
      'baseRevision' in edit ? edit.baseRevision : undefined,
    );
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
    return this.safely(() => {
      const refusal = this.refusal(undefined);
      if (refusal !== null) return Promise.resolve({ok: false, error: refusal});
      let value = this.document.value;
      for (const mediaId of mediaIds) {
        const edit = {type: 'media.delete', mediaId} as const;
        const step = captureMediaDeletion(value, edit);
        const change = editMediaList(value, edit);
        if (step?.kind !== 'item' || !change.ok) continue;
        value = withRecord(change.value.value, step);
      }
      return value === this.document.value
        ? Promise.resolve({ok: true, value: null})
        : this.commit({id: mediaIds[0] ?? '', value}, true);
    });
  }

  /**
   * Brings back removed items by their records, in the order given, with their
   * ids, names, settings and playlist places, as when their files are in the
   * media folder again: one change and one save for all of them, as `retire`
   * takes them out. Null when the list keeps no record of any of them.
   */
  revive(mediaIds: readonly MediaId[]): Promise<MediaEditResult> | null {
    const removed = this.document.value.removed ?? [];
    const records = mediaIds.flatMap(id => {
      const record = removed.find(row => row.item.id === id);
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
        const change = undoMediaDeletion(without, {kind: 'item', ...record});
        value = change.ok ? change.value.value : without;
      }
      return this.commit({id: first.item.id, value}, true);
    });
  }

  /** The absolute file of each removed item the list keeps a record of. */
  removedFiles(): ReadonlyMap<string, MediaId> {
    return new Map(
      (this.document.value.removed ?? []).map(row => [
        this.recordFile(row),
        row.item.id,
      ]),
    );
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
    revision: number | undefined,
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
    return revision !== undefined && revision !== this.document.revision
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
      beforePublish?: () => Promise<void>;
      folders?: readonly string[];
    } = {},
  ): Promise<MediaEditResult> {
    const {folders = this.document.folders, beforePublish} = options;
    const parsed = mergeMediaDocument(
      {...this.document, ...(folders === undefined ? {} : {folders})},
      change.value,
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
    const publish = (): Promise<MediaEditResult> => {
      if (!keepDeleteHistory) {
        this.deleteRedo = [];
      }
      this.document = next;
      this.library = built.library;
      const written = this.saves.save({
        target: {file: this.options.file, kind: 'settings', id: 'media'},
        text: text.value,
      });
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
    return beforePublish ? beforePublish().then(publish) : publish();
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
 * `MEDIA_LIMITS.removed`; an older record of the same item or file goes.
 */
function withRecord(
  value: MediaList,
  {kind: _kind, ...record}: Extract<MediaDeletion, {kind: 'item'}>,
): MediaList {
  const others = (value.removed ?? []).filter(
    row => row.item.id !== record.item.id && row.item.file !== record.item.file,
  );
  return {
    ...value,
    removed: [...others, record].slice(-MEDIA_LIMITS.removed),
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
