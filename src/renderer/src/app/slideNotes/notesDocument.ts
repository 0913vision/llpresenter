import {logFailure} from '@renderer/platform/logFailure';

const SHEETS = 'style, link[rel="stylesheet"]';

/** Wait for the child sheets and fonts before counting its paint frames. */
export function waitForNotesStyles(
  child: Window,
  ready: () => void,
): () => void {
  const {document} = child;
  const links = Array.from(
    document.head.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'),
  );
  const pending = links.filter(link => !link.sheet);
  const removeListeners = (): void => {
    for (const link of pending) link.removeEventListener('load', check);
  };
  let cancelled = false;
  const check = (): void => {
    if (pending.some(link => link.isConnected && !link.sheet)) return;
    removeListeners();
    // NOTE(0913vision): Force font selection for the mounted cues before observing FontFaceSet.ready.
    document.body.getBoundingClientRect();
    document.fonts.ready
      .then(() => {
        if (!cancelled) ready();
      })
      .catch((cause: unknown) =>
        logFailure(window.llp, 'Could not load notes fonts', cause),
      );
  };
  for (const link of pending) {
    link.addEventListener('load', check);
  }
  check();
  return () => {
    cancelled = true;
    removeListeners();
  };
}

/** Mirror the control's theme and live CSS, including dynamically loaded sheets. */
export function mirrorNotesDocument(
  source: Document,
  target: Document,
): () => void {
  const root = source.documentElement;
  const html = target.documentElement;
  const syncTheme = (): void => {
    for (const name of html.getAttributeNames()) {
      if (!root.hasAttribute(name)) html.removeAttribute(name);
    }
    for (const {name, value} of root.attributes) html.setAttribute(name, value);
  };
  const syncSheets = (): void => {
    const sheets = Array.from(
      source.head.querySelectorAll<HTMLLinkElement | HTMLStyleElement>(SHEETS),
      sheet => {
        const copy = target.importNode(sheet, true);
        if (sheet instanceof HTMLLinkElement) {
          copy.setAttribute('href', sheet.href);
        }
        return copy;
      },
    );
    target.head.replaceChildren(...sheets);
    target.title = '슬라이드 노트';
  };
  syncTheme();
  syncSheets();
  const theme = new MutationObserver(syncTheme);
  theme.observe(root, {attributes: true});
  const css = new MutationObserver(syncSheets);
  css.observe(source.head, {
    attributes: true,
    childList: true,
    subtree: true,
    characterData: true,
  });
  return () => {
    theme.disconnect();
    css.disconnect();
  };
}
