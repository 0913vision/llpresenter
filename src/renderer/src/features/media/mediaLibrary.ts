import {captureRows} from '@renderer/platform/undo/listHistory';
import type {ListSelection} from '@core/common/undoHistory';
import {followLatest} from '@core/common/followLatest';
import {InTurn} from '@core/common/inTurn';
import {
  undoTimeline,
  type UndoOwner,
} from '@renderer/platform/undo/undoTimeline';
import type {LlpApi} from '@contracts/ipc/api';
import {
  noteThumbnailItems,
  noteThumbnailStamps,
} from '@contracts/ipc/thumbnailRevisions';
import type {MediaId} from '@core/schema/common/ids';
import type {
  FolderCommand,
  MediaDocument,
  MediaEdit,
  MediaImportProgress,
  MediaImportRequest,
} from '@core/schema/media/mediaEdit';
import type {MediaStamps, MissingMedia} from '@core/schema/media/mediaFiles';
import {visibleMediaFolders} from '@core/media';
import {MEDIA_LIMITS} from '@core/schema/media/mediaList';
import {updateActiveCopies, type CopyJob} from './import/mediaCopyJobs';
import {MediaDeleteHistory, type HistoryStep} from './mediaDeleteHistory';
import {
  type Notice,
  trashedNotice,
  warningNotice,
} from '@renderer/ui/popups/notices';
import {
  mediaRenameHistory,
  playlistRenameHistory,
} from '@renderer/platform/undo/renameHistory';
import {chosenPlaylist, type ChosenPlaylist} from './mediaEntries';
import {
  createdId,
  MEDIA_LOAD_FAILED,
  MEDIA_REFRESH_FAILED,
  type MediaEditOutcome,
  type PlaylistChange,
  playlistRef,
  playlistUpdate,
  type Refusal,
  rejected,
  UnsavedPlaylistName,
  written,
} from './mediaEdits';
import type {PicturePlace} from '@core/schema/media/picturePlace';
import {withPlace, type MediaProps} from './properties/mediaProps';
import {
  MEDIA_IMPORT_FAILED,
  mediaImportFailureNotice,
  requestMediaImport,
} from './import/mediaImport';
import {ioFailureText} from '@core/app';
import {withFailureReason} from '@renderer/platform/problemReasons';

/** What the media view uses of the window API. */
export type MediaApi = Pick<LlpApi, 'media' | 'log'>;

/** The media list as the media view shows it. */
export interface MediaLibraryView {
  readonly document: MediaDocument | null;
  /** Imports that wait, copy, or are analysed, oldest first. */
  readonly jobs: readonly CopyJob[];
  /** The media whose file main can't find. */
  readonly missing: ReadonlySet<MediaId>;
  /** The playlist each import started here joins, by its media id. */
  readonly destinations: ReadonlyMap<MediaId, string>;
}

const EMPTY: MediaLibraryView = {
  document: null,
  jobs: [],
  missing: new Set(),
  destinations: new Map(),
};

const ENDED = new Set<MediaImportProgress['phase']>([
  'complete',
  'failed',
  'cancelled',
]);

/**
 * Follows main's media list, the copies in progress, and the files main can't
 * find, for the media view; and starts imports, cancels them, and relinks
 * files. A failed import, a refused relink, or a list that can't load is
 * reported as a notice.
 */
export class MediaLibrary {
  private view: MediaLibraryView = EMPTY;
  private readonly active = new Map<MediaId, CopyJob>();
  private readonly listeners = new Set<() => void>();

  private onProblem: (notice: Notice) => void = () => undefined;
  private relinking = false;
  private readonly unsavedName = new UnsavedPlaylistName();
  private readonly deletes = new MediaDeleteHistory();
  /**
   * Deletes, undos and redos, one after another in the order pressed, so
   * several chosen items deleted at once all go and none is dropped while
   * another waits for main.
   */
  private readonly deleting = new InTurn();

  constructor(private readonly api: MediaApi) {}

  /** The media item an undone deletion brought back, to show it. */
  private restored: string | undefined;

