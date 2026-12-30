import {InTurn} from '@core/common/inTurn';
import {
  DEFAULT_BROADCAST_DETAILS,
  DEFAULT_UNLIST_REPLAY,
  DEFAULT_YOUTUBE_COMMENTS,
  DEFAULT_YOUTUBE_LICENSE,
  isYoutubeHealth,
  UNLIST_REPLAY_LABEL,
} from '@core/schema/youtube/youtube';
import type {YoutubeItem} from '@core/schema/youtube/youtubeResponse';
import type {
  YoutubeCommand,
  YoutubeReply,
  YoutubeState,
  YoutubePreferences,
  SavedYoutubeBroadcast,
  StudioAccount,
  YoutubeWork,
  YoutubeWorkKind,
} from '@core/schema/youtube/youtubeIpc';
import {
  broadcastBlocksCreation,
  broadcastBlocksService,
  broadcastDeleteReason,
  broadcastState,
  streamTitle,
  youtubePolling,
  youtubePollBackoff,
  youtubeQuotaReset,
} from '@core/youtube';
import type {Logger} from '../base/log';
import type {OAuth} from './oauth';
import type {YoutubeClient} from './client';
import {
  describeYoutubeFailure,
  YoutubeError,
  YoutubeQuotaError,
} from './failure';
import type {YoutubePersistence} from './persistence';
import type {youtubePreferencesFile} from './preferences';
import {applyBroadcastOptions} from './broadcastOptions';
import type {StudioBrowser} from './studioBrowser';
import type {
  StudioResult,
  StudioSettingResult,
  StudioSettings,
  StudioSettingsResult,
} from './studioChat';
import {studioBroadcastUrl} from './studioPage';
import {StudioTimeline} from './studioTimeline';

type OperatorCommand = Exclude<
  YoutubeCommand,
  {kind: 'listCategories' | 'listBroadcasts'}
>;
type Action<Kind extends OperatorCommand['kind']> = Extract<
  OperatorCommand,
  {kind: Kind}
>;

function studioStatus<Verified extends 'on' | 'off' | 'paused'>(
  result: StudioSettingResult<Verified>,
) {
  return 'step' in result
    ? {status: result.status, step: result.step}
    : {status: result.status};
}

const POLL_FAILURE = '방송 상태를 불러올 수 없습니다.';
const CREATED_CHECK_WINDOW = 60 * 1000;
const RECENT_STREAM_CACHE_TTL = 10 * 60 * 1000;
/** How often and how many times 방송 시작 checks that the 테스트 step began. */
const TEST_CHECK_INTERVAL = 1000;
const TEST_CHECKS = 20;
const TRANSITION_CHECK_WINDOW = TEST_CHECKS * TEST_CHECK_INTERVAL;

function transitionWork(action: 'start' | 'stop') {
  return action === 'start' ? 'broadcastStart' : 'broadcastStop';
}

type TransitionWork = ReturnType<typeof transitionWork>;

interface TransitionCheck {
  readonly broadcastId: string;
  readonly timer: ReturnType<typeof setTimeout>;
}

function commandWork(command: OperatorCommand): YoutubeWorkKind | undefined {
  if (
    command.kind === 'create' ||
    command.kind === 'attachBroadcast' ||
    command.kind === 'disableStudioChat'
  ) {
    return 'broadcastSetup';
  }
  if (command.kind === 'start' || command.kind === 'test') {
    return 'broadcastStart';
  }
  if (command.kind === 'stop') return 'broadcastStop';
  if (command.kind === 'signIn') return 'signIn';
  if (command.kind === 'signInStudio') return 'studioSignIn';
  return undefined;
}

/** Whether YouTube keeps a preview (monitor stream) for the broadcast. */
function hasMonitorStream(broadcast: YoutubeItem | undefined): boolean {
  const monitor = broadcast?.contentDetails?.['monitorStream'];
  return (
    typeof monitor === 'object' &&
    monitor !== null &&
    'enableMonitorStream' in monitor &&
    monitor.enableMonitorStream === true
  );
}

/**
 * The broadcast's short link, the form YouTube Studio's 공유 gives and the
 * church shares in KakaoTalk.
 */
function watchLink(id: string): string {
  return `https://youtu.be/${encodeURIComponent(id)}`;
}

class BroadcastBindError extends YoutubeError {}

class BroadcastOptionsPartialError extends YoutubeError {
  constructor(
    message: string,
    readonly thumbnailSaved: boolean,
  ) {
    super(message);
  }
}

interface RecentStreamCache {
  streams: YoutubeState['streams'];
  expiresAt: number;
}

/** Coordinates the account, durable broadcast identity and polling. */
export class YoutubeController {
  private readonly state: YoutubeState = {
    signedIn: false,
    streams: [],
    health: 'noData',
  };
  private timer: ReturnType<typeof setTimeout> | undefined;
  private createdCheckUntil = 0;
  private startArmedAt: number | undefined;
  private tabVisibleSince: number | undefined;
  private tabRefreshPending = false;
  private pollFailures = 0;
  private pollRetryAt = 0;
  private missedSavedBroadcast = false;
  private pollDue = false;
  private refreshPending = false;
  private lastQuotaResetLogged = 0;
  private disposed = false;
  private busy = false;
  private categoryRequest: Promise<YoutubeReply> | undefined;
  private recentStreamRequest: Promise<void> | undefined;
  private recentStreamCache: RecentStreamCache | undefined;
  private readonly preferenceWrites = new InTurn();
  private readonly broadcastWrites = new InTurn();
  private polling: Promise<void> | undefined;
  private saved: SavedYoutubeBroadcast | null = null;
  private studioSetup:
    {cancel: (thumbnail: 'upload' | 'skip') => void} | undefined;
  private deletedBroadcastId: string | undefined;
  private preferences: YoutubePreferences = DEFAULT_BROADCAST_DETAILS;
  private workId = 0;
  private readonly transitionChecks = new Map<
    TransitionWork,
    TransitionCheck
  >();

  constructor(
    private readonly oauth: OAuth,
    private readonly client: YoutubeClient,
    private readonly options: {
      changed: (state: YoutubeState) => void;
      persistence: YoutubePersistence;
      serviceName?: (id: string) => Promise<string | undefined>;
      preferences?: ReturnType<typeof youtubePreferencesFile>;
      writeClipboard: (text: string) => Promise<void>;
      openBrowser: (url: string) => Promise<void>;
      studio?: Pick<
        StudioBrowser,
        'checkAccount' | 'signIn' | 'signOut' | 'applySettings'
      >;
      log: Pick<Logger, 'info' | 'warn' | 'error'>;
    },
  ) {}

  /** Restores the selected stream and any broadcast left by the last session. */
  async initialize(): Promise<void> {
    try {
      const preferences = await this.options.preferences?.read();
      if (preferences) this.setPreferences(preferences);
    } catch (error) {
      this.options.log.warn(
        'Could not read YouTube preferences',
        describeYoutubeFailure(error),
      );
      this.state.reason = '방송 설정을 불러올 수 없습니다.';
    }
    try {
      this.saved = await this.options.persistence.readBroadcast();
      if (this.saved) {
        this.state.broadcastId = this.saved.broadcastId;
        this.state.serviceId = this.saved.serviceId;
        const name = await this.readServiceName(this.saved.serviceId);
        if (name) this.state.serviceName = name;
        this.state.streamId = this.saved.streamId;
        this.state.link = watchLink(this.saved.broadcastId);
        this.restoreStudioResults(this.saved);
      }
      try {
        const {id, name} = await this.options.persistence.readStream();
        if (id && !this.saved) this.state.streamId = id;
        if (id && id === this.state.streamId) this.state.streamName = name;
      } catch (error) {
        this.options.log.warn(
          'Could not read the selected YouTube stream',
          describeYoutubeFailure(error),
        );
        this.state.reason = '스트림 선택을 불러올 수 없습니다.';
      }
      this.state.signedIn = await this.oauth.signedIn();
      if (this.state.signedIn) {
        this.state.clientId = await this.oauth.clientId();
        if (this.saved) this.schedule(0);
        this.state.channel = (await this.client.channel())?.snippet?.title;
      }
    } catch (error) {
      this.options.log.warn(
        'Could not restore the YouTube account or broadcast',
        describeYoutubeFailure(error),
      );
      this.state.reason = 'YouTube 계정 정보를 불러올 수 없습니다.';
    }
    this.emit();
    const restored = this.saved;
    if (this.options.studio && !this.disposed) {
      this.setStudioAccount(await this.options.studio.checkAccount());
      if (
        restored &&
        this.saved === restored &&
        this.state.studioAccount === 'signed-in' &&
        this.isEditableBroadcast(restored.broadcastId) &&
        !this.studioSetup &&
        !this.busy &&
        (!this.state.studioChat ||
          !this.state.studioComments ||
          !this.state.studioReplay)
      ) {
        this.readStudioSettings(restored.broadcastId, new StudioTimeline());
      }
    }
  }

