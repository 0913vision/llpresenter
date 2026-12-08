import {
  parseStudioPage,
  STUDIO_DETAIL_LIMIT,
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
  | 'saved'
  | 'describe';

/**
 * Studio's names for the controls the app uses, in Korean and English. Studio
 * shows the Google account's YouTube language whatever the browser asks for,
 * so both are accepted.
 */
export const STUDIO_LABELS = {
  edit: ['수정', 'Edit'],
  customize: ['맞춤설정', 'Customization'],
  chat: ['실시간 채팅', 'Live chat'],
  save: ['저장', 'Save'],
  /** The toast Studio shows once a save has reached YouTube, about 3 s after the dialog closes. */
  saved: ['변경사항이 저장됨', 'Changes saved'],
} as const satisfies Record<string, readonly string[]>;

export interface PageRequest {
  readonly studioOrigin: string;
  readonly detailLimit: number;
  readonly labels: typeof STUDIO_LABELS;
  readonly action: StudioAction;
  readonly path?: string | undefined;
  readonly previousDocument?: number | undefined;
}

// NOTE(0913vision): DevTools runs this function in the page with no module scope.
/** Reads or clicks one Studio control in the page; exported only for page tests. */
export function inspectStudio(request: PageRequest): StudioPageResult {
  function result(state: StudioPageResult['state']): StudioPageResult {
    return {state, document: performance.timeOrigin};
  }

  if (location.origin === 'https://accounts.google.com') {
    return result('signed-out');
  }
  const describing = request.action === 'describe';
  if (
    !describing &&
    (location.origin !== request.studioOrigin ||
      performance.timeOrigin === request.previousDocument)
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
  if (!describing && location.pathname !== request.path) {
    return result('waiting');
  }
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
  /** Visible matches that no other match contains. */
  function outermost(
    selector: string,
    label?: readonly string[],
    scope?: Element,
  ): HTMLElement[] {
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
        ].some(text => text !== null && label.includes(text.trim()))
      );
    });
    return matches.filter(
      element =>
        !matches.some(other => other !== element && inside(element, other)),
    );
  }

  /** The one visible control that matches, or nothing when there are none or several. */
  function find(
    selector: string,
    label?: readonly string[],
    scope?: Element,
  ): HTMLElement | undefined {
    const outer = outermost(selector, label, scope);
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
  const sections = '[role="tab"], [role="menuitem"], tp-yt-paper-tab, ytcp-tab';
  const {labels} = request;
  const checkboxes =
    '[role="checkbox"], [role="switch"], input[type="checkbox"], ytcp-checkbox, ytcp-checkbox-lit, tp-yt-paper-checkbox';
  const dialogs =
    'tp-yt-paper-dialog, [role="dialog"], ytls-edit-stream-dialog';
  const toasts =
    'ytcp-toast-manager *, tp-yt-paper-toast, tp-yt-paper-toast *, ytcp-toast, ytcp-toast *, [role="alert"], [role="alert"] *, [role="status"], [role="status"] *';
  if (describing) {
    const name = (element: HTMLElement): string =>
      (
        element.getAttribute('aria-label') ??
        find('[aria-label]', undefined, element)?.getAttribute('aria-label') ??
        element.innerText
      )
        .trim()
        .replace(/\s+/gu, ' ')
        .slice(0, 24);
    const where =
      location.origin !== request.studioOrigin
        ? location.hostname
        : location.pathname === request.path
          ? 'broadcast'
          : 'other Studio page';
    const detail = [
      `page ${where} ${document.readyState} ${document.visibilityState} ${String(innerWidth)}x${String(innerHeight)}`,
      `elements ${String(elements.filter(visible).length)}/${String(elements.length)}`,
      `edit ${String(outermost(actions, labels.edit).length)}`,
      `sections ${outermost(sections).map(name).join('/')}`,
      `dialogs ${String(outermost(dialogs).length)}`,
      `checkboxes ${outermost(checkboxes)
        .map(box => {
          const state =
            box.getAttribute('aria-checked') ??
            find('[aria-checked]', undefined, box)?.getAttribute(
              'aria-checked',
            );
          return `${name(box)}=${state ?? '?'}`;
        })
        .join('/')}`,
    ].join('; ');
    return {...result('done'), detail: detail.slice(0, request.detailLimit)};
  }
  const customize = find(sections, labels.customize);
  if (request.action === 'open') {
    return customize ? result('done') : click(find(actions, labels.edit));
  }
  if (request.action === 'saved') {
    return !customize && outermost(toasts, labels.saved).length > 0
      ? result('done')
      : result('waiting');
  }
  if (!customize) return result('waiting');
  const dialog = elements.find(
    element =>
      element.matches(dialogs) &&
      visible(element) &&
      inside(customize, element),
  );
  if (!dialog) return result('waiting');

  const checkbox = find(checkboxes, labels.chat, dialog);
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
    // NOTE(0913vision): the click goes to the element that holds the state; a click on it reaches the host too.
    return checked === 'true' ? click(control ?? checkbox) : result('done');
  }
  return checked === 'false'
    ? click(find(actions, labels.save, dialog))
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
        detailLimit: STUDIO_DETAIL_LIMIT,
        labels: STUDIO_LABELS,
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