  /** Its deletions, as one history of the window's 실행 취소. */
  readonly history: UndoOwner = {
    effect: 'show-list',
    replay: kind => this.deleting.run(() => this.historyDelete(kind)),
    place: () =>
      this.restored === undefined
        ? undefined
        : {kind: 'media', mediaId: this.restored},
  };

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly getSnapshot = (): MediaLibraryView => this.view;

  /**
   * Reads the list and follows main's pushes, reporting problems to the
   * handler until it stops.
   *
   * @returns A function that stops following them. Always call it.
   */
  start(
    onProblem: (notice: Notice) => void,
    onInitialReady?: () => void,
  ): () => void {
    let following = true;
    const waiting = new Set(['document', 'missing', 'stamps']);
    const ready = (part: string): void => {
      if (waiting.delete(part) && waiting.size === 0) onInitialReady?.();
    };
    this.onProblem = onProblem;
    const {media} = this.api;
    const stops = [
      media.subscribe(document => {
        if (following) {
          this.accept(document);
          ready('document');
        }
      }),
      media.subscribeImports(progress => {
        if (following) this.follow(progress);
      }),
      followLatest(
        {read: media.missing, subscribe: media.subscribeMissing},
        {
          apply: missing => {
            this.setMissing(missing);
            ready('missing');
          },
          failed: () => ready('missing'),
        },
      ),
      followLatest(
        {read: media.stamps, subscribe: media.subscribeStamps},
        {
          apply: stamps => {
            this.setStamps(stamps);
            ready('stamps');
          },
          failed: () => ready('stamps'),
        },
      ),
    ];
    media.get().then(
      document => {
        if (following) {
          this.accept(document);
          ready('document');
        }
      },
      (cause: unknown) => {
        console.error('Could not read the media list', cause);
        if (following) {
          this.onProblem(warningNotice('media-view:load', MEDIA_LOAD_FAILED));
          ready('document');
        }
      },
    );
    return () => {
      following = false;
      for (const stop of stops) stop();
      this.active.clear();
      this.update({jobs: [], destinations: new Map()});
    };
  }

  /** 가져오기: the file dialog, then a copy job per chosen file. */
  import(
    playlist: MediaImportRequest['playlist'],
    folder?: string,
  ): Promise<readonly MediaImportProgress[] | null> {
    return this.importSource({kind: 'dialog'}, playlist, folder);
  }

  /** Imports the first bounded batch of native dropped files into the chosen list. */
  async importFiles(
    files: readonly File[],
    playlist: MediaImportRequest['playlist'],
    folder?: string,
  ): Promise<readonly MediaImportProgress[] | null> {
    const paths = files
      .slice(0, MEDIA_LIMITS.importBatch)
      .map(file => this.api.media.pathForFile(file))
      .filter(path => path !== '');
    if (paths.length === 0) {
      this.onProblem(warningNotice('media-view:import', MEDIA_IMPORT_FAILED));
      return null;
    }
    return this.importSource({kind: 'files', paths}, playlist, folder);
  }

  private async importSource(
    source: MediaImportRequest['source'],
    playlist: MediaImportRequest['playlist'],
    folder?: string,
  ): Promise<readonly MediaImportProgress[] | null> {
    const result = await requestMediaImport({
      api: this.api,
      source,
      playlist,
      folder,
      onProblem: notice => this.onProblem(notice),
    });
    if (result === null) return null;
    for (const progress of result) this.follow(progress);
    const target = folder === undefined ? playlist?.id : `folder:${folder}`;
    if (target === undefined) return result;
    // NOTE(0913vision): Only jobs that wait or run get a destination, so the
    // map never outgrows the active jobs, which are capped.
    const destinations = new Map(this.view.destinations);
    for (const {mediaId} of result) {
      if (this.active.has(mediaId)) destinations.set(mediaId, target);
    }
    this.update({destinations});
    return result;
  }

  /**
   * 새 재생목록, or 새 오디오 재생목록: main names it.
   *
   * @returns The new playlist's id, or null when it was refused.
   */
  async createPlaylist(kind: 'media' | 'audio'): Promise<string | null> {
    const result = await this.send(
      {type: 'media.playlist.create', kind},
      {
        log: 'Creating a playlist was refused',
        notice: warningNotice(
          'media-view:playlist',
          '재생목록을 만들 수 없습니다.',
        ),
      },
    );
    return result === null ? null : createdId(result);
  }