  private restoreStudioResults(saved: SavedYoutubeBroadcast): void {
    const studio = saved.studio;
    if (studio?.broadcastId !== saved.broadcastId) return;
    if (studio.studioChat) {
      this.state.studioChat = studioStatus(studio.studioChat);
    }
    if (studio.studioComments) {
      this.state.studioComments = studioStatus(studio.studioComments);
    }
    if (studio.studioReplay) {
      this.state.studioReplay = studioStatus(studio.studioReplay);
    }
  }

  /** Returns a snapshot for IPC. */
  get(): YoutubeState {
    return {
      ...this.state,
      streams: [...this.state.streams],
      ...(this.startArmedAt !== undefined ? {startArmed: true} : {}),
    };
  }

  /** Runs one operator action and returns its result. */
  async command(command: YoutubeCommand): Promise<YoutubeReply> {
    return this.runCommand(command);
  }

  private async runCommand(
    command: YoutubeCommand,
    signal?: 'active',
  ): Promise<YoutubeReply> {
    const started = performance.now();
    if (this.disposed) return {ok: false, state: this.get()};
    if (command.kind === 'listCategories') {
      this.categoryRequest ??= this.loadCategories().finally(() => {
        this.categoryRequest = undefined;
      });
      return this.categoryRequest;
    }
    if (command.kind === 'listBroadcasts') return this.listBroadcasts();
    if (
      this.busy ||
      (command.kind === 'disableStudioChat' && this.studioSetup)
    ) {
      return {
        ok: false,
        state: this.get(),
        reason:
          command.kind === 'signOutStudio'
            ? '다른 YouTube 요청이 진행 중이므로 스튜디오에서 로그아웃할 수 없습니다.'
            : '다른 YouTube 요청이 진행 중이므로 요청을 처리할 수 없습니다.',
      };
    }
    if (
      command.kind === 'signInStudio' &&
      this.state.work?.studioSignIn?.phase === 'running'
    ) {
      return {
        ok: false,
        state: this.get(),
        reason: '스튜디오 로그인이 진행 중입니다.',
      };
    }
    this.busy = true;
    if (
      command.kind === 'signOut' ||
      command.kind === 'stop' ||
      ((command.kind === 'cancelStart' ||
        (command.kind === 'transitionBroadcast' &&
          command.action === 'stop')) &&
        command.broadcastId === this.state.broadcastId)
    ) {
      this.disarm();
    }
    let work =
      command.kind === 'transitionBroadcast' ||
      ((command.kind === 'create' || command.kind === 'attachBroadcast') &&
        this.studioSetup)
        ? undefined
        : commandWork(command);
    if (work !== undefined) {
      if (work === 'broadcastStart' || work === 'broadcastStop') {
        this.clearTransitionCheck(work);
      }
      this.startWork(work);
      this.emit();
    }
    try {
      await this.polling;
      if (
        this.state.quotaResetAt !== undefined &&
        (command.kind !== 'listStreams' || command.refresh)
      ) {
        delete this.state.quotaResetAt;
        this.tabRefreshPending ||=
          this.tabVisibleSince !== undefined && this.canPoll();
        this.cancelTimer();
      }
      delete this.state.reason;
      this.checkCurrentBroadcast(command);
      if (command.kind === 'transitionBroadcast') {
        work = transitionWork(command.action);
        this.clearTransitionCheck(work);
        this.startWork(work);
        this.emit();
      }
      await this.dispatch(command, started, signal);
      if (work === 'broadcastSetup' && !this.studioSetup) {
        this.finishWork(work, this.setupFailed() ? 'failed' : 'done');
      } else if (work === 'signIn') {
        this.finishWork(work, this.state.signedIn ? 'done' : 'failed');
      } else if (
        command.kind === 'transitionBroadcast' &&
        this.startArmedAt === undefined
      ) {
        this.watchTransition(command);
      } else if (work === 'broadcastStart' || work === 'broadcastStop') {
        this.finishWork(work, 'done');
      }
      if (command.kind !== 'listStreams') this.emit();
      return {ok: true, state: this.get()};
    } catch (error) {
      if (!(
        error instanceof BroadcastBindError ||
        error instanceof YoutubeQuotaError
      )) {
        this.options.log.warn(
          `YouTube command failed (${command.kind})`,
          describeYoutubeFailure(error),
        );
      }
      const reason =
        error instanceof Error
          ? error.message.slice(0, 240)
          : 'YouTube 요청을 처리할 수 없습니다.';
      this.state.reason = reason;
      if (
        work !== undefined &&
        !(work === 'broadcastSetup' && this.studioSetup)
      ) {
        this.finishWork(
          work,
          work === 'signIn' && this.state.signedIn ? 'done' : 'failed',
        );
      }
      this.emit();
      return {
        ok: false,
        state: this.get(),
        reason,
        ...(error instanceof BroadcastOptionsPartialError &&
        error.thumbnailSaved
          ? {thumbnailSaved: true}
          : {}),
      };
    } finally {
      this.busy = false;
      if (
        this.timer === undefined ||
        this.refreshPending ||
        this.tabRefreshPending
      ) {
        this.schedule(this.pollDue ? 0 : undefined);
      }
    }
  }

  private setupFailed(apiFailed = this.state.reason !== undefined): boolean {
    const {studioChat, studioComments, studioReplay} = this.state;
    return (
      apiFailed ||
      [studioChat, studioComments, studioReplay].some(
        setting =>
          setting?.status === 'failed' || setting?.status === 'signed-out',
      )
    );
  }

  private startWork(kind: YoutubeWorkKind): void {
    this.state.work = {
      ...this.state.work,
      [kind]: {id: ++this.workId, phase: 'running'},
    };
  }

  private finishWork(
    kind: YoutubeWorkKind,
    phase: Exclude<YoutubeWork['phase'], 'running'>,
  ): void {
    const job = this.state.work?.[kind];
    if (job?.phase === 'running') {
      this.state.work = {...this.state.work, [kind]: {...job, phase}};
    }
  }

  /** Releases the polling timer. */
  dispose(): void {
    this.disposed = true;
    this.startArmedAt = undefined;
    this.cancelStudioSetup('skip');
    this.recentStreamCache = undefined;
    this.cancelTimer();
    for (const kind of this.transitionChecks.keys()) {
      this.clearTransitionCheck(kind);
    }
  }

  /** Waits for verified settings and broadcast identity writes before shutdown. */
  flushBroadcastWrites(): Promise<void> {
    return this.broadcastWrites.idle();
  }

  private checkCurrentBroadcast(command: OperatorCommand): void {
    if (
      (command.kind === 'updateBroadcast' ||
        command.kind === 'updatePrivacy' ||
        command.kind === 'transitionBroadcast' ||
        command.kind === 'cancelStart' ||
        command.kind === 'disableStudioChat') &&
      !this.isEditableBroadcast(command.broadcastId)
    ) {
      throw new YoutubeError(
        '방송 상태가 바뀌었으므로 방송을 변경할 수 없습니다.',
      );
    }
  }

  private isEditableBroadcast(id: string): boolean {
    return (
      this.state.broadcastId === id &&
      this.state.lifecycle !== 'complete' &&
      this.state.signedIn
    );
  }

