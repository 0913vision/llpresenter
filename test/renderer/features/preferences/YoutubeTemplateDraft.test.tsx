import {useState, type JSX} from 'react';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import {afterEach, expect, it} from 'vitest';
import {
  EMPTY_YOUTUBE_TEMPLATE,
  YOUTUBE_TITLE_TEMPLATE_MAX,
  type YoutubeTemplate,
} from '@core/schema/youtube/youtube';
import {YoutubeTemplateDraft} from '@renderer/features/preferences/pages/YoutubeTemplateDraft';

function Template({
  mode,
  title = 'Sample {예배}',
  disabled = false,
}: {
  readonly mode: 'a' | 'b';
  readonly title?: string;
  readonly disabled?: boolean;
}): JSX.Element {
  const [template, setTemplate] = useState<YoutubeTemplate>({
    ...EMPTY_YOUTUBE_TEMPLATE,
    title,
    description: 'Sample description',
  });
  return (
    <YoutubeTemplateDraft
      mode={mode}
      template={template}
      snapshot={{
        today: '2026.12.07',
        worship: 'Sample service',
      }}
      broadcastLink="https://youtu.be/example"
      disabled={disabled}
      onChange={change => setTemplate(previous => ({...previous, ...change}))}
    />
  );
}

function insertVariable(button: HTMLElement): void {
  fireEvent.click(button);
  fireEvent.click(
    within(screen.getByRole('menu')).getByRole('menuitem', {name: '{날짜}'}),
  );
}

afterEach(cleanup);

it('replaces the selected title text from its own menu and updates its inline preview', () => {
  render(<Template mode="a" />);
  const title = screen.getByRole<HTMLInputElement>('textbox', {
    name: '방송 제목',
  });
  title.setSelectionRange(0, 6);
  insertVariable(screen.getByRole('button', {name: '방송 제목 변수 삽입'}));

  expect(title.value).toBe('{날짜} {예배}');
  expect(screen.getByLabelText('방송 제목 미리보기').textContent).toBe(
    '2026.12.07 Sample service',
  );
  expect(title.selectionStart).toBe(4);
  expect(document.activeElement).toBe(title);
});

it('inserts into the last focused field from the shared menu and previews the share fallback', () => {
  render(<Template mode="b" />);
  const menuButton = screen.getByRole('button', {name: '변수 삽입'});
  expect(menuButton.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(menuButton);
  expect(screen.queryByRole('menu')).toBeNull();

  const description = screen.getByRole<HTMLTextAreaElement>('textbox', {
    name: '방송 설명',
  });
  fireEvent.focusIn(description);
  description.setSelectionRange(7, 18);
  insertVariable(menuButton);

  const preview = within(screen.getByRole('region', {name: '미리보기'}));
  expect(description.value).toBe('Sample {날짜}');
  expect(preview.getByLabelText('방송 설명').textContent).toBe(
    'Sample 2026.12.07',
  );
  expect(preview.getByLabelText('카톡 문구').textContent).toBe(
    'https://youtu.be/example',
  );
});

it('keeps the field value when inserting a variable would exceed its length limit', () => {
  const value = 'x'.repeat(YOUTUBE_TITLE_TEMPLATE_MAX);
  render(<Template mode="a" title={value} />);
  insertVariable(screen.getByRole('button', {name: '방송 제목 변수 삽입'}));

  expect(
    screen.getByRole<HTMLInputElement>('textbox', {name: '방송 제목'}).value,
  ).toBe(value);
});

it('keeps template controls read-only while an edit is unavailable', () => {
  render(<Template mode="a" disabled />);
  const button = screen.getByRole('button', {name: '방송 제목 변수 삽입'});
  fireEvent.click(button);

  expect(screen.queryByRole('menu')).toBeNull();
  expect(
    screen.getByRole<HTMLInputElement>('textbox', {name: '방송 제목'}).disabled,
  ).toBe(true);
});
