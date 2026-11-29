import type {
  YoutubeCommand,
  YoutubeReply,
  YoutubeState,
  YoutubePreferences,
  SavedYoutubeBroadcast,
} from '@core/schema/youtube/youtubeIpc';
import type {OAuth} from './oauth';
import type {YoutubeClient} from './client';
import type {YoutubePersistence} from './persistence';
import {DEFAULT_BROADCAST_DETAILS} from '@core/schema/youtube/youtube';
import type {youtubePreferencesFile} from './preferences';
import {InTurn} from '@core/common/inTurn';

const POLL_FAILURE = '방송 상태를 불러오지 못했습니다.';
const POLL_INTERVAL = 5000;

/** Coordinates the account, durable broadcast identity and polling. */
export class YoutubeController {
  private readonly state: YoutubeState = {
    signedIn: false,
    streams: [],
    health: 'noData',
  };
  private timer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;
  private busy = false;
  private categoryRequest: Promise<YoutubeReply> | undefined;
  private readonly preferenceWrites = new InTurn();
  private polling: Promise<void> | undefined;
  private saved: SavedYoutubeBroadcast | null = null;
  private preferences: YoutubePreferences = DEFAULT_BROADCAST_DETAILS;

  constructor(
    private readonly oauth: OAuth,
    private readonly client: YoutubeClient,
    private readonly options: {
      changed: (state: YoutubeState) => void;
      persistence: YoutubePersistence;
      preferences?: ReturnType<typeof youtubePreferencesFile>;
    },
  ) {}

  /** Restores the selected stream and any broadcast left by the last session. */
  async initialize(): Promise<void> {
    try {
      const preferences = await this.options.preferences?.read();
      if (preferences) this.setPreferences(preferences);
    } catch {
      this.state.reason = '방송 설정을 불러오지 못했습니다.';
    }
    try {
      this.saved = await this.options.persistence.readBroadcast();
      if (this.saved) {
        this.state.broadcastId = this.saved.broadcastId;
        this.state.serviceId = this.saved.serviceId;
        this.state.streamId = this.saved.streamId;
        this.state.link = `https://www.youtube.com/watch?v=${encodeURIComponent(this.saved.broadcastId)}`;
      }
      try {
        const streamId = await this.options.persistence.readStream();
        if (streamId && !this.saved) this.state.streamId = streamId;
      } catch {
        this.state.reason = '스트림 선택을 불러오지 못했습니다.';
      }
      this.state.signedIn = await this.oauth.signedIn();
      if (this.state.signedIn) {
        this.state.clientId = await this.oauth.clientId();
        if (this.saved) this.schedule(0);
        this.state.channel = (await this.client.channel())?.snippet?.title;
      }
    } catch {
      this.state.reason = 'YouTube 계정 정보를 불러오지 못했습니다.';
    }
    this.emit();
  }

  /** Returns a snapshot for IPC. */
  get(): YoutubeState {
    return {...this.state, streams: [...this.state.streams]};
  }

