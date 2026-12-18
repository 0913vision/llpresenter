/** Returns keyboard control to the live slide grid after a successful output. */
export function focusSlideGrid(): void {
  document
    .querySelector<HTMLElement>(
      '[data-show-slide-grid="true"] [role="listbox"]',
    )
    ?.focus({preventScroll: true});
}

/**
 * Returns keyboard control to the slide grid once it has drawn the item just
 * opened, unless something else took the focus meanwhile.
 */
export function focusSlideGridAfterDraw(): void {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const focused = document.activeElement;
      if (focused === null || focused === document.body) focusSlideGrid();
    }),
  );
}
