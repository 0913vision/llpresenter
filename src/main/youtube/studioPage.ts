import {
  parseStudioPage,
  STUDIO_DETAIL_LIMIT,
  type StudioPageResult,
  type StudioReplayMark,
} from '@core/schema/youtube/studioProtocol';
import {UNLIST_REPLAY_LABEL} from '@core/schema/youtube/youtube';
import type {StudioCdp} from './studioCdp';
import {StudioReplaySave} from './studioReplaySave';

export const STUDIO_HOME = 'https://studio.youtube.com/?hl=ko';
const STUDIO_ORIGIN = new URL(STUDIO_HOME).origin;
const TOAST_OBSERVATION_MS = 1500;
const REPLAY_SHADOW_CHECK_MS = 50;
const SHADOW_ROOT_CHECK_MS = 250;
const MUTATION_BATCH_MS = 25;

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
  | 'dialog'
  | 'closeDialog'
  | 'details'
  | 'readComments'
  | 'closeComments'
  | 'enableComments'
  | 'disableComments'
  | 'customize'
  | 'read'
  | 'disable'
  | 'save'
  | 'saved'
  | 'readReplay'
  | 'enableReplay'
  | 'disableReplay'
  | 'saveReplay'
  | 'describeReplay'
  | 'describe';

/**
 * Studio's names for the controls the app uses, in Korean and English. Studio
 * shows the Google account's YouTube language whatever the browser asks for,
 * so both are accepted.
 */