  private async dispatch(
    command: OperatorCommand,
    started: number,
    signal?: 'active',
  ): Promise<void> {
    switch (command.kind) {
      case 'signIn':
        return this.signIn(command);
      case 'signOut':
        return this.signOut();
      case 'saveDetails':
        return this.saveDetails(command.details);
      case 'saveThumbnail':
        return this.saveThumbnail(command.thumbnail);
      case 'saveBroadcastOptions':
        return this.saveBroadcastOptions(command);
      case 'listStreams':
        return this.listStreams(command);
      case 'pickStream':
        return this.pickStream(command.streamId);
      case 'copyStream':
        return this.copyStream(command.field);
      case 'create':
        return this.create(command, new StudioTimeline(started));
      case 'attachBroadcast':
        return this.attachBroadcast(command, new StudioTimeline(started));
      case 'updateBroadcast':
      case 'update':
        return this.update(command);
      case 'updatePrivacy':
        return this.updatePrivacy(command);
      case 'test':
        return this.start('testing');
      case 'start':
        return this.start('live');
      case 'cancelStart':
        return;
      case 'transitionBroadcast':
        return this.transitionBroadcast(command.action, signal);
      case 'stop':
        return this.stop();
      case 'deleteBroadcast':
        return this.deleteBroadcast(command.broadcastId);
      case 'openStudio':
        return this.openStudio(command.broadcastId);
      case 'signInStudio':
        return this.signInStudio();
      case 'signOutStudio':
        return this.signOutStudio();
      case 'disableStudioChat':
        await this.applyStudioSettings(command.broadcastId);
        return;
    }
  }

  private setStudioAccount(status: StudioAccount): void {
    this.state.studioAccount = status;
    this.emit();
  }

  private async signInStudio(): Promise<void> {
    if (!this.options.studio) {
      throw new YoutubeError('스튜디오 로그인 창을 열 수 없습니다.');
    }
    await this.options.studio.signIn(status => {
      if (status !== 'signing-in') {
        this.finishWork(
          'studioSignIn',
          status === 'signed-in' ? 'done' : 'failed',
        );
      }
      this.setStudioAccount(status);
    });
  }

  private async signOutStudio(): Promise<void> {
    if (!this.options.studio) {
      throw new YoutubeError(
        '전용 브라우저를 사용할 수 없으므로 스튜디오에서 로그아웃할 수 없습니다.',
      );
    }
    await this.options.studio.signOut();
    this.state.studioAccount = 'signed-out';
  }

  private async applyStudioSettings(
    broadcastId: string,
    settings: Partial<StudioSettings> = {},
  ): Promise<StudioSettingsResult | undefined> {
    if (
      !this.options.studio ||
      !this.isEditableBroadcast(broadcastId) ||
      this.disposed
    ) {
      return undefined;
    }
    this.cancelStudioSetup();
    this.showStudioPending();
    const result = await this.runStudioSettings(broadcastId, settings, {
      currentId: () => broadcastId,
    });
    const reported = this.reportStudioResult(broadcastId, result);
    this.emit();
    return reported;
  }

  private showStudioPending(): void {
    this.state.studioChat = {status: 'pending', step: 'browser'};
    this.state.studioComments = {status: 'pending', step: 'browser'};
    this.state.studioReplay = {status: 'pending', step: 'browser'};
    this.emit();
  }

  private async runStudioSettings(
    target: string | Promise<string | undefined>,
    settings: Partial<StudioSettings> | 'read',
    {
      currentId,
      signal,
      timeline,
      apiSetupDone,
      thumbnailDone,
      tracked,
    }: {
      currentId: () => string | undefined;
      signal?: AbortSignal;
      timeline?: StudioTimeline;
      apiSetupDone?: Promise<void>;
      thumbnailDone?: Promise<boolean>;
      tracked?: Promise<boolean>;
    },
  ): Promise<StudioSettingsResult | undefined> {
    const failed = {status: 'failed', step: 'browser'} as const;
    return this.options.studio
      ?.applySettings(
        target,
        settings === 'read'
          ? settings
          : {
              comments:
                settings.comments ??
                this.preferences.comments ??
                DEFAULT_YOUTUBE_COMMENTS,
              unlistReplay:
                settings.unlistReplay ??
                this.preferences.unlistReplay ??
                DEFAULT_UNLIST_REPLAY,
            },
        {
          signal,
          timeline,
          apiSetupDone,
          thumbnailDone,
          progress: (setting, step) => {
            const id = currentId();
            if (
              !id ||
              this.disposed ||
              signal?.aborted ||
              !this.isEditableBroadcast(id) ||
              this.state[setting]?.status !== 'pending'
            ) {
              return;
            }
            this.state[setting] = {status: 'pending', step};
            this.emit();
          },
          result: (...args) => {
            const id = currentId();
            if (!id || signal?.aborted) return;
            if (this.isEditableBroadcast(id) || !tracked) {
              this.settleStudioRow(id, ...args);
              return;
            }
            void tracked
              .then(saved => {
                if (saved && !signal?.aborted) {
                  this.settleStudioRow(id, ...args);
                }
              })
              .catch((error: unknown) =>
                this.options.log.warn(
                  'Could not publish Studio row',
                  describeYoutubeFailure(error),
                ),
              );
          },
        },
      )
      .catch(() => ({chat: failed, comments: failed, replay: failed}));
  }

  private settleStudioRow(
    broadcastId: string,
    ...args: Parameters<StudioResult>
  ): void {
    const [setting, result] = args;
    if (
      this.disposed ||
      !this.isEditableBroadcast(broadcastId) ||
      this.state[setting]?.status !== 'pending'
    ) {
      return;
    }
    if (setting === 'studioComments') {
      this.state.studioComments = studioStatus(result);
    } else {
      this.state[setting] = studioStatus(result);
    }
    if (result.status === 'signed-out') {
      this.state.studioAccount = 'signed-out';
    } else if (result.status !== 'failed') {
      this.state.studioAccount = 'signed-in';
    }
    this.persistStudioResult(broadcastId, ...args);
    this.emit();
  }

  private persistStudioResult(
    broadcastId: string,
    ...[setting, result]: Parameters<StudioResult>
  ): void {
    if (result.status === 'failed' || result.status === 'signed-out') return;
    const verifiedAt = new Date().toISOString();
    void this.broadcastWrites
      .run(async () => {
        if (this.saved?.broadcastId !== broadcastId) return;
        const studio =
          this.saved.studio?.broadcastId === broadcastId
            ? this.saved.studio
            : {broadcastId};
        const next =
          setting === 'studioComments'
            ? {...studio, studioComments: {status: result.status, verifiedAt}}
            : {...studio, [setting]: {status: result.status, verifiedAt}};
        this.saved = {...this.saved, studio: next};
        await this.options.persistence.writeBroadcast(this.saved);
      })
      .catch((error: unknown) =>
        this.options.log.warn(
          'Could not save verified Studio setting',
          describeYoutubeFailure(error),
        ),
      );
  }

  private reportStudioResult(
    broadcastId: string,
    result: StudioSettingsResult | undefined,
  ): StudioSettingsResult | undefined {
    if (!result || !this.isEditableBroadcast(broadcastId) || this.disposed) {
      return undefined;
    }
    this.logStudioSetting(broadcastId, 'live chat', result.chat);
    this.logStudioSetting(broadcastId, 'comments', result.comments);
    this.logStudioSetting(broadcastId, 'replay', result.replay);
    this.settleStudioRow(broadcastId, 'studioReplay', result.replay);
    this.settleStudioRow(broadcastId, 'studioChat', result.chat);
    this.settleStudioRow(broadcastId, 'studioComments', result.comments);
    return result;
  }

  private cancelStudioSetup(thumbnail: 'upload' | 'skip' = 'upload'): void {
    const setup = this.studioSetup;
    if (!setup) return;
    this.studioSetup = undefined;
    setup.cancel(thumbnail);
    if (this.state.studioChat?.status === 'pending') {
      delete this.state.studioChat;
    }
    if (this.state.studioComments?.status === 'pending') {
      delete this.state.studioComments;
    }
    if (this.state.studioReplay?.status === 'pending') {
      delete this.state.studioReplay;
    }
    this.finishWork('broadcastSetup', 'done');
  }