  /**
   * 복제 of a media entry: main adds a second entry on the same file.
   *
   * @returns The copy's id, or null when it was refused.
   */
  async duplicateMedia(mediaId: MediaId): Promise<string | null> {
    const result = await this.send(
      {type: 'media.duplicate', mediaId},
      {
        log: 'Copying the media was refused',
        notice: warningNotice(
          'media-view:duplicate',
          '미디어를 복제할 수 없습니다.',
        ),
      },
    );
    return result === null ? null : createdId(result);
  }

  /**
   * 복제 of a playlist: the same media ids under the copy name.
   *
   * @returns The copy's id, or null when it was refused.
   */
  async duplicatePlaylist(playlist: ChosenPlaylist): Promise<string | null> {
    const result = await this.send(
      {type: 'media.playlist.duplicate', playlist: playlistRef(playlist)},
      {
        log: 'Copying the playlist was refused',
        notice: warningNotice(
          'media-view:playlist-duplicate',
          '재생목록을 복제할 수 없습니다.',
        ),
      },
    );
    return result === null ? null : createdId(result);
  }

  /**
   * 이름 바꾸기 of a playlist, at the list's current revision, as one step of
   * 실행 취소. A blank or unchanged name changes nothing.
   */
  async renamePlaylist(
    playlist: ChosenPlaylist,
    name: string,
  ): Promise<boolean> {
    const before = chosenPlaylist(this.view.document, playlist)?.name;
    const trimmed = name.trim();
    if (
      before === undefined ||
      trimmed === '' ||
      trimmed.length > MEDIA_LIMITS.name
    ) {
      return false;
    }
    const rename = (next: string): Promise<boolean> =>
      this.writePlaylistName(playlist, next);
    const choice = captureRows(playlistRenameHistory);
    if (await rename(trimmed)) {
      playlistRenameHistory.record({before, after: trimmed, rename}, choice);
      return true;
    }
    this.onProblem(
      warningNotice(
        'media-view:playlist-name',
        '재생목록 이름을 바꿀 수 없습니다.',
        [playlist.name],
      ),
    );
    return false;
  }

  /** Gives a playlist a name at the list's current revision, as one write. */
  private async writePlaylistName(
    playlist: ChosenPlaylist,
    name: string,
  ): Promise<boolean> {
    const document = this.view.document;
    const current = chosenPlaylist(document, playlist);
    const trimmed = name.trim();
    if (
      document === null ||
      current === null ||
      trimmed === '' ||
      trimmed.length > MEDIA_LIMITS.name
    ) {
      return false;
    }
    if (trimmed === current.name && !this.unsavedName.pending) {
      return true;
    }
    return this.updatePlaylist(document, playlist, {
      change: {name: trimmed},
      completion: 'saved',
    });
  }

  /** 재생목록에서 빼기: the media leaves the playlist and stays in 모든 미디어. */
  async removeFromPlaylist(
    playlist: ChosenPlaylist,
    mediaId: MediaId,
    name: string,
  ): Promise<boolean> {
    const document = this.view.document;
    const current = chosenPlaylist(document, playlist);
    if (document === null || !current?.items.includes(mediaId)) {
      return false;
    }
    const items = current.items.filter(id => id !== mediaId);
    if (await this.updatePlaylist(document, playlist, {change: {items}})) {
      return true;
    }
    this.onProblem(
      warningNotice(
        `media-view:leave:${mediaId}`,
        '미디어를 재생목록에서 뺄 수 없습니다.',
        [name],
      ),
    );
    return false;
  }

  /**
   * 삭제 of a media item: it leaves the media list and every playlist; main
   * trashes the file unless it is in use.
   *
   * @returns Whether it went.
   */
  deleteMedia(
    mediaId: MediaId,
    name: string,
    before?: ListSelection,
  ): Promise<boolean> {
    return this.deleteInTurn(
      {type: 'media.delete', mediaId},
      {
        log: 'Deleting media was refused',
        notice: warningNotice(
          `media-view:delete:${mediaId}`,
          '미디어를 삭제할 수 없습니다.',
          [name],
        ),
      },
      before,
    );
  }