export const STUDIO_LABELS = {
  edit: ['수정', 'Edit'],
  details: ['세부정보', 'Details'],
  customize: ['맞춤설정', 'Customization'],
  chat: ['실시간 채팅', 'Live chat'],
  additionalSettings: ['추가 설정', 'Additional settings'],
  replay: [UNLIST_REPLAY_LABEL, 'Unlist live replay once stream ends'],
  save: ['저장', 'Save'],
  cancel: ['취소', 'Cancel'],
  close: ['닫기', 'Close'],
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

export interface StudioPageContext {
  readonly previousDocument?: number | undefined;
  readonly replayReadMs?: number | undefined;
}

// NOTE(0913vision): DevTools runs this function in the page with no module scope.
/** Reads or clicks one Studio control in the page; exported only for page tests. */
export function inspectStudio(
  request: PageRequest,
  watch?: (root: Document | ShadowRoot) => void,
  mark?: (step: StudioReplayMark) => void,
): StudioPageResult {
  function result(state: StudioPageResult['state']): StudioPageResult {
    return {state, document: performance.timeOrigin};
  }

  if (location.origin === 'https://accounts.google.com') {
    return result('signed-out');
  }
  const describing =
    request.action === 'describe' || request.action === 'describeReplay';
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

  const page: Document & {
    llpEarlierToasts?: Set<HTMLElement>;
  } = document;

  function replayChecked(element: HTMLElement): boolean | undefined {
    if ('checked' in element && typeof element.checked === 'boolean') {
      return element.checked;
    }
    const value =
      element.getAttribute('aria-checked') ??
      element.getAttribute('aria-pressed');
    if (value === 'true' || value === 'false') return value === 'true';
    return undefined;
  }

  const elements: Element[] = [];
  function scan(root: Document | ShadowRoot): void {
    watch?.(root);
    for (const element of root.querySelectorAll('*')) {
      elements.push(element);
      if (element.shadowRoot) scan(element.shadowRoot);
    }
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

  scan(document);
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
      if (!element.matches(selector) || (scope && !inside(element, scope))) {
        return false;
      }
      return (
        visible(element) &&
        (label === undefined ||
          label.includes(element.getAttribute('aria-label')?.trim() ?? '') ||
          label.includes(ariaLabelledBy(element).trim()) ||
          label.includes(element.textContent.trim()) ||
          label.includes(element.innerText.trim()))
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

  function click(
    element: HTMLElement | undefined,
    beforeClick?: () => void,
  ): StudioPageResult {
    if (!element) return result('waiting');
    const target = find('button, input', undefined, element) ?? element;
    if (
      element.closest('[disabled], [aria-disabled="true"]') ||
      target.closest('[disabled], [aria-disabled="true"]')
    ) {
      return result('waiting');
    }
    beforeClick?.();
    target.click();
    return result('done');
  }

  const actions = 'button, [role="button"], ytcp-button';
  const sections = '[role="tab"], [role="menuitem"], tp-yt-paper-tab, ytcp-tab';
  const {labels} = request;
  const checkboxes =
    '[role="checkbox"], [role="switch"], input[type="checkbox"], ytcp-checkbox, ytcp-checkbox-lit, tp-yt-paper-checkbox';
  const dialogs =
    'tp-yt-paper-dialog, [role="dialog"], ytls-edit-stream-dialog, ytls-broadcast-edit-dialog';
  const detailsEditor = 'ytcp-video-metadata-editor.iron-selected';
  const commentsSelect = 'ytcp-select#enablement-state-select';
  const commentsMenu = 'ytcp-text-menu#select-menu-for-enablement-state-select';
  const commentsList = 'tp-yt-paper-listbox#paper-list[role="listbox"]';
  const commentsOption = 'tp-yt-paper-item[role="option"]';
  const optionIds = {
    on: 'COMMENTS_ENABLEMENT_STATE_ON',
    off: 'COMMENTS_ENABLEMENT_STATE_OFF',
    paused: 'COMMENTS_ENABLEMENT_STATE_PAUSED',
  };
  const toasts =
    'ytcp-toast-manager *, tp-yt-paper-toast, tp-yt-paper-toast *, ytcp-toast, ytcp-toast *, [role="alert"], [role="alert"] *, [role="status"], [role="status"] *, [aria-live], [aria-live] *';

  function clickSave(element: HTMLElement | undefined): StudioPageResult {
    return click(element, () => {
      page.llpEarlierToasts = new Set(outermost(toasts, labels.saved));
    });
  }

  function name(element: HTMLElement): string {
    return (
      element.getAttribute('aria-label') ??
      find('[aria-label]', undefined, element)?.getAttribute('aria-label') ??
      element.innerText
    )
      .trim()
      .replace(/\s+/gu, ' ')
      .slice(0, 24);
  }

  function pageLocation(): string {
    if (location.origin !== request.studioOrigin) return location.hostname;
    return location.pathname === request.path
      ? 'broadcast'
      : 'other Studio page';
  }

  function describeSections(): string {
    return `sections ${outermost(sections).map(name).join('/')}`;
  }

  function inspectReplay(): StudioPageResult {
    const toggles =
      '[role="switch"], [aria-checked], [aria-pressed], input[type="checkbox"], tp-yt-paper-toggle-button, ytcp-toggle-button';
    const pageDialogs = outermost(dialogs);
    const onPage = (element: Element) =>
      !pageDialogs.some(dialog => inside(element, dialog));

    function describeReplay(detail: string): StudioPageResult {
      return {...result('done'), detail: detail.slice(0, request.detailLimit)};
    }

    function describeMissingReplay(detail: string): StudioPageResult {
      const headers = outermost(
        `[aria-expanded], ${actions}, [role="heading"], h1, h2, h3, h4, h5, h6`,
        labels.additionalSettings,
      );
      const header = headers.find(onPage) ?? headers[0];
      const expanded = header?.getAttribute('aria-expanded');
      const headerLocation = header
        ? onPage(header)
          ? 'on page'
          : 'inside a dialog'
        : 'absent';
      return describeReplay(
        [
          detail,
          `page ${pageLocation()} ${document.readyState}`,
          describeSections(),
          `dialogs ${String(pageDialogs.length)}`,
          `additional settings ${headerLocation}`,
          ...(header
            ? [
                `aria-expanded ${expanded === 'true' || expanded === 'false' ? expanded : 'unknown'}`,
              ]
            : []),
          `toggles ${String(outermost(toggles).filter(onPage).length)}`,
        ].join('; '),
      );
    }

    if (
      describing &&
      (location.origin !== request.studioOrigin ||
        location.pathname !== request.path)
    ) {
      return describeMissingReplay(
        'replay row missing; label matches 0; state unknown',
      );
    }
    const hasLabel = (text: string | null | undefined) =>
      labels.replay.some(label => label === text?.trim().replace(/\s+/gu, ' '));
    const namedToggles = outermost(toggles, labels.replay).filter(onPage);
    const textLabels = elements.filter(
      element =>
        hasLabel(element.textContent) &&
        ![...element.children].some(child => hasLabel(child.textContent)) &&
        onPage(element) &&
        visible(element),
    );
    const [label] = textLabels;
    function findReplayRow(label: Element) {
      for (
        let candidate: Element | null = label;
        candidate && candidate !== document.body;
        candidate = parent(candidate)
      ) {
        const controls = outermost(toggles, undefined, candidate).filter(
          onPage,
        );
        if (controls.length === 0) continue;
        const [control] = controls;
        if (!control || controls.length > 1) break;
        if (
          !hasLabel(candidate.textContent) &&
          !candidate.matches('[role="row"], tr, label')
        ) {
          break;
        }
        const name =
          control.getAttribute('aria-label') ?? ariaLabelledBy(control);
        if (!name || hasLabel(name)) return {row: candidate, control};
        break;
      }
      return {row: parent(label) ?? label};
    }
    const named = namedToggles.length === 1 ? namedToggles[0] : undefined;
    const {row, control} = named
      ? {row: named, control: named}
      : namedToggles.length === 0 && textLabels.length === 1 && label
        ? findReplayRow(label)
        : {};

    const stateHolder =
      control && replayChecked(control) === undefined
        ? elements.find(
            (element): element is HTMLElement =>
              element !== control &&
              element.matches(toggles) &&
              inside(element, control) &&
              visible(element) &&
              replayChecked(element) !== undefined,
          )
        : control;
    const state = stateHolder && replayChecked(stateHolder);
    if (request.action === 'describeReplay') {
      const shape = row
        ? `row present; controls ${String(outermost(toggles, undefined, row).length)}`
        : 'row missing';
      const detail = `replay ${shape}; label matches ${String(textLabels.length)}; state ${state === undefined ? 'unknown' : state ? 'on' : 'off'}`;
      return row ? describeReplay(detail) : describeMissingReplay(detail);
    }
    if (!control || state === undefined) {
      const header = find('[aria-expanded]', labels.additionalSettings);
      if (header && onPage(header)) mark?.('header found');
      const collapsed = find(
        '[aria-expanded="false"]',
        labels.additionalSettings,
      );
      if (collapsed && onPage(collapsed) && request.action !== 'saveReplay') {
        const expanded = click(collapsed);
        if (expanded.state === 'done') mark?.('expand clicked');
      }
      return result('waiting');
    }
    if (request.action === 'readReplay') {
      mark?.('switch found');
      return result(state ? 'on' : 'off');
    }
    if (request.action === 'saveReplay') {
      for (
        let panel = parent(control);
        panel && panel !== document.body;
        panel = parent(panel)
      ) {
        if (outermost('*', labels.additionalSettings, panel).length === 0) {
          continue;
        }
        const save = find(actions, labels.save, panel);
        return save && onPage(save)
          ? click(save)
          : result(state ? 'on' : 'off');
      }
      return result(state ? 'on' : 'off');
    }
    if (state === (request.action === 'enableReplay')) return result('done');
    if (control.matches('[disabled], [aria-disabled="true"]')) {
      return result('waiting');
    }
    let clickedAt: number | undefined;
    const reply = click(stateHolder, () => {
      clickedAt = performance.timeOrigin + performance.now();
    });
    return {...reply, clickedAt};
  }

  if (request.action.endsWith('Replay')) return inspectReplay();

  function commentListboxes(): HTMLElement[] {
    return elements
      .filter(element => element.matches(commentsMenu))
      .flatMap(menu => outermost(commentsList, undefined, menu));
  }

  if (describing) {
    const commentControls = outermost(commentsSelect);
    const [commentControl] = commentControls;
    const commentValue =
      commentControls.length === 1 && commentControl
        ? find('span.dropdown-trigger-text', undefined, commentControl)
        : undefined;
    const detail = [
      `page ${pageLocation()} ${document.readyState} ${document.visibilityState} ${String(innerWidth)}x${String(innerHeight)}`,
      `elements ${String(elements.filter(visible).length)}/${String(elements.length)}`,
      `edit ${String(outermost(actions, labels.edit).length)}`,
      describeSections(),
      `dialogs ${String(outermost(dialogs).length)}`,
      ...(commentControls.length > 0
        ? [
            `comments ${String(commentControls.length)}; comment lists ${String(commentListboxes().length)}; comment value ${commentValue ? name(commentValue) : '?'}`,
          ]
        : []),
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
    return !customize &&
      outermost(toasts, labels.saved).some(
        toast => !page.llpEarlierToasts?.has(toast),
      )
      ? result('done')
      : result('waiting');
  }
  if (!customize) {
    return result(request.action === 'closeDialog' ? 'done' : 'waiting');
  }
  const dialog = elements.find(
    element =>
      element.matches(dialogs) &&
      visible(element) &&
      inside(customize, element),
  );
  if (!dialog) return result('waiting');
  if (request.action === 'dialog') return result('done');
  if (request.action === 'closeDialog') {
    click(
      find(actions, labels.cancel, dialog) ??
        find(actions, labels.close, dialog),
    );
    return result('waiting');
  }

  function clickComments(
    element: HTMLElement | undefined,
    state: 'waiting' | 'done',
  ): StudioPageResult {
    if (!element || element.closest('[disabled], [aria-disabled="true"]')) {
      return result('waiting');
    }
    element.scrollIntoView({block: 'center'});
    element.click();
    return result(state);
  }

  function inspectComments(editor: HTMLElement): StudioPageResult {
    const select = find(commentsSelect, undefined, editor);
    if (!select) return result('waiting');
    const trigger = find(
      'ytcp-dropdown-trigger[role="button"]',
      undefined,
      select,
    );
    const lists = commentListboxes();
    if (lists.length > 1) return result('waiting');
    const [list] = lists;
    if (request.action === 'closeComments') {
      if (!list) return result('done');
      list.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          code: 'Escape',
          bubbles: true,
          composed: true,
        }),
      );
      return result('waiting');
    }
    if (!list) return clickComments(trigger, 'waiting');
    if (request.action !== 'readComments') {
      const wanted =
        request.action === 'enableComments' ? optionIds.on : optionIds.off;
      return clickComments(
        find(`${commentsOption}[test-id="${wanted}"]`, undefined, list),
        'done',
      );
    }
    const selected = find(
      `${commentsOption}[aria-selected="true"]`,
      undefined,
      list,
    );
    const selectedId = selected?.getAttribute('test-id');
    const state =
      selectedId === optionIds.on
        ? 'on'
        : selectedId === optionIds.off
          ? 'off'
          : selectedId === optionIds.paused
            ? 'paused'
            : undefined;
    return result(state ?? 'waiting');
  }

  const editor = find(detailsEditor, undefined, dialog);
  if (request.action === 'details') {
    return editor
      ? result('done')
      : click(find(sections, labels.details, dialog));
  }
  if (
    request.action === 'readComments' ||
    request.action === 'closeComments' ||
    request.action === 'enableComments' ||
    request.action === 'disableComments'
  ) {
    return editor ? inspectComments(editor) : result('waiting');
  }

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
    ? clickSave(find(actions, labels.save, dialog))
    : result('waiting');
}

// NOTE(0913vision): DevTools serializes this function and the inspection callback together.
export function observeStudio(
  inspect: typeof inspectStudio,
  request: PageRequest,
  timing: {wait: number; shadowCheck: number; batch: number},
): Promise<StudioPageResult> {
  return new Promise((resolve, reject) => {
    const roots = new WeakSet<Document | ShadowRoot>();
    const marks = new Map<StudioReplayMark, number>();
    let pending: ReturnType<typeof setTimeout> | undefined;
    const observer = new MutationObserver(() => {
      if (timing.batch === 0) check();
      else pending ??= setTimeout(check, timing.batch);
    });

    function watch(root: Document | ShadowRoot): void {
      if (roots.has(root)) return;
      roots.add(root);
      observer.observe(root, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
      });
    }

    function cleanup(): void {
      observer.disconnect();
      clearTimeout(pending);
      clearInterval(shadowCheck);
      clearTimeout(timeout);
    }

    function check(): void {
      clearTimeout(pending);
      pending = undefined;
      try {
        const reply = inspect(request, watch, step => {
          if (!marks.has(step)) {
            marks.set(step, performance.timeOrigin + performance.now());
          }
        });
        if (reply.state === 'waiting') return;
        cleanup();
        complete(reply);
      } catch (error) {
        cleanup();
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    }

    function complete(reply: StudioPageResult): void {
      resolve(marks.size ? {...reply, replayMarks: [...marks]} : reply);
    }

    // NOTE(0913vision): Attaching a shadow root and changing a checkbox property can leave no mutation record.
    const shadowCheck = setInterval(check, timing.shadowCheck);
    const timeout = setTimeout(() => {
      cleanup();
      complete({state: 'waiting', document: performance.timeOrigin});
    }, timing.wait);
    check();
  });
}

export function studioPage(cdp: StudioCdp, url: string) {
  const path = new URL(url).pathname;
  return {
    navigate: (signal: AbortSignal) => cdp.navigate(url, signal),
    reload: (signal: AbortSignal) => cdp.reload(signal),
    async watchReplaySave(signal: AbortSignal): Promise<StudioReplaySave> {
      await cdp.enableNetwork(signal);
      const save = new StudioReplaySave();
      cdp.onNetworkEvent(event => save.receive(event), save.signal);
      return save;
    },
    async act(
      action: StudioAction,
      signal: AbortSignal,
      {previousDocument, replayReadMs}: StudioPageContext = {},
    ): Promise<StudioPageResult> {
      const request = {
        action,
        studioOrigin: STUDIO_ORIGIN,
        detailLimit: STUDIO_DETAIL_LIMIT,
        labels: STUDIO_LABELS,
        path,
        previousDocument,
      };
      const inspect = inspectStudio.toString();
      const input = JSON.stringify(request);
      const timings = JSON.stringify({
        wait: replayReadMs ?? TOAST_OBSERVATION_MS,
        shadowCheck:
          action === 'readReplay'
            ? REPLAY_SHADOW_CHECK_MS
            : SHADOW_ROOT_CHECK_MS,
        batch: action === 'readReplay' ? 0 : MUTATION_BATCH_MS,
      });
      const expression =
        action === 'readReplay' || action === 'saved'
          ? `(${observeStudio.toString()})(${inspect},${input},${timings})`
          : `(${inspect})(${input})`;
      const reply = await cdp.evaluate(expression, signal);
      return reply === undefined
        ? {state: 'waiting', document: 0}
        : parseStudioPage(reply);
    },
  };
}
