import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {macroActionKinds} from '@core/schema/tools/macros';
import {MacroPalette} from '@renderer/features/tools/macros/actions/MacroPalette';
import {
  MACRO_ACTION_MIME,
  MACRO_PALETTE,
  readMacroActionDrag,
  searchMacroPalette,
} from '@renderer/features/tools/macros/actions/macroPaletteCatalog';

const originalScroll = HTMLElement.prototype.scrollIntoView;

beforeEach(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
  HTMLElement.prototype.scrollIntoView = originalScroll;
  vi.restoreAllMocks();
});

it('offers every action kind exactly once in the specified groups', () => {
  const actions = MACRO_PALETTE.flatMap(group =>
    group.actions.map(item => item.kind),
  );
  expect(actions).toHaveLength(macroActionKinds.length);
  expect(new Set(actions)).toEqual(new Set(macroActionKinds));
  expect(readMacroActionDrag('camera')).toBeUndefined();
  expect(MACRO_PALETTE.map(group => group.label)).toEqual([
    '지우기',
    '내용',
    '소리',
    '진행',
  ]);
  expect(searchMacroPalette('   ')).toBe(MACRO_PALETTE);
});

it('moves the active row across groups, stops at both ends and chooses it', async () => {
  const choose = vi.fn();
  render(<MacroPalette onChoose={choose} onClose={vi.fn()} />);
  const field = screen.getByLabelText('동작 찾기');
  expect(screen.queryByText('화면')).toBeNull();
  const rows = screen.getAllByRole('option');
  await userEvent.keyboard('{ArrowUp}{ArrowDown}');
  expect(field.getAttribute('aria-activedescendant')).toBe(rows.at(-1)?.id);
  await userEvent.keyboard('{ArrowUp}'.repeat(rows.length));
  expect(field.getAttribute('aria-activedescendant')).toBe(rows[0]?.id);
  await userEvent.keyboard(
    '{ArrowDown}{ArrowDown}{ArrowDown}{ArrowUp}{Home}{End}',
  );
  expect(document.activeElement).toBe(field);
  expect(field.getAttribute('aria-activedescendant')).toBe(
    screen.getByRole('option', {name: '배경 미디어…', selected: true}).id,
  );
  await userEvent.keyboard('{Enter}');
  expect(choose).toHaveBeenCalledExactlyOnceWith('media');
});

it('filters by search and supports keyboard selection and closing', async () => {
  const choose = vi.fn();
  const close = vi.fn();
  render(<MacroPalette onChoose={choose} onClose={close} />);
  fireEvent.change(screen.getByRole('combobox', {name: '동작 찾기'}), {
    target: {value: '오디오'},
  });
  expect(screen.queryByRole('option', {name: '그래픽…'})).toBeNull();
  const group = screen.getByRole('group', {name: '소리'});
  const row = within(group).getByRole('option', {name: '오디오 재생목록…'});
  row.focus();
  await userEvent.keyboard('{Enter}');
  expect(choose).toHaveBeenCalledExactlyOnceWith('audioPlaylist');
  fireEvent.click(screen.getByRole('button', {name: '동작 팔레트 닫기'}));
  expect(close).toHaveBeenCalledOnce();
});

it('writes a recognized drag kind and rejects unknown external values', () => {
  render(<MacroPalette onChoose={() => undefined} onClose={() => undefined} />);
  const setData = vi.fn();
  const transfer = {setData, effectAllowed: ''};
  fireEvent.dragStart(screen.getByRole('option', {name: '그래픽…'}), {
    dataTransfer: transfer,
  });
  expect(setData).toHaveBeenCalledExactlyOnceWith(MACRO_ACTION_MIME, 'prop');
  expect(transfer.effectAllowed).toBe('copy');
  expect(readMacroActionDrag('prop')).toBe('prop');
  expect(readMacroActionDrag('prop\nother')).toBeUndefined();
  expect(readMacroActionDrag('unrecognized')).toBeUndefined();
});

it('returns to the opener on empty Escape or close and chooses the first match', async () => {
  const choose = vi.fn();
  const close = vi.fn();
  const opener = document.createElement('button');
  document.body.append(opener);
  try {
    opener.focus();
    render(<MacroPalette onChoose={choose} onClose={close} />);
    const field = screen.getByRole('combobox');
    expect(document.activeElement).toBe(field);
    await userEvent.keyboard('{ArrowDown}zzzz{ArrowUp}{Enter}');
    expect(screen.getByRole('status').textContent).toBe('검색 결과 없음');
    expect(field.hasAttribute('aria-activedescendant')).toBe(false);
    expect(choose).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');
    expect(close).not.toHaveBeenCalled();
    await userEvent.keyboard('그래픽{Enter}');
    expect(choose).toHaveBeenCalledExactlyOnceWith('prop');
    await userEvent.keyboard('{Escape}{Escape}');
    expect(close).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(opener);
    field.focus();
    await userEvent.click(
      screen.getByRole('button', {name: '동작 팔레트 닫기'}),
    );
    expect(document.activeElement).toBe(opener);
  } finally {
    opener.remove();
  }
});

it('blocks keyboard and click selection when creation is unavailable', async () => {
  const choose = vi.fn();
  render(
    <MacroPalette onChoose={choose} onClose={vi.fn()} disabledReason="잠김" />,
  );
  await userEvent.keyboard('{Enter}');
  const row = screen.getByRole('option', {name: '그래픽…'});
  expect(row.getAttribute('aria-disabled')).toBe('true');
  await userEvent.click(row);
  expect(choose).not.toHaveBeenCalled();
});