  /** Sends one delete in its turn and makes it an undo step. */
  private deleteInTurn(
    edit: Extract<MediaEdit, {type: 'media.delete' | 'media.playlist.delete'}>,
    failure: Refusal,
    before = captureRows(this.history),
  ): Promise<boolean> {
    let recorded = false;
    const removal = this.deleting.run(async () => {
      this.deletes.begin();
      let result: MediaEditOutcome | null;
      try {
        result = await this.send(edit, failure);
      } finally {
        this.deletes.end();
      }
      if (result === null) return false;
      if (!this.reportNoUndo(result, failure.notice.meta?.[0])) {
        recorded = this.recordDelete(result, before);
      }
      return true;
    });
    undoTimeline.trackDelete(removal.then(() => recorded));
    return removal;
  }

  private async historyDelete(step: HistoryStep): Promise<boolean> {
    if (!this.deletes.can(step)) return false;
    this.deletes.begin();
    this.update({});
    const result = await this.api.media
      .edit({type: step === 'undo' ? 'media.undoDelete' : 'media.redoDelete'})
      .catch(rejected)
      .finally(() => {
        this.deletes.end();
      });
    if (this.reportNoUndo(result)) return true;
    this.restored = step === 'undo' && result.ok ? result.value?.id : undefined;
    if (result.ok || result.error.reason === 'write-failed') {
      if (!this.deletes.recordStep(step, this.writtenRevision(result))) {
        undoTimeline.forget(this.history);
      }
      this.update({});
      return true;
    }
    this.forgetHistory();
    this.update({});
    this.refused('Changing media history was refused', result.error.message);
    this.onProblem(
      withFailureReason(
        warningNotice('media-view:history', '미디어를 변경할 수 없습니다.'),
        result.error.reason,
      ),
    );
    return false;
  }

  private reportNoUndo(result: MediaEditOutcome, name?: string): boolean {
    const applied = result.ok
      ? result.value
      : 'applied' in result.error
        ? result.error.applied
        : null;
    if (!applied?.noUndo) return false;
    this.onProblem(trashedNotice(applied.id, name));
    this.deletes.skipDelete(this.writtenRevision(result));
    this.update({});
    return true;
  }

  /** Makes a written delete one undo step, or drops the steps the list moved past. */
  private recordDelete(
    result: MediaEditOutcome,
    before: ListSelection | undefined,
  ): boolean {
    const recorded = this.deletes.recordDelete(this.writtenRevision(result));
    if (recorded) {
      undoTimeline.record(this.history, undefined, {before});
    } else {
      undoTimeline.forget(this.history);
    }
    this.update({});
    return recorded;
  }

  /**
   * The revision a delete, undo or redo wrote, or null when the list moved on
   * past it, so its steps no longer apply.
   */
  private writtenRevision(result: MediaEditOutcome): number | null {
    const revision = result.ok
      ? result.value?.revision
      : 'applied' in result.error
        ? result.error.applied.revision
        : null;
    return revision != null && (this.view.document?.revision ?? 0) <= revision
      ? revision
      : null;
  }

  private forgetHistory(): void {
    this.deletes.forget();
    undoTimeline.forget(this.history);
  }

  private async updatePlaylist(
    document: MediaDocument,
    playlist: ChosenPlaylist,
    input: {
      readonly change: PlaylistChange;
      readonly completion?: 'applied' | 'saved';
    },
  ): Promise<boolean> {
    const update = playlistUpdate(document, playlist, input.change);
    if (update === null) return true;
    const result = await this.api.media
      .edit({
        type: 'media.playlist.update',
        playlist: update,
        baseRevision: document.revision,
      })
      .catch(rejected);
    if (
      input.completion === 'saved' &&
      !this.unsavedName.follow(result, document.revision)
    ) {
      return false;
    }
    if (
      result.ok ||
      (result.error.reason === 'write-failed' && input.completion !== 'saved')
    ) {
      return true;
    }
    this.refused('Changing a playlist was refused', result.error.message);
    return false;
  }