  private prepareStudioSetup(
    settings: Partial<StudioSettings> | 'read',
    timeline: StudioTimeline,
  ) {
    if (!this.options.studio || this.disposed) return undefined;
    const setup = new AbortController();
    let uploadThumbnail = settings !== 'read';
    const activeSetup = {
      cancel: (thumbnail: 'upload' | 'skip') => {
        if (thumbnail === 'skip') uploadThumbnail = false;
        setup.abort();
      },
    };
    this.studioSetup = activeSetup;
    const target = Promise.withResolvers<string | undefined>();
    const apiSetupDone = Promise.withResolvers<undefined>();
    const tracked = Promise.withResolvers<boolean>();
    const thumbnail = this.preferences.thumbnail;
    const thumbnailDone = Promise.all([
      target.promise,
      tracked.promise,
      apiSetupDone.promise,
    ]).then(([broadcastId, saved]) =>
      uploadThumbnail && broadcastId && saved && this.state.signedIn
        ? this.setSetupThumbnail(broadcastId, timeline, thumbnail)
        : true,
    );
    let id: string | undefined;
    let writesFinished = false;
    let missed: string[] | undefined;
    const result = this.runStudioSettings(target.promise, settings, {
      currentId: () => id,
      signal: setup.signal,
      timeline,
      apiSetupDone: apiSetupDone.promise,
      thumbnailDone,
      tracked: tracked.promise,
    });
    void Promise.all([result, apiSetupDone.promise, thumbnailDone])
      .then(([result, , thumbnailOk]) => {
        if (this.studioSetup !== activeSetup) return;
        this.studioSetup = undefined;
        if (id && !setup.signal.aborted) this.reportStudioResult(id, result);
        if (missed && !thumbnailOk && this.state.broadcastId === id) {
          this.reportMissedSetup([...missed, '미리보기 이미지']);
        }
        this.finishWork(
          'broadcastSetup',
          this.setupFailed(!missed || missed.length > 0 || !thumbnailOk)
            ? 'failed'
            : 'done',
        );
        this.emit();
      })
      .catch((error: unknown) =>
        this.options.log.warn(
          'Could not publish Studio setup',
          describeYoutubeFailure(error),
        ),
      );
    return {
      broadcastExists: (broadcastId: string) => {
        timeline.mark('broadcast exists');
        id = broadcastId;
        target.resolve(broadcastId);
      },
      broadcastTracked: () => tracked.resolve(true),
      finishApiSetup: (writes?: {missed?: string[]}) => {
        if (writesFinished) return;
        writesFinished = true;
        missed = writes?.missed;
        if (writes) {
          timeline.mark('API writes done');
        } else {
          uploadThumbnail = false;
          setup.abort();
          target.resolve(undefined);
        }
        tracked.resolve(false);
        apiSetupDone.resolve(undefined);
      },
    };
  }

  private logStudioSetting(
    broadcastId: string,
    setting: 'live chat' | 'comments' | 'replay',
    result: StudioSettingResult<'on' | 'off' | 'paused'>,
  ): void {
    const {log} = this.options;
    if (result.status === 'failed') {
      const picture = result.screenshot ? ` (${result.screenshot})` : '';
      log.warn(
        `Could not verify Studio ${setting} for ${broadcastId} at step ${result.step}${picture}`,
        result.detail ?? 'no page description',
      );
    } else if (result.status === 'signed-out') {
      log.warn(
        `Could not verify Studio ${setting} for ${broadcastId}: Studio is signed out`,
      );
    } else {
      log.info(
        `Verified Studio ${setting} ${result.status} for ${broadcastId}`,
      );
    }
  }

  private async openStudio(broadcastId: string): Promise<void> {
    if (!this.isEditableBroadcast(broadcastId)) {
      throw new YoutubeError('YouTube Studio를 열 수 없습니다.');
    }
    try {
      await this.options.openBrowser(studioBroadcastUrl(broadcastId));
    } catch (error) {
      throw new YoutubeError(
        '기본 브라우저에서 YouTube Studio를 열 수 없습니다.',
        {
          cause: error,
        },
      );
    }
  }

  /** Signs in and restores polling if there is a saved broadcast. */
  private async signIn({
    clientId,
    clientSecret,
  }: Action<'signIn'>): Promise<void> {
    await this.recentStreamRequest;
    await this.oauth.signIn(clientId, clientSecret);
    this.recentStreamCache = undefined;
    this.state.signedIn = true;
    this.state.clientId = clientId;
    if (this.saved) this.schedule(0);
    this.state.channel = (await this.client.channel())?.snippet?.title;
  }

  /** Forgets the account and clears its transient state. */
  private async signOut(): Promise<void> {
    this.cancelStudioSetup('skip');
    await Promise.all([this.categoryRequest, this.recentStreamRequest]);
    await this.oauth.signOut();
    this.recentStreamCache = undefined;
    this.cancelTimer();
    this.state.signedIn = false;
    this.state.streams = [];
    delete this.state.signalActive;
    this.state.health = 'noData';
    this.pollFailures = 0;
    this.missedSavedBroadcast = false;
    this.pollDue = false;
    this.refreshPending = false;
    this.tabRefreshPending = false;
    delete this.state.quotaResetAt;
    delete this.state.channel;
    delete this.state.clientId;
    delete this.state.categories;
  }

  /** Saves or removes the default thumbnail. */
  private saveThumbnail(
    thumbnail: Action<'saveThumbnail'>['thumbnail'],
  ): Promise<void> {
    return this.preferenceWrites.run(() =>
      this.savePreferences({
        ...this.preferences,
        thumbnail: thumbnail ?? undefined,
      }),
    );
  }

  /** Publishes the channel streams before looking up keys from recent broadcasts. */
  private async listStreams({refresh}: Action<'listStreams'>): Promise<void> {
    const streams = new Map(
      (await this.client.streams()).map(item => [item.id, streamTitle(item)]),
    );
    if (refresh) await this.recentStreamRequest;
    this.state.streams = [...streams].map(([id, title]) => ({id, title}));
    this.emit();
    if (this.disposed) return;
    const cached = this.recentStreamCache;
    if (!refresh && cached && Date.now() < cached.expiresAt) {
      this.appendRecentStreams(cached.streams);
      return;
    }
    if (this.recentStreamRequest) return;
    this.recentStreamCache = undefined;
    this.recentStreamRequest = this.loadRecentStreams(
      new Set(streams.keys()),
    ).finally(() => {
      this.recentStreamRequest = undefined;
    });
  }

  private async loadRecentStreams(
    knownIds: ReadonlySet<string>,
  ): Promise<void> {
    try {
      const recent = await this.client.recentStreams(knownIds);
      if (this.disposed) return;
      if (recent.missing) {
        this.options.log.warn(
          'Could not find some recent YouTube streams',
          `YouTube omitted ${recent.missing} requested streams`,
        );
      }
      this.recentStreamCache = {
        streams: recent.streams,
        expiresAt: Date.now() + RECENT_STREAM_CACHE_TTL,
      };
      this.appendRecentStreams(recent.streams);
    } catch (error) {
      this.options.log.warn(
        'Could not load recent YouTube streams',
        describeYoutubeFailure(error),
      );
    }
  }

  private appendRecentStreams(streams: YoutubeState['streams']): void {
    const knownIds = new Set(this.state.streams.map(({id}) => id));
    this.state.streams.push(...streams.filter(({id}) => !knownIds.has(id)));
    this.emit();
  }

  /** Saves the selected stream for future broadcasts. */
  private async pickStream(streamId: string): Promise<void> {
    if (this.hasActiveBroadcast()) {
      throw new YoutubeError('방송 중에는 스트림을 변경할 수 없습니다.');
    }
    const stream = this.state.streams.find(({id}) => id === streamId);
    if (!stream) {
      throw new YoutubeError('목록에서 스트림을 선택하십시오.');
    }
    await this.options.persistence.writeStream(streamId, stream.title);
    this.state.streamId = streamId;
    this.state.streamName = stream.title;
    delete this.state.signalActive;
    this.state.health = 'noData';
  }

