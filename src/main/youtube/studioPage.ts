import {
  parseStudioPage,
  type StudioPageResult,
} from '@core/schema/youtube/studioProtocol';
import type {StudioCdp} from './studioCdp';

export const STUDIO_HOME = 'https://studio.youtube.com/?hl=ko';
const STUDIO_ORIGIN = new URL(STUDIO_HOME).origin;

export function studioBroadcastUrl(id: string): string {
  if (!/^[A-Za-z0-9_-]{1,256}$/u.test(id)) {
    throw new Error('Invalid Studio video ID');
  }
  return `${STUDIO_ORIGIN}/video/${id}/livestreaming?hl=ko`;
}

export type StudioAction =
  | 'account'
  | 'ready'
  | 'open'
  | 'customize'
  | 'read'
  | 'disable'
  | 'save'
  | 'saved';

interface PageRequest {
  readonly studioOrigin: string;
  readonly action: StudioAction;
  readonly path?: string | undefined;
  readonly previousDocument?: number | undefined;
}

// NOTE(0913vision): DevTools runs this function in the page with no module scope.
function inspectStudio(request: PageRequest): StudioPageResult {
  function result(state: StudioPageResult['state']): StudioPageResult {
    return {state, document: performance.timeOrigin};
  }

  if (location.origin === 'https://accounts.google.com') {
    return result('signed-out');
  }
  if (
    location.origin !== request.studioOrigin ||
    performance.timeOrigin === request.previousDocument
  ) {
    return result('waiting');
  }
  if (request.action === 'account') {
    return result(
      /^\/channel\/[A-Za-z0-9_-]+(?:\/|$)/u.test(location.pathname) &&
        document.querySelector('ytcp-app')
        ? 'done'
        : 'waiting',
    );
  }
  if (location.pathname !== request.path) return result('waiting');
  if (request.action === 'ready') {
    return result(document.readyState !== 'loading' ? 'done' : 'waiting');
  }

  function visible(element: Element): element is HTMLElement {
    return (
      element instanceof HTMLElement &&
      element.getClientRects().length > 0 &&
      getComputedStyle(element).visibility === 'visible'
    );
  }

  function scan(root: Document | Element | ShadowRoot): Element[] {
    const elements = [...root.querySelectorAll('*')];
    return elements.flatMap(element =>
      element.shadowRoot ? [element, ...scan(element.shadowRoot)] : [element],
    );
  }

  function parent(element: Element): Element | null {
    const root = element.getRootNode();
    return (
      element.parentElement ?? (root instanceof ShadowRoot ? root.host : null)
    );
  }

  function inside(element: Element, ancestor: Element): boolean {
    for (let node: Element | null = element; node; node = parent(node)) {
      if (node === ancestor) return true;
    }
    return false;
  }

  const elements = scan(document);
  function ariaLabelledBy(element: HTMLElement): string {
    const root = element.getRootNode();
    if (!(root instanceof Document || root instanceof ShadowRoot)) return '';
    return (element.getAttribute('aria-labelledby') ?? '')
      .split(/\s+/u)
      .map(id => root.getElementById(id)?.textContent.trim() ?? '')
      .filter(Boolean)
      .join(' ');
  }
  function find(
    selector: string,
    label?: string,
    scope?: Element,
  ): HTMLElement | undefined {
    const matches = elements.filter((element): element is HTMLElement => {
      if (
        !element.matches(selector) ||
        !visible(element) ||
        (scope && !inside(element, scope))
      ) {
        return false;
      }
      return (
        label === undefined ||
        [
          element.getAttribute('aria-label'),
          ariaLabelledBy(element),
          element.innerText,
          element.textContent,
        ].some(text => text?.trim() === label)
      );
    });
    const outer = matches.filter(
      element =>
        !matches.some(other => other !== element && inside(element, other)),
    );
    return outer.length === 1 ? outer[0] : undefined;
  }

  function click(element: HTMLElement | undefined): StudioPageResult {
    if (!element) return result('waiting');
    const target = find('button, input', undefined, element) ?? element;
    if (
      element.closest('[disabled], [aria-disabled="true"]') ||
      target.closest('[disabled], [aria-disabled="true"]')
    ) {
      return result('waiting');
    }
    target.click();
    return result('done');
  }

  const actions = 'button, [role="button"], ytcp-button';
  const tabs = '[role="tab"], tp-yt-paper-tab, ytcp-tab';
  const customize = find(tabs, '맞춤설정');
  if (request.action === 'open') {
    return customize ? result('done') : click(find(actions, '수정'));
  }
  if (request.action === 'saved') {
    return customize ? result('waiting') : result('done');
  }
  if (!customize) return result('waiting');
  const dialog = elements.find(
    element =>
      element.matches(
        'tp-yt-paper-dialog, [role="dialog"], ytls-edit-stream-dialog',
      ) &&
      visible(element) &&
      inside(customize, element),
  );
  if (!dialog) return result('waiting');

  const checkbox = find(
    '[role="checkbox"], [role="switch"], input[type="checkbox"], ytcp-checkbox, ytcp-checkbox-lit, tp-yt-paper-checkbox',
    '실시간 채팅',
    dialog,
  );
  if (request.action === 'customize') {
    return checkbox ? result('done') : click(customize);
  }
  if (!checkbox) return result('waiting');
  const control =
    find('input[type="checkbox"]', undefined, checkbox) ??
    find('[aria-checked]', undefined, checkbox);
  const checked =
    control instanceof HTMLInputElement
      ? String(control.checked)
      : control?.getAttribute('aria-checked');
  if (checked !== 'true' && checked !== 'false') return result('waiting');
  if (request.action === 'read') {
    return result(checked === 'true' ? 'on' : 'off');
  }
  if (request.action === 'disable') {
    return checked === 'true' ? click(checkbox) : result('done');
  }
  return checked === 'false'
    ? click(find(actions, '저장', dialog))
    : result('waiting');
}

export function studioPage(cdp: StudioCdp, url: string) {
  const path = new URL(url).pathname;
  return {
    navigate: (signal: AbortSignal) => cdp.navigate(url, signal),
    reload: (signal: AbortSignal) => cdp.reload(signal),
    async act(
      action: StudioAction,
      signal: AbortSignal,
      previousDocument?: number,
    ): Promise<StudioPageResult> {
      const request = {
        action,
        studioOrigin: STUDIO_ORIGIN,
        path,
        previousDocument,
      };
      const expression = `(${inspectStudio.toString()})(${JSON.stringify(request)})`;
      const reply = await cdp.evaluate(expression, signal);
      return reply === undefined
        ? {state: 'waiting', document: 0}
        : parseStudioPage(reply);
    },
  };
}