  /** 삭제 of a playlist; its media stay in 모든 미디어. */
  deletePlaylist(playlist: ChosenPlaylist): Promise<boolean> {
    return this.deleteInTurn(
      {type: 'media.playlist.delete', playlist: playlistRef(playlist)},
      {
        log: 'Deleting a playlist was refused',
        notice: warningNotice(
          'media-view:playlist-delete',
          '재생목록을 삭제할 수 없습니다.',
          [playlist.name],
        ),
      },
    );
  }

  /**
   * Changes a media item's playback properties at the list's current
   * revision, keeping the ones it doesn't name.
   */
  async updateProps(mediaId: MediaId, change: MediaProps): Promise<void> {
    await this.editProps(mediaId, props => ({...props, ...change}));
  }

  /** Gives a media item another fit and place, as 미디어 속성 sets them. */
  async place(mediaId: MediaId, place: PicturePlace): Promise<void> {
    await this.editProps(mediaId, props => withPlace(props, place));
  }

  private async editProps(
    mediaId: MediaId,
    edit: (props: MediaProps | undefined) => MediaProps,
  ): Promise<void> {
    const document = this.view.document;
    const item = document?.value.items.find(({id}) => id === mediaId);
    if (document === null || item === undefined) return;
    await this.send(
      {
        type: 'media.properties.update',
        mediaId,
        changes: {props: edit(item.props)},
        baseRevision: document.revision,
      },
      {
        log: 'Changing media properties was refused',
        notice: warningNotice(
          `media-view:props:${mediaId}`,
          '미디어 속성을 저장할 수 없습니다.',
          [item.name],
        ),
      },
    );
  }

  /**
   * 이름 바꾸기 of a media item: the store renames a managed file. An
   * empty name, or one that did not change, changes nothing.
   *
   * @returns Whether the name is saved.
   */
  async rename(mediaId: MediaId, name: string): Promise<boolean> {
    const document = this.view.document;
    const item = document?.value.items.find(({id}) => id === mediaId);
    const trimmed =
      item?.internal || /^(?:[a-z]:|[\\/])/i.test(item?.file ?? '')
        ? name.trim()
        : name;
    if (
      document === null ||
      item === undefined ||
      trimmed === '' ||
      trimmed.length > MEDIA_LIMITS.name
    ) {
      return false;
    }
    if (trimmed === item.name) return true;
    const notice = warningNotice(
      `media-view:rename:${mediaId}`,
      '미디어 이름을 바꿀 수 없습니다.',
      [item.name],
    );
    if (!(await this.writeMediaName(mediaId, trimmed, notice))) return false;
    const selection = {ids: [mediaId], focus: mediaId};
    mediaRenameHistory.record(
      {
        before: item.name,
        after: trimmed,
        rename: next => this.writeMediaName(mediaId, next),
      },
      selection,
      selection,
    );
    return true;
  }

  private async writeMediaName(
    mediaId: MediaId,
    name: string,
    notice?: Notice,
  ): Promise<boolean> {
    const document = this.view.document;
    const item = document?.value.items.find(({id}) => id === mediaId);
    if (!document || !item) return false;
    if (item.name === name) return true;
    const result = await this.send(
      {
        type: 'media.properties.update',
        mediaId,
        changes: {name},
        baseRevision: document.revision,
      },
      {
        log: 'Renaming media was refused',
        notice,
      },
      outcome => outcome.ok && outcome.value !== null,
    );
    return result !== null;
  }

  /**
   * 새로 고침: main reads the media folder again now, and the list follows it,
   * as Explorer's 새로 고침 does. Tells the operator when it fails.
   */
  async refresh(): Promise<void> {
    try {
      await this.api.media.refresh();
    } catch (cause: unknown) {
      console.error('Could not refresh the media list', cause);
      this.onProblem(warningNotice('media-view:refresh', MEDIA_REFRESH_FAILED));
    }
  }

  revealFolder(folder: string): void {
    this.api.media.revealFolder({folder});
  }

