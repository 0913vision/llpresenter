import type {
  YoutubeCommand,
  YoutubeReply,
  YoutubeState,
  SavedYoutubeBroadcast,
} from '@core/schema/services/youtubeIpc';
import type {OAuth} from './oauth';
import type {YoutubeClient} from './client';
import type {YoutubePersistence} from './persistence';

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
  private saved: SavedYoutubeBroadcast | null = null;

  constructor(
    private readonly oauth: OAuth,
    private readonly client: YoutubeClient,
    private readonly options: {
      changed: (state: YoutubeState) => void;
      persistence: YoutubePersistence;
    },
  ) {}

  /** Restores the selected stream and any broadcast left by the last session. */
  async initialize(): Promise<void> {
    try {
      this.saved = await this.options.persistence.readBroadcast();
      if (this.saved) {
        this.state.broadcastId = this.saved.broadcastId;
        this.state.serviceId = this.saved.serviceId;
        this.state.streamId = this.saved.streamId;
        this.state.lifecycle = 'created';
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
        if (this.saved) this.schedule();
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
    if (this.busy) {
      return {
        ok: false,
        state: this.get(),
        reason: '다른 YouTube 요청이 진행 중입니다.',
      };
    }
    this.busy = true;
    try {
      delete this.state.reason;
      switch (command.kind) {
        case 'signIn':
          await this.oauth.signIn(command.clientId, command.clientSecret);
          this.state.signedIn = true;
          if (this.saved) this.schedule();
          this.state.channel = (await this.client.channel())?.snippet?.title;
          break;
        case 'signOut':
          await this.oauth.signOut();
          this.cancelTimer();
          this.state.signedIn = false;
          this.state.streams = [];
          this.state.health = 'noData';
          delete this.state.channel;
          break;
        case 'listStreams':
          this.state.streams = (await this.client.streams()).map(item => ({
            id: item.id,
            title: item.snippet?.title ?? '',
          }));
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
          break;
        case 'create': {
          if (!this.state.streamId) {
            throw new Error('스트림을 먼저 고르십시오.');
          }
          if (this.state.broadcastId && this.state.lifecycle !== 'complete') {
            throw new Error('진행 중인 방송이 있습니다.');
          }
          const broadcast = await this.client.create(command.settings);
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
            streamId: this.state.streamId,
            bound: false,
          };
          this.emit();
          this.schedule();
          await this.options.persistence.writeBroadcast(this.saved);
          await this.bind();
          await this.client.setCategory(broadcast.id, command.settings);
          break;
        }
        case 'update':
          await this.client.update(this.broadcastId(), command);
          this.state.title = command.title;
          this.state.description = command.description;
          this.state.privacy = command.privacy;
          break;
        case 'test':
        case 'start': {
          const id = this.broadcastId();
          if (this.saved && !this.saved.bound) await this.bind();
          const stream =
            this.state.streamId &&
            (await this.client.stream(this.state.streamId));
          if (!stream || stream.status?.streamStatus !== 'active') {
            throw new Error('OBS에서 방송 신호를 보내고 있지 않습니다.');
          }
          const target = command.kind === 'test' ? 'testing' : 'live';
          await this.client.transition(id, target);
          this.state.lifecycle = target;
          this.schedule();
          break;
        }
        case 'stop':
          await this.client.transition(this.broadcastId(), 'complete');
          this.state.lifecycle = 'complete';
          this.cancelTimer();
          await this.options.persistence.writeBroadcast(null);
          this.saved = null;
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
  private schedule(): void {
    this.cancelTimer();
    if (
      !this.disposed &&
      this.state.broadcastId &&
      this.state.lifecycle !== 'complete'
    ) {
      this.timer = setTimeout(
        () => {
          this.poll().catch(() => {
            this.schedule();
          });
        },
        this.state.lifecycle === 'live' ? 5000 : 30000,
      );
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
        life === 'testing' ||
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
      delete this.state.reason;
    } catch {
      this.state.reason = '방송 상태를 불러오지 못했습니다.';
    } finally {
      this.emit();
      this.schedule();
    }
  }
  private isCurrent(id: string): boolean {
    return !this.disposed && this.state.broadcastId === id;
  }
}