  private async copyStream(
    field: Action<'copyStream'>['field'],
  ): Promise<void> {
    if (!this.state.signedIn) {
      throw new YoutubeError('YouTube에 로그인하십시오.');
    }
    const {streamId} = this.state;
    if (!streamId) throw new YoutubeError('스트림을 선택하십시오.');
    const missing =
      field === 'key'
        ? '키를 불러올 수 없습니다.'
        : '서버 주소를 불러올 수 없습니다.';
    const value = await this.client
      .streamIngestionValue(
        streamId,
        field === 'key' ? 'streamName' : 'ingestionAddress',
      )
      .catch((error: unknown) => {
        throw new YoutubeError(missing, {cause: error});
      });
    if (!value || this.disposed) throw new YoutubeError(missing);
    try {
      await this.options.writeClipboard(value);
    } catch (error) {
      throw new YoutubeError('클립보드에 복사할 수 없습니다.', {cause: error});
    }
  }

  /** Creates the broadcast and sets up its stream, category and thumbnail. */
  private async create(
    {settings, serviceId, directStart}: Action<'create'>,
    timeline: StudioTimeline,
  ): Promise<void> {
    const streamId = this.state.streamId;
    if (!streamId) {
      throw new YoutubeError('방송에 사용할 스트림을 선택하십시오.');
    }
    if (broadcastBlocksCreation(this.state, serviceId)) {
      throw new YoutubeError(
        '진행 중인 방송이 있으므로 새 방송을 만들 수 없습니다.',
      );
    }
    if (
      !(await timeline.time('readStream', () => this.client.stream(streamId)))
    ) {
      await this.clearStream();
      throw new YoutubeError('스트림을 찾을 수 없습니다.');
    }
    let startStudio = this.studioSetup
      ? undefined
      : this.prepareStudioSetup(settings, timeline);
    try {
      const broadcast = await timeline.time('insert', () =>
        this.client.create(settings, directStart),
      );
      const createdAt = Date.now();
      if (!startStudio && this.options.studio && !this.disposed) {
        this.cancelStudioSetup();
        this.startWork('broadcastSetup');
        startStudio = this.prepareStudioSetup(settings, timeline);
      }
      startStudio?.broadcastExists(broadcast.id);
      await this.trackBroadcast(
        {
          broadcastId: broadcast.id,
          serviceId,
          streamId,
          bound: false,
          createdAt: new Date(createdAt).toISOString(),
        },
        {
          ...broadcastState(broadcast),
          title: settings.title,
          description: settings.description,
          privacy: settings.privacy,
          lifecycle: 'created',
        },
        timeline,
      );
      if (this.studioSetup) this.showStudioPending();
      else this.emit();
      startStudio?.broadcastTracked();
      this.schedule();
      await this.finishSetup(broadcast.id, settings, {
        timeline,
        finishApiSetup: startStudio?.finishApiSetup,
      });
    } finally {
      startStudio?.finishApiSetup();
    }
  }

  private async listBroadcasts(): Promise<YoutubeReply> {
    const reason = '방송 목록을 불러올 수 없습니다.';
    if (!this.state.signedIn) return {ok: false, state: this.get(), reason};
    try {
      const broadcasts = await this.client.selectableBroadcasts();
      return {ok: true, state: this.get(), broadcasts};
    } catch (error) {
      this.options.log.warn(
        'Could not list YouTube broadcasts',
        describeYoutubeFailure(error),
      );
      return {ok: false, state: this.get(), reason};
    }
  }

  private async attachBroadcast(
    {broadcastId, serviceId}: Action<'attachBroadcast'>,
    timeline: StudioTimeline,
  ): Promise<void> {
    const {signedIn, streamId} = this.state;
    if (!signedIn || !streamId) {
      throw new YoutubeError('방송에 사용할 스트림을 선택하십시오.');
    }
    if (broadcastBlocksService(this.state, serviceId)) {
      throw new YoutubeError('다른 예배의 방송이 진행 중입니다.');
    }
    const broadcast = await this.client.broadcast(broadcastId);
    const fields = broadcastState(broadcast);
    if (!fields.lifecycle || fields.lifecycle === 'complete') {
      throw new YoutubeError('방송을 불러올 수 없습니다.');
    }
    if (broadcast?.contentDetails?.['boundStreamId'] !== streamId) {
      if (!(await this.client.stream(streamId))) {
        throw new YoutubeError('스트림을 찾을 수 없습니다.');
      }
      await this.bindStream({broadcastId, streamId});
    }
    this.cancelStudioSetup();
    await this.trackBroadcast(
      {broadcastId, serviceId, streamId, bound: true},
      fields,
      timeline,
    );
    this.readStudioSettings(broadcastId, timeline);
    this.refreshPending = true;
  }

  private readStudioSettings(
    broadcastId: string,
    timeline: StudioTimeline,
  ): void {
    if (this.options.studio && !this.disposed) {
      if (this.state.work?.broadcastSetup?.phase !== 'running') {
        this.startWork('broadcastSetup');
      }
      this.showStudioPending();
      const studio = this.prepareStudioSetup('read', timeline);
      studio?.broadcastExists(broadcastId);
      studio?.broadcastTracked();
      studio?.finishApiSetup({missed: []});
    }
  }

  private async trackBroadcast(
    saved: SavedYoutubeBroadcast,
    {
      title,
      description,
      privacy,
      lifecycle,
      scheduledStart,
    }: ReturnType<typeof broadcastState>,
    timeline: StudioTimeline,
  ): Promise<void> {
    const {broadcastId, serviceId} = saved;
    const previous = this.saved;
    const previousName = this.state.serviceName;
    const name = await timeline.time('readServiceName', () =>
      this.readServiceName(serviceId),
    );
    await timeline.time('writeBroadcast', () =>
      this.broadcastWrites.run(async () => {
        const studio = this.saved?.studio;
        const next =
          this.saved?.broadcastId === saved.broadcastId &&
          studio?.broadcastId === saved.broadcastId
            ? {...saved, studio}
            : saved;
        await this.options.persistence.writeBroadcast(next);
        this.saved = next;
      }),
    );
    for (const kind of this.transitionChecks.keys()) {
      this.settleTransition(kind, 'done');
    }
    Object.assign(this.state, {
      broadcastId,
      serviceId,
      title,
      description,
      privacy,
      lifecycle,
      scheduledStart,
      health: 'noData',
      link: watchLink(broadcastId),
    });
    delete this.state.signalActive;
    this.disarm();
    if (name) this.state.serviceName = name;
    else delete this.state.serviceName;
    this.createdCheckUntil = saved.createdAt
      ? Date.parse(saved.createdAt) + CREATED_CHECK_WINDOW
      : 0;
    this.missedSavedBroadcast = false;
    this.deletedBroadcastId = undefined;
    delete this.state.studioChat;
    delete this.state.studioComments;
    delete this.state.studioReplay;
    if (previous && previous.broadcastId !== broadcastId) {
      this.options.log.info('Replaced the tracked YouTube broadcast', {
        previous: {
          broadcastId: previous.broadcastId,
          serviceId: previous.serviceId,
          serviceName: previousName,
        },
        current: {broadcastId, serviceId, serviceName: name},
      });
    }
  }

  private async readServiceName(
    serviceId: string,
  ): Promise<string | undefined> {
    try {
      return await this.options.serviceName?.(serviceId);
    } catch (error) {
      this.options.log.warn(
        'Could not read the YouTube broadcast service name',
        describeYoutubeFailure(error),
      );
      return undefined;
    }
  }

  private async finishSetup(
    id: string,
    settings: Action<'create'>['settings'],
    {
      timeline,
      finishApiSetup,
    }: {
      timeline: StudioTimeline;
      finishApiSetup: ((writes: {missed?: string[]}) => void) | undefined;
    },
  ): Promise<void> {
    const [bound, video, thumbnail] = await Promise.allSettled([
      this.bind(timeline),
      this.setVideoOptions(id, settings, timeline),
      finishApiSetup
        ? undefined
        : this.setSetupThumbnail(id, timeline, this.preferences.thumbnail),
    ]);
    finishApiSetup?.(
      bound.status === 'fulfilled' && video.status === 'fulfilled'
        ? {missed: video.value}
        : {},
    );
    if (bound.status === 'rejected') throw bound.reason;
    if (video.status === 'rejected') throw video.reason;
    if (thumbnail.status === 'rejected') throw thumbnail.reason;
    const missed = video.value;
    if (thumbnail.value === false) missed.push('미리보기 이미지');
    this.reportMissedSetup(missed);
  }

