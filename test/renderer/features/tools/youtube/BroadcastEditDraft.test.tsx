import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import type {YoutubeState} from '@core/schema/youtube/youtubeIpc';
import {BroadcastEditDraft} from '@renderer/features/tools/youtube/BroadcastEditDraft';
import {BroadcastDraftMenu} from '@renderer/features/tools/youtube/BroadcastDraftMenu';

const STATE: YoutubeState = {
  signedIn: true,
  streams: [],
  health: 'noData',
  lifecycle: 'ready',
  title: '방송 A',
  description: '방송 설명',
  privacy: 'unlisted',
};

function titleField(): HTMLInputElement {
  return screen.getByRole<HTMLInputElement>('textbox', {name: '방송 제목'});
}

afterEach(cleanup);

it('keeps batch edits pending after blur and restores them on revert', () => {
  const onTitleSaved = vi.fn();
  render(
    <BroadcastEditDraft
      mode="a"
      state={STATE}
      disabled={false}
      onTitleSaved={onTitleSaved}
    />,
  );
  fireEvent.change(titleField(), {target: {value: '방송 B'}});
  fireEvent.blur(titleField());
  expect(screen.getByText('변경됨')).toBeTruthy();
  expect(onTitleSaved).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', {name: '되돌리기'}));
  expect(titleField().value).toBe('방송 A');
  expect(screen.queryByText('변경됨')).toBeNull();
});

it.each(['a', 'b'] as const)(
  'reports invalid titles and acknowledges valid saves in mode %s',
  mode => {
    const onTitleSaved = vi.fn();
    render(
      <BroadcastEditDraft
        mode={mode}
        state={STATE}
        disabled={false}
        onTitleSaved={onTitleSaved}
      />,
    );
    function commitTitle(): void {
      if (mode === 'a') {
        fireEvent.click(screen.getByRole('button', {name: '저장'}));
      } else {
        fireEvent.blur(titleField());
      }
    }

    fireEvent.change(titleField(), {target: {value: ''}});
    commitTitle();
    expect(screen.getByRole('alert').textContent).toBe(
      '방송 제목을 입력하십시오.',
    );
    expect(onTitleSaved).not.toHaveBeenCalled();

    fireEvent.change(titleField(), {target: {value: '방송 B'}});
    expect(onTitleSaved).not.toHaveBeenCalled();
    commitTitle();
    expect(onTitleSaved).toHaveBeenCalledExactlyOnceWith('방송 B');
    expect(
      screen.getByText(mode === 'a' ? '저장했습니다.' : '저장됨'),
    ).toBeTruthy();
  },
);

it('focuses cancel and only deletes after explicitly confirming', () => {
  const onDelete = vi.fn();
  render(
    <BroadcastDraftMenu
      title="방송 A"
      deleteReason={undefined}
      onDelete={onDelete}
    />,
  );

  function openConfirmation(): HTMLElement {
    fireEvent.click(screen.getByRole('button', {name: '방송 메뉴'}));
    fireEvent.click(screen.getByRole('menuitem', {name: '방송 삭제'}));
    return screen.getByRole('alertdialog', {
      name: '‘방송 A’ 방송을 삭제하시겠습니까?',
    });
  }

  const dialog = openConfirmation();
  const cancel = within(dialog).getByRole('button', {name: '취소'});
  expect(document.activeElement).toBe(cancel);
  fireEvent.click(cancel);
  expect(onDelete).not.toHaveBeenCalled();

  fireEvent.click(
    within(openConfirmation()).getByRole('button', {name: '방송 삭제'}),
  );
  expect(onDelete).toHaveBeenCalledOnce();
});

it('disables deletion when the broadcast needs to end first', () => {
  const onDelete = vi.fn();
  render(
    <BroadcastDraftMenu
      title="방송 A"
      deleteReason="방송을 종료한 후 삭제하십시오."
      onDelete={onDelete}
    />,
  );
  fireEvent.click(screen.getByRole('button', {name: '방송 메뉴'}));
  const entry = screen.getByRole('menuitem', {name: '방송 삭제'});
  expect(entry.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(entry);
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(onDelete).not.toHaveBeenCalled();
});