  reveal(mediaId: MediaId): void {
    this.api.media.reveal(mediaId);
  }

  /** 복사 멈추기. A job that already ended changes nothing. */
  async cancel(mediaId: MediaId, name: string): Promise<void> {
    await this.send(
      {type: 'media.import.cancel', mediaId},
      {
        log: 'Stopping a media copy was refused',
        notice: warningNotice(
          `media-view:cancel:${mediaId}`,
          '복사를 멈출 수 없습니다.',
          [name],
        ),
      },
      result => result.ok || result.error.reason === 'not-found',
    );
  }

  /**
   * 다시 연결: the file dialog for one missing file. A second request while
   * one is open, such as the second click of a double click, does nothing.
   */
  async relink(mediaId: MediaId, name: string): Promise<void> {
    if (this.relinking) return;
    this.relinking = true;
    try {
      await this.send(
        {type: 'media.relink', mediaId},
        {
          log: 'Relinking media was refused',
          notice: warningNotice(
            `media-view:relink:${mediaId}`,
            '미디어 파일을 다시 연결할 수 없습니다.',
            [name],
          ),
        },
      );
    } finally {
      this.relinking = false;
    }
  }

  /**
   * Sends one media edit. One main did not take is logged and reported with
   * its notice.
   *
   * @param accepted - Which answers count as taken: by default a write,
   *   also when its file could not be saved.
   * @returns Main's answer, or null when the edit was refused.
   */
  private async send(
    edit: MediaEdit,
    refusal: {log: string; notice: Notice | undefined},
    accepted: (result: MediaEditOutcome) => boolean = written,
  ): Promise<MediaEditOutcome | null> {
    const result = await this.api.media.edit(edit).catch(rejected);
    if (accepted(result)) return result;
    if (result.ok) {
      if (refusal.notice) this.onProblem(refusal.notice);
      return null;
    }
    this.refused(refusal.log, result.error.message);
    if (!refusal.notice) return null;
    const kind =
      'reasonKind' in result.error ? result.error.reasonKind : undefined;
    this.onProblem(
      kind
        ? {...refusal.notice, detail: ioFailureText(kind, 'write')}
        : withFailureReason(refusal.notice, result.error.reason),
    );
    return null;
  }

  private refused(message: string, detail: string): void {
    this.api.log.write({level: 'warn', message, detail});
  }

  async changeFolder(command: FolderCommand): Promise<string | null> {
    const document = this.view.document;
    if (!document) return null;
    const result = await this.send(
      {type: 'media.folder', command, baseRevision: document.revision},
      {
        log: 'Changing media folders failed',
        notice: warningNotice(
          'media-view:folder',
          '미디어 폴더를 변경할 수 없습니다.',
        ),
      },
    );
    if (!result?.ok || !result.value) return null;
    return result.value.id;
  }

  private accept(document: MediaDocument): void {
    if (document.revision <= (this.view.document?.revision ?? -1)) return;
    this.deletes.follow(document.revision);
    const {folders, value} = document;
    this.update({
      document: folders
        ? {...document, folders: visibleMediaFolders(folders, value.items)}
        : document,
    });
  }

  private follow(progress: MediaImportProgress): void {
    const failure = mediaImportFailureNotice(progress);
    if (failure) this.onProblem(failure);
    if (updateActiveCopies(this.active, progress)) {
      this.update({jobs: [...this.active.values()]});
    }
    if (
      ENDED.has(progress.phase) &&
      this.view.destinations.has(progress.mediaId)
    ) {
      const destinations = new Map(this.view.destinations);
      destinations.delete(progress.mediaId);
      this.update({destinations});
    }
  }

  private setStamps(stamps: MediaStamps): void {
    noteThumbnailStamps(stamps);
    this.update({});
  }

  private setMissing(missing: MissingMedia): void {
    this.update({missing: new Set(missing)});
  }

  private update(change: Partial<MediaLibraryView>): void {
    if (change.document !== undefined && change.document !== null) {
      noteThumbnailItems(change.document.value.items, change.document.moved);
    }
    this.view = {...this.view, ...change};
    for (const listener of this.listeners) listener();
  }
}
