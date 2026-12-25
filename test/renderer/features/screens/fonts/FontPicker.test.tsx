import {cleanup, fireEvent, render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, expect, it, vi} from 'vitest';
import {fontFamilyFixture} from '@fixtures/core/fontCatalog';
import {FontPicker} from '@renderer/features/screens/fonts/FontPicker';
import {
  familyChoices,
  filterFamilies,
} from '@renderer/features/screens/fonts/fontChoices';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.documentElement.style.removeProperty('--size-row-menu');
});

it.each([
  {top: 20, direction: 'below', y: 50, limit: 301},
  {top: 240, direction: 'above', y: 149, limit: 232},
])(
  'joins the font list $direction and matches the field geometry',
  ({top, direction, y, limit}) => {
    vi.stubGlobal('innerHeight', 400);
    const {family} = renderPicker({font: fontFamilyFixture().family});
    const button = screen.getByRole('button');
    vi.spyOn(button, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(80, top, 220, 30),
    );
    const value = button.querySelector('[data-select-value]');
    if (!value) throw Error('Missing field value');
    vi.spyOn(value, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(91, top, 180, 30),
    );
    const measure = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: HTMLElement) {
        return this.hasAttribute('data-select-list') && this !== button
          ? new DOMRect(0, 0, 220, 91)
          : measure.call(this);
      },
    );
    fireEvent.click(button, {detail: 1});
    const list = screen.getByRole('listbox');
    const popup = list.parentElement;
    expect(popup?.dataset.selectDirection).toBe(direction);
    expect(button.dataset.selectDirection).toBe(direction);
    expect(popup?.style.left).toBe('80px');
    expect(popup?.style.top).toBe(`${y}px`);
    expect(popup?.style.minWidth).toBe('220px');
    expect(popup?.style.maxWidth).toBe('220px');
    expect(popup?.style.maxHeight).toBe(`${limit}px`);
    expect(popup?.style.getPropertyValue('--select-row-height')).toBe('30px');
    expect(popup?.style.getPropertyValue('--select-text-inset')).toBe('10px');
    const selected = screen.getByRole('option', {name: family.label});
    expect(selected.getAttribute('aria-selected')).toBe('true');
    expect(selected.childElementCount).toBe(1);
    expect(popup?.querySelector('[data-pointed="true"]')).toBeNull();
    const search = screen.getByRole('combobox');
    expect(document.activeElement).toBe(search);
    fireEvent.keyDown(search, {key: 'ArrowUp'});
    expect(
      screen.getByRole('option', {name: 'Pretendard'}).dataset.pointed,
    ).toBe('true');
  },
);

it.each(['{ArrowDown}', '{ArrowUp}', '{Enter}', ' '])(
  'points at the current font with %s and the first match after typing',
  async key => {
    const {family} = renderPicker({font: fontFamilyFixture().family});
    await userEvent.tab();
    await userEvent.keyboard(key);
    const search = screen.getByRole('combobox');
    expect(
      screen.getByRole('option', {name: family.label}).dataset.pointed,
    ).toBe('true');
    await userEvent.type(search, 'Pret');
    expect(
      screen.getByRole('option', {name: 'Pretendard'}).dataset.pointed,
    ).toBe('true');
    expect(document.activeElement).toBe(search);
  },
);

it('points to the Enter target after input in a pointer-opened picker', () => {
  renderPicker();
  fireEvent.click(screen.getByRole('button', {name: '글꼴'}));
  const search = screen.getByRole('combobox');
  fireEvent.input(search, {target: {value: 'Pret'}});
  const row = screen.getByRole('option', {name: 'Pretendard'});
  expect(search.getAttribute('aria-activedescendant')).toBe(row.id);
  expect(row.dataset.pointed).toBe('true');
  fireEvent.input(search, {target: {value: 'no match'}});
  expect(search.hasAttribute('aria-activedescendant')).toBe(false);
  expect(row.isConnected).toBe(false);
});

it('clears pointer highlighting on leave, preserves selection and retains keyboard pointing', () => {
  renderPicker();
  fireEvent.click(screen.getByRole('button', {name: '글꼴'}));
  const search = screen.getByRole('combobox', {name: '글꼴 검색'});
  const first = screen.getByRole('option', {name: 'Pretendard'});
  const next = screen.getByRole('option', {name: fontFamilyFixture().label});
  fireEvent.pointerMove(next);
  expect(next.getAttribute('data-pointed')).toBe('true');
  expect(first.getAttribute('data-pointed')).not.toBe('true');
  fireEvent.pointerLeave(
    next.closest('[role="listbox"]')?.parentElement ?? next,
  );
  expect(next.getAttribute('data-pointed')).not.toBe('true');
  expect(first.getAttribute('aria-selected')).toBe('true');
  fireEvent.keyDown(search, {key: 'ArrowDown'});
  fireEvent.pointerLeave(next);
  expect(next.getAttribute('data-pointed')).toBe('true');
  expect(search.getAttribute('aria-activedescendant')).toBe(next.id);
});

