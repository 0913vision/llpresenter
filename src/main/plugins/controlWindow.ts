import type {
  PluginEntry,
  PluginPanelState,
  PluginUiDelivery,
} from '@core/schema/plugins/state';
import type {PluginUiMessage} from '@core/schema/plugins/uiMessage';
import type {PluginInstance} from './instance';

/** The manifest fields needed by the plugin's control window. */
export interface PluginWindowPage {
  readonly id: string;
  readonly name: string;
  readonly ui: NonNullable<PluginEntry['ui']>;
}

/** Actions on one plugin's native window. */
export interface PluginWindow {
  focus(): void;
  close(): void;
}

export type OpenPluginWindow = (options: {
  readonly key: number;
  readonly page: PluginWindowPage;
  readonly closed: () => void;
}) => PluginWindow | undefined;

interface OpenPage {
  readonly window: PluginWindow;
  state: PluginPanelState;
  loaded: boolean;
}

/** Tracks the open windows and the page session of each one. */
export class PluginControlWindows {
  private readonly opened = new Map<number, OpenPage>();
  private nextSession = 0;

  constructor(
    private readonly instance: (key: number) => PluginInstance | undefined,
    private readonly create: OpenPluginWindow,
    private readonly changed: () => void,
  ) {}

  list(): PluginPanelState[] {
    return Array.from(this.opened.values(), page => page.state);
  }

  state(key: number): PluginPanelState | null {
    return this.opened.get(key)?.state ?? null;
  }

  open(key: number, page: PluginWindowPage): boolean {
    const existing = this.opened.get(key);
    if (existing) {
      existing.window.focus();
      this.opened.delete(key);
      this.opened.set(key, existing);
      this.changed();
      return true;
    }
    if (this.instance(key)?.status.status !== 'on') return false;
    const window = this.create({
      key,
      page,
      closed: () => {
        if (this.opened.get(key)?.window === window) this.forget(key);
      },
    });
    if (window === undefined) return false;
    this.opened.set(key, {
      window,
      state: {key, session: ++this.nextSession},
      loaded: false,
    });
    this.changed();
    return true;
  }

  close(key: number): void {
    this.forget(key)?.window.close();
  }

  starting(key: number): void {
    const page = this.opened.get(key);
    if (page === undefined) return;
    page.loaded = false;
    page.state = {key, session: ++this.nextSession};
  }

  frameReady(session: number): boolean {
    return this.readyInstance(session) !== undefined;
  }

  input({session, message}: PluginUiDelivery): boolean {
    const instance = this.readyInstance(session);
    if (instance === undefined) return false;
    instance.ui(message);
    return true;
  }

  output(key: number, message: PluginUiMessage): PluginUiDelivery | null {
    const page = this.opened.get(key);
    return page?.loaded && this.instance(key)?.status.status === 'on'
      ? {session: page.state.session, message}
      : null;
  }

  private readyInstance(session: number): PluginInstance | undefined {
    const page = this.opened
      .values()
      .find(open => open.state.session === session);
    if (page === undefined) return undefined;
    const instance = this.instance(page.state.key);
    if (instance?.status.status !== 'on') return undefined;
    if (!page.loaded) {
      page.loaded = true;
      instance.panel('open');
    }
    return instance;
  }

  private forget(key: number): OpenPage | undefined {
    const page = this.opened.get(key);
    if (page === undefined) return undefined;
    this.opened.delete(key);
    if (page.loaded) this.instance(key)?.panel('close');
    this.changed();
    return page;
  }
}
