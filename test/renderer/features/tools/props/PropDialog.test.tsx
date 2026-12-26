import {act, cleanup, fireEvent, render, screen} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {createPropId, createScreenId} from '@core/schema/common/ids';
import type {Prop} from '@core/schema/tools/props';
import {FontPicker} from '@renderer/features/screens/fonts/FontPicker';
import {ColorProperty} from '@renderer/ui/panels/ColorProperty';
import {PropDialog} from '@renderer/features/tools/props/PropDialog';

vi.mock('@renderer/features/screens/fonts/FontPicker', () => ({
  FontPicker: vi.fn(() => null),
}));
vi.mock('@renderer/ui/panels/ColorProperty', () => ({
  ColorProperty: vi.fn(() => null),
}));
vi.mock('@renderer/features/screens/fonts/useFontCatalog', () => ({
  useFontCatalog: () => ({status: 'ready', families: [], verified: true}),
}));
vi.mock('@renderer/features/tools/ScreenTargetsRow', () => ({
  ScreenTargetsRow: () => null,
}));

const initial: Prop = {
  id: createPropId('00000000-0000-4000-8000-000000000001'),
  name: '안내',
  targets: [createScreenId('00000000-0000-4000-8000-000000000002')],
  content: {
    kind: 'text',
    text: '공지',
    style: {
      font: 'Fixture Sans',
      color: '#123456',
      size: 64,
      weight: 600,
      lineHeight: 1.2,
      align: 'center',
      vAlign: 'middle',
      maxLines: 2,
      margin: 4,
      shadow: true,
      outline: false,
    },
  },
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderEditor(locked: boolean) {
  const onSave = vi.fn<(prop: Prop) => void>();
  render(
    <PropDialog
      initial={initial}
      screens={[]}
      media={[]}
      locked={locked}
      onCancel={vi.fn()}
      onSave={onSave}
    />,
  );
  const font = vi.mocked(FontPicker).mock.lastCall?.[0];
  const color = vi.mocked(ColorProperty).mock.lastCall?.[0];
  if (!font || !color) throw new Error('Missing graphic controls');
  return {font, color, onSave};
}

it('saves the chosen font and color together on the edited graphic', () => {
  const {font, color, onSave} = renderEditor(false);
  expect(font.reason).toBeUndefined();
  expect(color.reason).toBeUndefined();
  expect(color.label).toBe('글자색');
  expect(screen.getByRole('spinbutton', {name: '크기'})).toBeTruthy();
  act(() => {
    font.onChange('Pretendard');
    color.commit('#ABCDEF');
  });
  fireEvent.click(screen.getByRole('button', {name: '저장'}));
  expect(onSave).toHaveBeenCalledOnce();
  expect(onSave.mock.calls[0]?.[0]).toMatchObject({
    ...initial,
    content: {
      ...initial.content,
      style: {
        font: 'Pretendard',
        color: '#ABCDEF',
        size: 64,
      },
    },
  });
});

it('shows the saved values and locks both controls and saving', () => {
  const {font, color, onSave} = renderEditor(true);
  expect(font.font).toBe('Fixture Sans');
  expect(color.value).toBe('#123456');
  expect(font.reason).toBeTruthy();
  expect(color.reason).toBe(font.reason);
  const save = screen.getByRole('button', {name: '저장'});
  expect(save.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(save);
  expect(onSave).not.toHaveBeenCalled();
});
