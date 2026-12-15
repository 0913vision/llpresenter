type WindowEvent = 'show' | 'hide' | 'minimize' | 'restore' | 'closed';
type ContentsEvent = 'did-start-loading' | 'render-process-gone';

interface EventSource<EventName> {
  on(event: EventName, listener: () => void): unknown;
  removeListener(event: EventName, listener: () => void): unknown;
}

interface BroadcastWindow extends EventSource<WindowEvent> {
  isVisible(): boolean;
  isMinimized(): boolean;
}

const visibilityEvents = ['show', 'hide', 'minimize', 'restore'] as const;
const resetEvents = ['did-start-loading', 'render-process-gone'] as const;

/** Reports native window visibility while the renderer selects the YouTube tab. */
export function watchBroadcastVisibility(
  window: BroadcastWindow,
  contents: EventSource<ContentsEvent>,
  report: (visible: boolean) => void,
): () => void {
  let watching = true;
  function update(): void {
    report(window.isVisible() && !window.isMinimized());
  }
  function stop(): void {
    if (!watching) return;
    watching = false;
    for (const event of visibilityEvents) window.removeListener(event, update);
    for (const event of resetEvents) contents.removeListener(event, stop);
    window.removeListener('closed', stop);
    report(false);
  }

  for (const event of visibilityEvents) window.on(event, update);
  for (const event of resetEvents) contents.on(event, stop);
  window.on('closed', stop);
  update();
  return stop;
}