  private reportMissedSetup(missed: string[]): void {
    if (missed.length > 0) {
      this.state.reason = `방송은 만들었지만 ${missed.join('와 ')}를 YouTube에 넣을 수 없습니다.`;
    }
  }

  private async setVideoOptions(
    id: string,
    settings: Action<'create'>['settings'],
    timeline: StudioTimeline,
  ): Promise<string[]> {
    const missed: string[] = [];
    try {
      await timeline.time('setCategory', () =>
        this.client.setCategory(id, settings),
      );
    } catch (error) {
      this.options.log.warn(
        'Could not set the YouTube category',
        describeYoutubeFailure(error),
      );
      missed.push('카테고리');
    }
    try {
      await timeline.time('updateLicense', () =>
        this.client.updateLicense(
          id,
          settings.license ??
            this.preferences.license ??
            DEFAULT_YOUTUBE_LICENSE,
        ),
      );
    } catch (error) {
      this.options.log.warn(
        'Could not set the YouTube license',
        describeYoutubeFailure(error),
      );
      missed.push('라이선스');
    }
    return missed;
  }

  private async setSetupThumbnail(
    id: string,
    timeline: StudioTimeline,
    thumbnail: YoutubePreferences['thumbnail'],
  ): Promise<boolean> {
    if (!thumbnail || this.disposed) return true;
    try {
      await timeline.time('setThumbnail', () =>
        this.client.setThumbnail(id, thumbnail),
      );
      return true;
    } catch (error) {
      this.options.log.warn(
        'Could not set the YouTube thumbnail',
        describeYoutubeFailure(error),
      );
      return false;
    }
  }

  /** Updates the current broadcast metadata after YouTube accepts it. */
  private async update(
    command: Action<'update' | 'updateBroadcast'>,
  ): Promise<void> {
    const broadcastId = this.broadcastId();
    await this.client.update(broadcastId, command);
    this.state.title = command.title;
    this.state.description = command.description;
    this.state.privacy = command.privacy;
    this.emit();
    await this.applyStudioSettings(broadcastId);
  }

  /** Changes visibility without updating the rest of the broadcast metadata. */
  private async updatePrivacy({
    broadcastId,
    privacy,
  }: Action<'updatePrivacy'>): Promise<void> {
    await this.client.updatePrivacy(broadcastId, privacy);
    this.state.privacy = privacy;
    this.emit();
    await this.applyStudioSettings(broadcastId);
  }

  /** Starts a broadcast or ends it if testing or live. */
  private async transitionBroadcast(
    action: Action<'transitionBroadcast'>['action'],
    signal?: 'active',
  ): Promise<void> {
    if (action === 'start') return this.start('live', signal);
    if (this.state.lifecycle !== 'live' && this.state.lifecycle !== 'testing') {
      throw new YoutubeError(
        '방송 상태가 바뀌었으므로 방송을 종료할 수 없습니다.',
      );
    }
    await this.stop();
  }

  private hasActiveBroadcast(): boolean {
    return (
      Boolean(this.state.broadcastId) && this.state.lifecycle !== 'complete'
    );
  }

  private async clearStream(): Promise<void> {
    await this.options.persistence.writeStream('');
    delete this.state.streamId;
    delete this.state.signalActive;
    this.disarm();
    delete this.state.streamName;
  }

  private async savePreferences(value: YoutubePreferences): Promise<void> {
    if (!this.options.preferences) {
      throw new YoutubeError('방송 설정을 저장할 수 없습니다.');
    }
    await this.options.preferences.write(value);
    this.setPreferences(value);
  }

  /** Loads category labels and refreshes the saved label if it changed. */
  private async loadCategories(): Promise<YoutubeReply> {
    if (!this.state.signedIn) return {ok: false, state: this.get()};
    try {
      this.state.categories = await this.client.categories();
      await this.preferenceWrites.run(async () => {
        const categoryName = this.state.categories?.find(
          category => category.id === this.preferences.category,
        )?.title;
        if (
          this.options.preferences &&
          categoryName &&
          categoryName !== this.preferences.categoryName
        ) {
          await this.savePreferences({...this.preferences, categoryName});
        }
      });
      return {ok: true, state: this.get()};
    } catch (error) {
      this.options.log.warn(
        'Could not load YouTube categories',
        describeYoutubeFailure(error),
      );
      delete this.state.categories;
      return {
        ok: false,
        state: this.get(),
        reason: '카테고리 목록을 불러올 수 없습니다.',
      };
    } finally {
      this.emit();
    }
  }

  /** Saves edited defaults after checking any change to the category. */
  private saveDetails(
    details: Action<'saveDetails'>['details'],
  ): Promise<void> {
    return this.preferenceWrites.run(async () => {
      const value = {...this.preferences, ...details};
      if (value.category !== this.preferences.category) {
        const category = this.state.categories?.find(
          entry => entry.id === value.category,
        );
        if (!this.state.signedIn || !category) {
          throw new YoutubeError('목록에서 카테고리를 선택하십시오.');
        }
        value.categoryName = category.title;
      }
      await this.savePreferences(value);
    });
  }

  private saveBroadcastOptions(
    command: Action<'saveBroadcastOptions'>,
  ): Promise<void> {
    return this.preferenceWrites.run(async () => {
      const {broadcastId, details, thumbnail} = command;
      const current = this.state.signedIn
        ? (this.state.broadcastId ?? null)
        : null;
      if (broadcastId !== current) {
        throw new YoutubeError('방송이 바뀌었습니다.');
      }
      if (!this.options.preferences) {
        throw new YoutubeError('방송 설정을 저장할 수 없습니다.');
      }
      const next = {...this.preferences, ...details};
      if (
        next.latency === 'ultraLow' &&
        next.captions &&
        next.captions !== 'closedCaptionsDisabled'
      ) {
        throw new YoutubeError(
          '매우 짧은 지연 시간에서는 자막을 사용할 수 없습니다.',
        );
      }
      const category = this.state.categories?.find(
        entry => entry.id === details?.category,
      );
      if (
        details?.category !== undefined &&
        (!this.state.signedIn || !category)
      ) {
        throw new YoutubeError('목록에서 카테고리를 선택하십시오.');
      }
      if (broadcastId === null) {
        await this.savePreferences({
          ...next,
          categoryName: category?.title ?? next.categoryName,
          thumbnail:
            thumbnail === undefined ? next.thumbnail : (thumbnail ?? undefined),
        });
        return;
      }
      const {applied, failures} = await applyBroadcastOptions(
        this.client,
        broadcastId,
        command,
      );
      if (
        details?.comments !== undefined ||
        details?.unlistReplay !== undefined ||
        Object.keys(applied).length > 0
      ) {
        const result = await this.applyStudioSettings(broadcastId, details);
        const settings = [
          {
            key: 'comments',
            label: '댓글',
            value: details?.comments,
            status: result?.comments.status,
            failure: '댓글 설정을 확인할 수 없습니다.',
          },
          {
            key: 'unlistReplay',
            label: UNLIST_REPLAY_LABEL,
            value: details?.unlistReplay,
            status: result?.replay.status,
            failure: '다시보기 설정을 확인할 수 없습니다.',
          },
        ] as const;
        for (const {key, label, value, status, failure} of settings) {
          if (value === undefined) continue;
          if (status === (value ? 'on' : 'off')) {
            applied[key] = value;
          } else {
            failures.push(
              `${label}: ${status === 'signed-out' ? '스튜디오 로그인이 필요합니다.' : failure}`,
            );
          }
        }
      }
      if (Object.keys(applied).length > 0) {
        try {
          await this.savePreferences({
            ...this.preferences,
            ...applied,
            categoryName:
              applied.category === undefined
                ? this.preferences.categoryName
                : category?.title,
          });
        } catch (cause) {
          throw new YoutubeError(
            [
              '현재 방송에 일부 설정을 적용했으나 새 방송 기본값을 저장할 수 없습니다.',
              ...failures,
            ]
              .join(' ')
              .replaceAll('. ', ', '),
            {cause},
          );
        }
      }
      if (failures.length > 0) {
        const prefix =
          Object.keys(applied).length > 0 ? '일부 설정을 저장했으나 ' : '';
        throw new BroadcastOptionsPartialError(
          prefix + failures.join(' ').replaceAll('. ', ', '),
          applied.thumbnail !== undefined,
        );
      }
    });
  }