it('keeps the keyboard index apart from the pointer: hovering never moves it', () => {
  renderPicker();
  fireEvent.click(screen.getByRole('button', {name: '글꼴'}));
  const search = screen.getByRole('combobox', {name: '글꼴 검색'});
  const first = screen.getByRole('option', {name: 'Pretendard'});
  const next = screen.getByRole('option', {name: fontFamilyFixture().label});
  expect(search.getAttribute('aria-activedescendant')).toBe(first.id);

  fireEvent.pointerMove(next);

  expect(next.getAttribute('data-pointed')).toBe('true');
  expect(search.getAttribute('aria-activedescendant')).toBe(first.id);
  fireEvent.keyDown(search, {key: 'Enter'});
  expect(screen.queryByRole('listbox', {name: '글꼴'})).toBeNull();
});

function renderPicker(
  options: {
    readonly font?: string;
    readonly reason?: string;
  } = {},
) {
  const change = vi.fn();
  const family = fontFamilyFixture();
  const state = {status: 'ready', verified: true, families: [family]} as const;
  const props = {
    id: 'font-choice',
    font: options.font ?? 'Pretendard',
    state,
    reason: options.reason,
    problem: undefined,
    onChange: change,
  };
  const view = render(
    <>
      <label htmlFor="font-choice">글꼴</label>
      <FontPicker {...props} />
    </>,
  );
  return {view, change, state, family, props};
}

it('puts bundled Pretendard first, matches localized aliases and keeps an unavailable saved family', () => {
  const family = fontFamilyFixture();
  const state = {status: 'ready', verified: true, families: [family]} as const;
  const found = familyChoices('검사용 고딕', state);
  expect(found.selected).toBe(family.family);
  expect(found.options.map(item => item.value)).toEqual([
    'Pretendard',
    family.family,
  ]);
  expect(filterFamilies(found.options, 'FIXTURE')).toEqual([found.options[1]]);
  expect(filterFamilies(found.options, '검사용'.normalize('NFD'))).toEqual([
    found.options[1],
  ]);
  const missing = familyChoices('Absent Fixture', state);
  expect(missing.selected).toBe('Absent Fixture');
  expect(missing.options.at(-1)?.label).toBe('Absent Fixture');
  expect(familyChoices('Pretendard Variable', state).selected).toBe(
    'Pretendard',
  );
});

it('keeps a large list keyboard reachable while mounting only a small window', () => {
  document.documentElement.style.setProperty('--size-row-menu', '30px');
  const families = Array.from({length: 1200}, (_, index) => ({
    family: `Fixture ${index}`,
    label: `Fixture ${index}`,
    aliases: [`Alias ${index}`],
    weights: [400],
  }));
  const change = vi.fn();
  render(
    <>
      <label htmlFor="font-choice">글꼴</label>
      <FontPicker
        id="font-choice"
        font="Fixture 900"
        state={{status: 'ready', verified: true, families}}
        reason={undefined}
        problem={undefined}
        onChange={change}
      />
    </>,
  );
  const button = screen.getByRole('button', {name: '글꼴'});
  fireEvent.keyDown(button, {key: 'ArrowDown'});
  const search = screen.getByRole('combobox', {name: '글꼴 검색'});
  expect(document.activeElement).toBe(search);
  expect(screen.getByRole('listbox').scrollTop).toBe(901 * 30);
  expect(
    screen.getByRole('option', {name: 'Fixture 900'}).dataset.pointed,
  ).toBe('true');
  expect(screen.getAllByRole('option').length).toBeLessThanOrEqual(13);
  fireEvent.change(search, {target: {value: 'Pretendard'}});
  fireEvent.change(search, {target: {value: ''}});
  expect(
    screen
      .getByRole('option', {name: 'Pretendard'})
      .getAttribute('aria-setsize'),
  ).toBe('1201');
  fireEvent.keyDown(search, {key: 'ArrowUp'});
  const last = screen.getByRole('option', {name: 'Fixture 1199'});
  expect(search.getAttribute('aria-activedescendant')).toBe(last.id);
  expect(last.getAttribute('aria-posinset')).toBe('1201');
  fireEvent.keyDown(search, {key: 'Enter'});
  expect(change).toHaveBeenCalledExactlyOnceWith('Fixture 1199');
  expect(screen.queryByRole('listbox', {name: '글꼴'})).toBeNull();
  expect(document.activeElement).toBe(button);
});