  /** Runs one operator action and returns its result. */
  async command(command: YoutubeCommand): Promise<YoutubeReply> {
    if (command.kind === 'listCategories') {
      this.categoryRequest ??= this.loadCategories().finally(() => {
        this.categoryRequest = undefined;
      });
      return this.categoryRequest;
    }
    if (this.busy) {
      return {
        ok: false,
        state: this.get(),
        reason: '다른 YouTube 요청이 진행 중입니다.',
      };
    }
    this.busy = true;
    try {
      await this.polling;
      delete this.state.reason;
      if (
        (command.kind === 'updateBroadcast' ||
          command.kind === 'updatePrivacy' ||
          command.kind === 'transitionBroadcast') &&
        (this.state.broadcastId !== command.broadcastId ||
          this.state.lifecycle === 'complete' ||
          !this.state.signedIn)
      ) {
        throw new Error('방송 상태가 변경되었습니다.');
      }
      switch (command.kind) {
        case 'signIn':
          await this.oauth.signIn(command.clientId, command.clientSecret);
          this.state.signedIn = true;
          this.state.clientId = command.clientId;
          if (this.saved) this.schedule(0);
          this.state.channel = (await this.client.channel())?.snippet?.title;
          break;
        case 'signOut':
          await this.categoryRequest;
          await this.oauth.signOut();
          this.cancelTimer();
          this.state.signedIn = false;
          this.state.streams = [];
          this.state.health = 'noData';
          delete this.state.channel;
          delete this.state.clientId;
          delete this.state.categories;
          break;
        case 'saveDetails':
          await this.preferenceWrites.run(() =>
            this.saveDetails(command.details),
          );
          break;
        case 'saveThumbnail':
          await this.preferenceWrites.run(() =>
            this.savePreferences({
              ...this.preferences,
              thumbnail: command.thumbnail ?? undefined,
            }),
          );
          break;
        case 'listStreams':
          this.state.streams = (await this.client.streams()).map(item => ({
            id: item.id,
            title: item.snippet?.title?.slice(0, 256) ?? '',
          }));
          if (
            this.state.streamId &&
            !this.saved &&
            !this.state.streams.some(
              stream => stream.id === this.state.streamId,
            )
          ) {
            await this.options.persistence.writeStream('');
            delete this.state.streamId;
          }
          break;
        case 'pickStream':
          if (this.state.broadcastId && this.state.lifecycle !== 'complete') {
            throw new Error('방송 중에는 스트림을 변경할 수 없습니다.');
          }
          if (
            !this.state.streams.some(stream => stream.id === command.streamId)
          ) {
            throw new Error('목록에서 스트림을 고르십시오.');
          }
          await this.options.persistence.writeStream(command.streamId);
          this.state.streamId = command.streamId;
          this.state.health = 'noData';
          break;
        case 'create': {
          const streamId = this.state.streamId;
          if (!streamId) {
            throw new Error('스트림을 먼저 고르십시오.');
          }
          if (this.state.broadcastId && this.state.lifecycle !== 'complete') {
            throw new Error('진행 중인 방송이 있습니다.');
          }
          if (!(await this.client.stream(streamId))) {
            await this.options.persistence.writeStream('');
            delete this.state.streamId;
            throw new Error(
              '스트림을 찾을 수 없습니다. 스트림을 다시 선택하십시오.',
            );
          }
          const broadcast = await this.client.create(
            command.settings,
            command.directStart,
          );
          this.state.broadcastId = broadcast.id;
          this.state.serviceId = command.serviceId;
          this.state.title = command.settings.title;
          this.state.description = command.settings.description;
          this.state.privacy = command.settings.privacy;
          this.state.link = `https://www.youtube.com/watch?v=${encodeURIComponent(broadcast.id)}`;
          this.state.lifecycle = 'created';
          this.saved = {
            broadcastId: broadcast.id,
            serviceId: command.serviceId,
            streamId,
            bound: false,
          };
          this.emit();
          this.schedule();
          await this.options.persistence.writeBroadcast(this.saved);
          await this.bind();
          await this.client.setCategory(broadcast.id, command.settings);
          if (this.preferences.thumbnail) {
            await this.client.setThumbnail(
              broadcast.id,
              this.preferences.thumbnail,
            );
          }
          break;
        }
        case 'updateBroadcast':
        case 'update':
          await this.client.update(this.broadcastId(), command);
          this.state.title = command.title;
          this.state.description = command.description;
          this.state.privacy = command.privacy;
          break;
        case 'updatePrivacy':
          await this.client.updatePrivacy(command.broadcastId, command.privacy);
          this.state.privacy = command.privacy;
          break;
        case 'test':
        case 'start':
          await this.start(command.kind === 'test' ? 'testing' : 'live');
          break;
        case 'transitionBroadcast':
          if (
            command.action === 'stop' &&
            this.state.lifecycle !== 'live' &&
            this.state.lifecycle !== 'testing'
          ) {
            throw new Error('방송 상태가 변경되었습니다.');
          }
          if (command.action === 'start') await this.start('live');
          else await this.stop();
          break;
        case 'stop':
          await this.stop();
          break;
      }
      this.emit();
      return {ok: true, state: this.get()};
    } catch (error) {
      const reason =
        error instanceof Error
          ? error.message.slice(0, 240)
          : 'YouTube 요청에 실패했습니다.';
      this.state.reason = reason;
      this.emit();
      return {ok: false, state: this.get(), reason};
    } finally {
      this.busy = false;
    }
  }

  /** Releases the polling timer. */
  dispose(): void {
    this.disposed = true;
    this.cancelTimer();
  }

