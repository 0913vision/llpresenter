import {cleanup, fireEvent, render, screen} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {createMemoryColumnWidthStore} from '@renderer/app/shell/columns/columnWidthStore';
import {
  PrepNotesLayout,
  type NotesPaneSettings,
} from '@renderer/app/slideNotes/PrepNotesLayout';

function body(settings: NotesPaneSettings) {
  return (
    <PrepNotesLayout {...settings} notes={<textarea aria-label="노트" />}>
      <div>슬라이드</div>
    </PrepNotesLayout>
  );
}

function setup({
  collapsed = false,
  store = createMemoryColumnWidthStore(),
}: Partial<NotesPaneSettings> = {}) {
  const onCollapsedChange = vi.fn();
  const settings: NotesPaneSettings = {
    collapsed,
    store,
    onCollapsedChange,
    sizeClass: 'normal',
  };
  const rendered = render(body(settings));
  return {settings, ...rendered};
}

afterEach(cleanup);

it('restores a collapsed pane, expands it on request and reports collapse', () => {
  const {settings, container, rerender} = setup({collapsed: true});
  const expand = screen.getByRole('button', {name: '노트 펼치기'});
  expect(expand.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByRole('textbox', {name: '노트'})).toBeNull();
  expect(container.querySelector('[data-row-gap="prep.notes"]')).toBeNull();

  fireEvent.click(expand);
  expect(settings.onCollapsedChange).toHaveBeenLastCalledWith(false);
  rerender(body({...settings, collapsed: false}));
  const collapse = screen.getByRole('button', {name: '노트 접기'});
  expect(collapse.getAttribute('aria-expanded')).toBe('true');
  expect(collapse.hasAttribute('aria-haspopup')).toBe(false);
  expect(screen.getByRole('textbox', {name: '노트'})).toBeTruthy();

  fireEvent.click(collapse);
  expect(settings.onCollapsedChange).toHaveBeenLastCalledWith(true);
});

it('drags the splitter, saves its height on release and restores it on mount', () => {
  const store = createMemoryColumnWidthStore();
  store.saveRows?.('normal', {'prep.notes': 180});
  const {container, unmount} = setup({store});
  const layout = container.querySelector<HTMLElement>(
    '[data-notes-pane-expanded]',
  );
  const pane = screen.getByRole('region', {name: '노트'}).parentElement;
  const gap = container.querySelector<HTMLElement>(
    '[data-row-gap="prep.notes"]',
  );
  if (layout === null || pane === null || gap === null) {
    throw new Error('Missing notes layout, pane or splitter');
  }
  Object.defineProperty(layout, 'clientHeight', {value: 620});
  Object.defineProperty(pane, 'clientHeight', {value: 180});
  gap.setPointerCapture = vi.fn();

  expect(layout.style.getPropertyValue('--prep-notes-height')).toBe('180px');
  fireEvent.pointerDown(gap, {pointerId: 1, button: 0, clientY: 360});
  fireEvent.pointerMove(gap, {pointerId: 1, clientY: 300});
  expect(layout.style.getPropertyValue('--prep-notes-height')).toBe('240px');
  expect(store.loadRows?.('normal')?.['prep.notes']).toBe(180);
  fireEvent.pointerUp(gap, {pointerId: 1, clientY: 300});
  expect(store.loadRows?.('normal')?.['prep.notes']).toBe(240);

  unmount();
  const restored = setup({store}).container.querySelector<HTMLElement>(
    '[data-notes-pane-expanded]',
  );
  expect(restored?.style.getPropertyValue('--prep-notes-height')).toBe('240px');
});