it('searches aliases, retains the query when metadata arrives and commits the intended family', () => {
  const change = vi.fn();
  const props = {
    id: 'font-choice',
    font: 'Pretendard',
    reason: undefined,
    problem: undefined,
    onChange: change,
  };
  const view = render(
    <>
      <label htmlFor="font-choice">글꼴</label>
      <FontPicker {...props} state={{status: 'loading'}} />
    </>,
  );
  fireEvent.click(screen.getByRole('button', {name: '글꼴'}));
  const search = screen.getByRole('combobox', {name: '글꼴 검색'});
  fireEvent.change(search, {target: {value: '검사용'}});
  expect(screen.getByText('검색 결과 없음')).toBeDefined();
  view.rerender(
    <>
      <label htmlFor="font-choice">글꼴</label>
      <FontPicker
        {...props}
        state={{
          status: 'ready',
          verified: true,
          families: [fontFamilyFixture()],
        }}
      />
    </>,
  );
  expect(search).toHaveProperty('value', '검사용');
  expect(screen.getAllByRole('option')).toHaveLength(1);
  fireEvent.keyDown(search, {key: 'Enter'});
  expect(change).toHaveBeenCalledExactlyOnceWith('Fixture Sans');
});

it('keeps a selected family alias when the same choice is selected again', () => {
  const {change, family} = renderPicker({font: fontFamilyFixture().label});
  fireEvent.click(screen.getByRole('button', {name: '글꼴'}));
  fireEvent.click(screen.getByRole('option', {name: family.label}));
  expect(change).toHaveBeenCalledExactlyOnceWith(family.label);
});

it('does not commit an empty result, restores focus on Escape and blocks read-only edits', () => {
  const {view, change} = renderPicker();
  const button = screen.getByRole('button', {name: '글꼴'});
  fireEvent.click(button);
  const search = screen.getByRole('combobox', {name: '글꼴 검색'});
  fireEvent.change(search, {target: {value: 'no match'}});
  expect(screen.queryByRole('option')).toBeNull();
  expect(screen.getByText('검색 결과 없음')).toBeDefined();
  fireEvent.keyDown(search, {key: 'Enter'});
  expect(change).not.toHaveBeenCalled();
  fireEvent.keyDown(search, {key: 'Escape'});
  expect(document.activeElement).toBe(button);
  view.unmount();
  const readonly = renderPicker({reason: '읽기 전용'});
  const disabled = screen.getByRole('button', {name: '글꼴'});
  expect(disabled.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(disabled);
  expect(screen.queryByRole('combobox', {name: '글꼴 검색'})).toBeNull();
  expect(readonly.change).not.toHaveBeenCalled();
});

it('closes on a second trigger click and leaves focus on the trigger', async () => {
  const user = userEvent.setup();
  const {change} = renderPicker();
  const button = screen.getByRole('button', {name: '글꼴'});
  await user.click(button);
  expect(screen.getByRole('combobox', {name: '글꼴 검색'})).toBeDefined();
  await user.click(button);
  expect(screen.queryByRole('combobox', {name: '글꼴 검색'})).toBeNull();
  expect(document.activeElement).toBe(button);
  expect(change).not.toHaveBeenCalled();
});

it('does not choose or close during IME composition', () => {
  const {change} = renderPicker();
  fireEvent.click(screen.getByRole('button', {name: '글꼴'}));
  const search = screen.getByRole('combobox', {name: '글꼴 검색'});
  fireEvent.keyDown(search, {key: 'Enter', isComposing: true});
  fireEvent.keyDown(search, {key: 'Escape', isComposing: true});
  expect(screen.getByRole('combobox', {name: '글꼴 검색'})).toBe(search);
  expect(change).not.toHaveBeenCalled();
});

it('passes modified navigation and activation keys through the font search', () => {
  const {change} = renderPicker();
  fireEvent.click(screen.getByRole('button', {name: '글꼴'}));
  const search = screen.getByRole('combobox', {
    name: '글꼴 검색',
  });
  const active = search.getAttribute('aria-activedescendant');
  for (const event of [
    {key: 'ArrowDown', ctrlKey: true},
    {key: 'ArrowUp', shiftKey: true},
    {key: 'Enter', altKey: true},
    {key: 'End', metaKey: true},
  ]) {
    expect(fireEvent.keyDown(search, event)).toBe(true);
    expect(search.getAttribute('aria-activedescendant')).toBe(active);
  }
  expect(change).not.toHaveBeenCalled();
  expect(screen.getByRole('combobox', {name: '글꼴 검색'})).toBe(search);
});
