import {fireEvent, render, screen, within} from '@testing-library/react';
import {expect, it, vi} from 'vitest';
import {ImportProgressDialog} from '@renderer/ui/popups/ImportProgressDialog';

it.each(['곡 불러오기', 'PowerPoint 이미지로 가져오기'])(
  'shows the import states for %s',
  title => {
    const cancel = vi.fn();
    const background = vi.fn();
    const acknowledge = vi.fn();
    const progress = {
      kind: 'progress' as const,
      fileName: 'Example.pptx',
      label: '준비 중',
      value: null,
      cancel,
      background,
    };
    const view = render(
      <ImportProgressDialog title={title} state={progress} />,
    );
    const dialog = within(screen.getByRole('dialog', {name: title}));
    expect(dialog.getByText(progress.fileName)).not.toBeNull();
    expect(
      dialog.getByRole('progressbar').getAttribute('aria-valuenow'),
    ).toBeNull();
    fireEvent.click(dialog.getByRole('button', {name: '취소'}));
    fireEvent.click(dialog.getByRole('button', {name: '백그라운드에서 계속'}));
    expect(cancel).toHaveBeenCalledOnce();
    expect(background).toHaveBeenCalledOnce();

    view.rerender(
      <ImportProgressDialog
        title={title}
        state={{...progress, label: '1 / 2장', value: 50, cancel: undefined}}
      />,
    );
    expect(dialog.getByRole('progressbar').getAttribute('aria-valuenow')).toBe(
      '50',
    );
    const disabledCancel = dialog.getByRole('button', {name: '취소'});
    expect(disabledCancel.getAttribute('aria-disabled')).toBe('true');
    expect(fireEvent.click(disabledCancel)).toBe(false);
    expect(cancel).toHaveBeenCalledOnce();

    view.rerender(
      <ImportProgressDialog
        title={title}
        state={{
          kind: 'result',
          title: '파일을 가져오지 못했습니다.',
          meta: 'PowerPoint가 응답하지 않습니다.',
          acknowledge,
        }}
      />,
    );
    expect(dialog.getByRole('status').textContent).toContain(
      'PowerPoint가 응답하지 않습니다.',
    );
    expect(dialog.queryByRole('progressbar')).toBeNull();
    fireEvent.click(dialog.getByRole('button', {name: '확인'}));
    expect(acknowledge).toHaveBeenCalledOnce();
  },
);
