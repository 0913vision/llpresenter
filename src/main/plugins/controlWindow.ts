import type {PluginState, PluginUiDelivery} from '@core/schema/plugins/state';
import type {PluginUiMessage} from '@core/schema/plugins/uiMessage';
import type {PluginInstance} from './instance';

/** Tracks the one open window and its current loaded page. */
export class PluginControlWindow {
  private opened: NonNullable<PluginState['panel']> | null = null;
  private nextSession = 0;
  private loaded = false;

  constructor(
    private readonly instance: (key: number) => PluginInstance | undefined,
    private readonly changed: () => void,
  ) {}

  state(): PluginState['panel'] {
    return this.opened;
  }

  open(key: number): boolean {
    if (this.instance(key)?.status.status !== 'on') return false;
    if (this.opened?.key === key) return true;
    this.clear();
    this.opened = {key, session: ++this.nextSession};
    this.changed();
    return true;
  }

  close(key: number): void {
    if (this.opened?.key !== key) return;
    this.clear();
    this.changed();
  }

  remove(key: number): void {
    if (this.opened?.key === key) this.clear();
  }

  starting(key: number): void {
    if (this.opened?.key !== key) return;
    this.loaded = false;
    this.opened = {key, session: ++this.nextSession};
  }

  frameReady(session: number): boolean {
    const page = this.opened;
    if (page?.session !== session) return false;
    const instance = this.instance(page.key);
    if (instance?.status.status !== 'on') return false;
    if (!this.loaded) {
      this.loaded = true;
      instance.panel('open');
    }
    return true;
  }

  input({session, message}: PluginUiDelivery): boolean {
    const page = this.opened;
    if (page?.session !== session || !this.frameReady(session)) return false;
    const instance = this.instance(page.key);
    if (instance?.status.status !== 'on') return false;
    instance.ui(message);
    return true;
  }

  output(key: number, message: PluginUiMessage): PluginUiDelivery | null {
    const page = this.opened;
    return this.loaded &&
      page?.key === key &&
      this.instance(key)?.status.status === 'on'
      ? {session: page.session, message}
      : null;
  }

  private clear(): void {
    const page = this.opened;
    this.opened = null;
    const wasLoaded = this.loaded;
    this.loaded = false;
    if (page && wasLoaded) this.instance(page.key)?.panel('close');
  }
}