  private async deleteBroadcast(id: string): Promise<void> {
    if (!this.state.signedIn || this.state.broadcastId !== id) {
      throw new YoutubeError('방송이 바뀌었습니다.');
    }
    const fields = broadcastState(await this.client.broadcast(id));
    Object.assign(this.state, fields);
    const reason = broadcastDeleteReason(fields.lifecycle);
    if (reason) throw new YoutubeError(reason);
    await this.client.deleteBroadcast(id);
    this.disarm();
    this.deletedBroadcastId = id;
    try {
      await this.forgetBroadcast();
    } catch (cause) {
      this.schedule(0);
      throw new YoutubeError('YouTube에서 방송을 삭제했습니다.', {cause});
    }
  }

  private async forgetBroadcast(): Promise<void> {
    this.disarm();
    delete this.state.signalActive;
    this.cancelStudioSetup('skip');
    if (this.saved) await this.clearSavedBroadcast();
    for (const kind of this.transitionChecks.keys()) {
      this.settleTransition(kind, 'failed');
    }
    this.deletedBroadcastId = undefined;
    this.cancelTimer();
    delete this.state.broadcastId;
    delete this.state.scheduledStart;
    delete this.state.studioChat;
    delete this.state.studioComments;
    delete this.state.studioReplay;
    delete this.state.serviceId;
    delete this.state.serviceName;
    delete this.state.lifecycle;
    delete this.state.link;
    delete this.state.title;
    delete this.state.description;
    delete this.state.privacy;
    delete this.state.reason;
    this.state.health = 'noData';
  }

  private setPreferences({
    thumbnail,
    categoryName,
    ...details
  }: YoutubePreferences): void {
    this.preferences = {...details, thumbnail, categoryName};
    this.state.details = details;
    if (categoryName) this.state.categoryName = categoryName;
    else delete this.state.categoryName;
    if (thumbnail) this.state.thumbnailName = thumbnail.name;
    else delete this.state.thumbnailName;
  }

  private disarm(): void {
    if (this.startArmedAt === undefined) return;
    this.startArmedAt = undefined;
    this.schedule();
  }

  /**
   * Requests a test or live transition when the selected stream is active.
   * YouTube takes a broadcast with a preview (its default) live only from
   * 테스트, so going live from 준비 passes through 테스트 first.
   */
  private async start(
    target: 'testing' | 'live',
    signal?: 'active',
  ): Promise<void> {
    const id = this.broadcastId();
    this.disarm();
    if (
      this.state.lifecycle === target ||
      this.state.lifecycle === 'liveStarting'
    ) {
      return;
    }
    if (this.saved && !this.saved.bound) await this.bind();
    if (!signal) await this.readStreamStatus();
    if (!this.isCurrent(id)) return;
    if (!signal && !this.state.signalActive) {
      if (
        target === 'live' &&
        this.state.streamId &&
        this.state.signedIn &&
        this.state.lifecycle !== 'complete'
      ) {
        this.startArmedAt = Date.now();
        this.schedule();
        return;
      }
      throw new YoutubeError(
        'YouTube에 들어오는 방송 신호가 없으므로 방송을 시작할 수 없습니다.',
      );
    }
    if (target === 'live') await this.testFirst(id);
    if (!this.isCurrent(id)) return;
    const result = await this.client.transition(id, target);
    const lifecycle = result.status?.lifeCycleStatus;
    this.state.lifecycle =
      lifecycle === 'testStarting' || lifecycle === 'liveStarting'
        ? lifecycle
        : target;
    this.schedule();
  }

  /**
   * Takes a broadcast with a preview to 테스트 and waits until YouTube reports
   * it there. A broadcast without a preview, or one already testing, is left
   * as it is.
   */
  private async testFirst(id: string): Promise<void> {
    const broadcast = await this.client.broadcast(id);
    if (!hasMonitorStream(broadcast)) return;
    let lifecycle = broadcast?.status?.lifeCycleStatus;
    if (lifecycle === 'ready' || lifecycle === 'created') {
      const result = await this.client.transition(id, 'testing');
      lifecycle = result.status?.lifeCycleStatus;
    }
    for (let check = 0; lifecycle === 'testStarting'; check += 1) {
      if (check === TEST_CHECKS || !this.isCurrent(id)) break;
      this.state.lifecycle = 'testStarting';
      this.emit();
      await new Promise(resolve => setTimeout(resolve, TEST_CHECK_INTERVAL));
      lifecycle = (await this.client.broadcast(id))?.status?.lifeCycleStatus;
    }
    if (lifecycle !== 'testing') {
      throw new YoutubeError(
        '테스트 단계로 전환되지 않았으므로 방송을 시작할 수 없습니다.',
      );
    }
    this.state.lifecycle = 'testing';
    this.emit();
  }

  /** Ends the current broadcast and forgets its saved identity. */
  private async stop(): Promise<void> {
    await this.client.transition(this.broadcastId(), 'complete');
    this.state.lifecycle = 'complete';
    delete this.state.signalActive;
    this.cancelStudioSetup();
    this.observeTransitions(this.broadcastId(), 'complete');
    this.cancelTimer();
    await this.clearSavedBroadcast();
  }

  private watchTransition({
    action,
    broadcastId,
  }: Action<'transitionBroadcast'>): void {
    if (this.disposed) return;
    const kind = transitionWork(action);
    this.transitionChecks.set(kind, {
      broadcastId,
      timer: setTimeout(() => {
        this.settleTransition(kind, 'failed');
        if (!this.polling && this.nextPollInterval() === undefined) {
          this.cancelTimer();
        }
        this.emit();
      }, TRANSITION_CHECK_WINDOW),
    });
    this.schedule();
  }

  private clearTransitionCheck(kind: TransitionWork): void {
    const pending = this.transitionChecks.get(kind);
    if (pending === undefined) return;
    clearTimeout(pending.timer);
    this.transitionChecks.delete(kind);
  }

  private settleTransition(
    kind: TransitionWork,
    phase: 'done' | 'failed',
  ): void {
    this.clearTransitionCheck(kind);
    this.finishWork(kind, phase);
  }

  private observeTransitions(
    broadcastId: string,
    lifecycle: YoutubeState['lifecycle'],
  ): void {
    for (const [kind, check] of this.transitionChecks) {
      if (check.broadcastId !== broadcastId) continue;
      if (
        lifecycle === 'complete' ||
        (kind === 'broadcastStart' && lifecycle === 'live')
      ) {
        this.settleTransition(kind, 'done');
      }
    }
  }

  private broadcastId(): string {
    if (!this.state.broadcastId) {
      throw new YoutubeError('방송을 찾을 수 없습니다.');
    }
    return this.state.broadcastId;
  }
  private async bind(timeline = new StudioTimeline()): Promise<void> {
    if (!this.saved) {
      throw new YoutubeError('방송을 찾을 수 없습니다.');
    }
    const saved = this.saved;
    await timeline.time('bind', () => this.bindStream(saved));
    await timeline.time('writeBroadcast', () =>
      this.broadcastWrites.run(async () => {
        if (this.saved?.broadcastId !== saved.broadcastId) return;
        this.saved = {...this.saved, bound: true};
        await this.options.persistence.writeBroadcast(this.saved);
      }),
    );
  }

