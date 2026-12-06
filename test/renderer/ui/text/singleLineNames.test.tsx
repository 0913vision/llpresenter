import {fireEvent, render, screen} from '@testing-library/react';
import {expect, it, vi} from 'vitest';
import {RenameText} from '@renderer/ui/fields/RenameText';
import {TruncatedText} from '@renderer/ui/text/TruncatedText';
import {MatchedText} from '@renderer/ui/text/MatchedText';

it('shows line breaks as a space in labels, matching text and the title field', () => {
  const name = '  First\r\n\n  Second\r Third  ';
  const onCommit = vi.fn();
  render(
    <>
      <TruncatedText text={name} />
      <MatchedText text={name} query="Second" />
      <RenameText
        label="Name"
        value={name}
        readOnly={false}
        onCommit={onCommit}
      />
    </>,
  );
  expect(screen.getByText('First Second Third').textContent).toBe(
    'First Second Third',
  );
  expect(
    screen.getByText('Second', {selector: 'mark'}).parentElement?.textContent,
  ).toBe('First Second Third');
  const input = screen.getByRole('textbox', {name: 'Name'});
  expect(input).toHaveProperty('value', 'First Second Third');
  fireEvent.blur(input);
  expect(onCommit).not.toHaveBeenCalled();
  fireEvent.change(input, {target: {value: 'Changed name'}});
  fireEvent.blur(input);
  expect(onCommit).toHaveBeenCalledWith('Changed name');
});

it('keeps same-line spacing and omits a name made of line breaks', () => {
  const {container} = render(
    <>
      <TruncatedText text="First  Second" />
      <TruncatedText text={'\n\r\n'} />
    </>,
  );
  expect(container.firstElementChild?.textContent).toBe('First  Second');
  expect(container.lastElementChild?.textContent).toBe('');
});