  private async savePreferences(value: YoutubePreferences): Promise<void> {
    if (!this.options.preferences) {
      throw new Error('방송 설정을 저장하지 못했습니다.');
    }
    await this.options.preferences.write(value);
    this.setPreferences(value);
  }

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
    } catch {
      delete this.state.categories;
      return {
        ok: false,
        state: this.get(),
        reason: '카테고리 목록을 불러오지 못했습니다.',
      };
    } finally {
      this.emit();
    }
  }

  private async saveDetails(
    details: Extract<YoutubeCommand, {kind: 'saveDetails'}>['details'],
  ): Promise<void> {
    const value = {...this.preferences, ...details};
    if (value.category !== this.preferences.category) {
      const category = this.state.categories?.find(
        entry => entry.id === value.category,
      );
      if (!this.state.signedIn || !category) {
        throw new Error('목록에서 카테고리를 선택하십시오.');
      }
      value.categoryName = category.title;
    }
    await this.savePreferences(value);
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

  private async start(target: 'testing' | 'live'): Promise<void> {
    const id = this.broadcastId();
    if (this.state.lifecycle === target) return;
    if (this.saved && !this.saved.bound) await this.bind();
    const stream =
      this.state.streamId && (await this.client.stream(this.state.streamId));
    if (!stream || stream.status?.streamStatus !== 'active') {
      throw new Error('OBS에서 방송 신호를 보내고 있지 않습니다.');
    }
    const result = await this.client.transition(id, target);
    const lifecycle = result.status?.lifeCycleStatus;
    this.state.lifecycle =
      lifecycle === 'testStarting' || lifecycle === 'liveStarting'
        ? lifecycle
        : target;
    this.schedule();
  }

  private async stop(): Promise<void> {
    await this.client.transition(this.broadcastId(), 'complete');
    this.state.lifecycle = 'complete';
    this.cancelTimer();
    await this.options.persistence.writeBroadcast(null);
    this.saved = null;
  }

  private broadcastId(): string {
    if (!this.state.broadcastId) throw new Error('생성된 방송이 없습니다.');
    return this.state.broadcastId;
  }
  private async bind(): Promise<void> {
    if (!this.saved) throw new Error('생성된 방송이 없습니다.');
    try {
      await this.client.bind(this.saved.broadcastId, this.saved.streamId);
    } catch {
      throw new Error('방송은 만들었지만 스트림에 연결하지 못했습니다.');
    }
    this.saved = {...this.saved, bound: true};
    await this.options.persistence.writeBroadcast(this.saved);
  }
  private emit(): void {
    if (!this.disposed) this.options.changed(this.get());
  }
  private cancelTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
  }
  private schedule(delay = POLL_INTERVAL): void {
    this.cancelTimer();
    if (
      !this.disposed &&
      this.state.signedIn &&
      this.state.broadcastId &&
      this.state.lifecycle !== 'complete'
    ) {
      this.timer = setTimeout(() => {
        if (this.busy) {
          this.schedule();
          return;
        }
        this.polling = this.poll().finally(() => {
          this.polling = undefined;
        });
      }, delay);
    }
  }
  private async poll(): Promise<void> {
    const id = this.state.broadcastId;
    if (!id) return;
    try {
      const broadcast = await this.client.broadcast(id);
      if (!this.isCurrent(id)) return;
      if (broadcast?.snippet?.title !== undefined) {
        this.state.title = broadcast.snippet.title.slice(0, 100);
      }
      if (broadcast?.snippet?.description !== undefined) {
        this.state.description = broadcast.snippet.description.slice(0, 5000);
      }
      const privacy = broadcast?.status?.privacyStatus;
      if (
        privacy === 'public' ||
        privacy === 'unlisted' ||
        privacy === 'private'
      ) {
        this.state.privacy = privacy;
      }
      const life = broadcast?.status?.lifeCycleStatus;
      if (
        life === 'created' ||
        life === 'ready' ||
        life === 'testStarting' ||
        life === 'testing' ||
        life === 'liveStarting' ||
        life === 'live' ||
        life === 'complete'
      ) {
        this.state.lifecycle = life;
        if (life === 'complete') {
          await this.options.persistence.writeBroadcast(null);
          this.saved = null;
        }
      }
      const stream =
        this.state.streamId && (await this.client.stream(this.state.streamId));
      if (!this.isCurrent(id)) return;
      const health = stream && stream.status?.healthStatus?.status;
      this.state.health =
        health === 'good' || health === 'ok' || health === 'bad'
          ? health
          : 'noData';
      if (this.state.reason === POLL_FAILURE) delete this.state.reason;
    } catch {
      this.state.reason ??= POLL_FAILURE;
    } finally {
      this.emit();
      this.schedule();
    }
  }
  private isCurrent(id: string): boolean {
    return !this.disposed && this.state.broadcastId === id;
  }
}