  private async bindStream({
    broadcastId,
    streamId,
  }: Pick<SavedYoutubeBroadcast, 'broadcastId' | 'streamId'>): Promise<void> {
    try {
      await this.client.bind(broadcastId, streamId);
    } catch (error) {
      this.options.log.warn(
        'Could not bind the YouTube broadcast to its stream',
        describeYoutubeFailure(error),
      );
      throw new BroadcastBindError(
        'YouTube에서 스트림 키와 방송의 연결을 확인할 수 없습니다.',
        {cause: error},
      );
    }
  }
  private emit(): void {
    if (!this.disposed) this.options.changed(this.get());
  }
  private cancelTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
  }

  /** Tracks the tab and requests one fresh status and health reading on opening. */
  setBroadcastTabVisible(visible: boolean): void {
    if (this.disposed || visible === (this.tabVisibleSince !== undefined)) {
      return;
    }
    this.tabVisibleSince = visible ? Date.now() : undefined;
    this.tabRefreshPending = visible && this.canPoll();
    if (
      this.nextPollInterval() === undefined &&
      this.state.quotaResetAt === undefined
    ) {
      this.cancelTimer();
    } else if (
      !this.polling &&
      (this.timer === undefined || this.pollFailures === 0)
    ) {
      this.schedule();
    }
  }

  /** Pauses automatic status requests after a quota response from the Data API. */
  pauseForQuota(): void {
    if (this.disposed) return;
    const resetAt = youtubeQuotaReset(Date.now());
    if (this.state.quotaResetAt === resetAt) return;
    this.state.quotaResetAt = resetAt;
    this.pollFailures = 0;
    if (this.state.reason === POLL_FAILURE) delete this.state.reason;
    if (this.lastQuotaResetLogged !== resetAt) {
      this.lastQuotaResetLogged = resetAt;
      this.options.log.warn(
        'YouTube polling paused due to quota',
        new Date(resetAt).toISOString(),
      );
    }
    this.schedule();
    this.emit();
  }

  private canPoll(): boolean {
    const id = this.state.broadcastId;
    return (
      this.state.signedIn &&
      id !== undefined &&
      (this.state.lifecycle !== 'complete' ||
        this.deletedBroadcastId === id ||
        this.transitionChecks.get('broadcastStop')?.broadcastId === id)
    );
  }

  private pollingPlan() {
    const {lifecycle, health} = this.state;
    const now = Date.now();
    return youtubePolling({
      lifecycle,
      health,
      tabVisibleSince: this.tabVisibleSince,
      transitionPending: this.transitionChecks.size > 0,
      signalWaitMs:
        this.startArmedAt === undefined ? undefined : now - this.startArmedAt,
      waitingForReady:
        now < this.createdCheckUntil &&
        (this.saved?.bound === false || lifecycle === 'created'),
    });
  }

  private nextPollInterval(): number | undefined {
    if (!this.canPoll()) return undefined;
    if (
      this.refreshPending ||
      this.tabRefreshPending ||
      this.deletedBroadcastId !== undefined
    ) {
      return 0;
    }
    return this.pollingPlan().interval;
  }

  private schedule(delay?: number): void {
    this.cancelTimer();
    if (this.disposed) return;
    const resetAt = this.state.quotaResetAt;
    if (resetAt !== undefined) {
      this.timer = setTimeout(
        () => this.resumeAtReset(resetAt),
        resetAt - Date.now(),
      );
      return;
    }
    const interval = this.nextPollInterval();
    if (interval === undefined) return;
    const wait =
      this.pollFailures > 0
        ? Math.max(0, this.pollRetryAt - Date.now())
        : interval === 0
          ? 0
          : (delay ?? interval);
    this.timer = setTimeout(() => this.runPoll(), wait);
  }

  private resumeAtReset(resetAt: number): void {
    if (Date.now() < resetAt) {
      this.schedule();
      return;
    }
    delete this.state.quotaResetAt;
    this.emit();
    this.runPoll();
  }

  private runPoll(): void {
    this.timer = undefined;
    if (this.polling || this.nextPollInterval() === undefined) return;
    this.pollDue = this.busy;
    if (this.busy) return;
    const refresh = this.refreshPending;
    this.refreshPending = false;
    this.tabRefreshPending = false;
    this.polling = this.poll(refresh)
      .then(async broadcastId => {
        this.polling = undefined;
        if (
          broadcastId &&
          this.startArmedAt !== undefined &&
          !this.busy &&
          this.isCurrent(broadcastId)
        ) {
          // NOTE(0913vision): Release the poll before the command waits for
          // it, and consume the wait before any transition can fail.
          this.disarm();
          await this.runCommand(
            {kind: 'transitionBroadcast', action: 'start', broadcastId},
            'active',
          );
          return;
        }
        this.emit();
        this.schedule();
      })
      .catch((error: unknown) => {
        this.polling = undefined;
        this.options.log.warn(
          'Could not finish YouTube polling',
          describeYoutubeFailure(error),
        );
        this.schedule();
      });
  }

  private async poll(refresh: boolean): Promise<string | undefined> {
    const id = this.state.broadcastId;
    if (!id) return undefined;
    const checkingStop =
      this.transitionChecks.get('broadcastStop')?.broadcastId === id;
    try {
      if (this.deletedBroadcastId === id) {
        await this.forgetBroadcast();
        this.pollFailures = 0;
        return undefined;
      }
      const polledAt = Date.now();
      const broadcast = await this.client
        .broadcast(id)
        .catch((error: unknown) => {
          this.missedSavedBroadcast = false;
          throw error;
        });
      if (!this.isCurrent(id)) return undefined;
      if (await this.forgetMissingBroadcast(id, broadcast, polledAt)) {
        this.pollFailures = 0;
        return undefined;
      }
      if (broadcast) delete this.state.scheduledStart;
      const fields = broadcastState(broadcast);
      const {lifecycle} = fields;
      // NOTE(0913vision): Stop already closed the broadcast controls. An
      // older response during confirmation must not reopen them.
      if (checkingStop) {
        delete fields.lifecycle;
      } else if (broadcast && lifecycle === undefined) {
        delete this.state.lifecycle;
      }
      Object.assign(this.state, fields);
      if (
        lifecycle === 'live' ||
        lifecycle === 'liveStarting' ||
        lifecycle === 'complete'
      ) {
        this.disarm();
      }
      const readHealth =
        !checkingStop && (refresh || this.pollingPlan().readHealth);
      this.observeTransitions(id, lifecycle);
      if (lifecycle === 'complete') {
        delete this.state.signalActive;
        this.cancelStudioSetup();
        if (this.saved !== null) await this.clearSavedBroadcast();
      } else if (readHealth) {
        await this.readStreamStatus();
        if (!this.isCurrent(id)) return undefined;
      }
      this.pollFailures = 0;
      if (this.state.reason === POLL_FAILURE) delete this.state.reason;
      if (
        broadcast &&
        readHealth &&
        this.state.signalActive &&
        this.startArmedAt !== undefined
      ) {
        return id;
      }
    } catch (error) {
      if (error instanceof YoutubeQuotaError) {
        this.pauseForQuota();
        return undefined;
      }
      this.pollFailures += 1;
      this.pollRetryAt = Date.now() + youtubePollBackoff(this.pollFailures);
      this.options.log.warn(
        'Could not poll the YouTube broadcast',
        describeYoutubeFailure(error),
      );
      this.state.reason ??= POLL_FAILURE;
    }
    return undefined;
  }

  private async forgetMissingBroadcast(
    broadcastId: string,
    broadcast: YoutubeItem | undefined,
    polledAt: number,
  ): Promise<boolean> {
    const saved = this.saved;
    if (
      broadcast ||
      !saved ||
      (saved.createdAt !== undefined &&
        polledAt < Date.parse(saved.createdAt) + CREATED_CHECK_WINDOW)
    ) {
      this.missedSavedBroadcast = false;
      return false;
    }
    if (!this.missedSavedBroadcast) {
      this.missedSavedBroadcast = true;
      return false;
    }
    const {serviceName} = this.state;
    await this.forgetBroadcast();
    this.options.log.info('Saved broadcast no longer on YouTube', {
      broadcastId,
      serviceId: saved.serviceId,
      serviceName,
    });
    return true;
  }

  private async readStreamStatus(): Promise<void> {
    const stream = this.state.streamId
      ? await this.client.stream(this.state.streamId)
      : undefined;
    if (this.disposed) return;
    const status = stream?.status?.streamStatus;
    if (status === undefined) delete this.state.signalActive;
    else this.state.signalActive = status === 'active';
    const health = stream?.status?.healthStatus?.status;
    this.state.health = isYoutubeHealth(health) ? health : 'noData';
  }

  private async clearSavedBroadcast(): Promise<void> {
    await this.broadcastWrites.run(async () => {
      await this.options.persistence.writeBroadcast(null);
      this.saved = null;
    });
    this.missedSavedBroadcast = false;
  }

  private isCurrent(id: string): boolean {
    return !this.disposed && this.state.broadcastId === id;
  }
}
