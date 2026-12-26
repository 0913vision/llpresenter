import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import type {BibleLookupReply} from '@core/schema/bible/bibleLookup';
import {BibleReferenceField} from '@renderer/features/bible/reference/BibleReferenceField';
import {formLookupReply} from '@fixtures/core/bibleReplies';
import {lookupRequest} from '@fixtures/core/bibleLookups';

beforeEach(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
});

function setup(
  refs: readonly string[] = ['요한복음 3:16'],
  recentTranslation = lookupRequest().translation,
) {
  const lookup = vi.fn(formLookupReply);
  const onPreview = vi.fn();
  const onShow = vi.fn();
  const props = {
    api: {lookup},
    translation: lookupRequest().translation,
    recents: refs.map(ref => ({ref, translation: recentTranslation})),
    onPreview,
    onShow,
  };
  const view = render(<BibleReferenceField {...props} />);
  return {
    ...view,
    props,
    lookup,
    onPreview,
    onShow,
    user: userEvent.setup(),
    field: screen.getByRole<HTMLInputElement>('combobox', {name: '책'}),
  };
}

describe('Show Bible reference mount', () => {
  it('keeps the passage on Escape from the end verse to the book and back to the opener', async () => {
    const view = setup([]);
    render(<button type="button">다른 작업</button>);
    const opener = screen.getByRole('button', {name: '다른 작업'});
    const chapter = screen.getByRole<HTMLInputElement>('textbox', {name: '장'});
    const start = screen.getByRole<HTMLInputElement>('textbox', {
      name: '시작절',
    });
    const end = screen.getByRole<HTMLInputElement>('textbox', {name: '끝절'});
    opener.focus();
    await view.user.click(view.field);
    fireEvent.change(view.field, {target: {value: '요한복음'}});
    fireEvent.change(chapter, {target: {value: '3'}});
    await waitFor(() => expect(start.disabled).toBe(false));
    fireEvent.change(start, {target: {value: '16'}});
    await waitFor(() => expect(end.disabled).toBe(false));
    await view.user.click(end);
    fireEvent.change(end, {target: {value: '19'}});

    const values = () => [
      view.field.value,
      chapter.value,
      start.value,
      end.value,
    ];
    const passage = ['요한복음', '3', '16', '19'];
    await view.user.keyboard('{Escape}');
    expect(document.activeElement).toBe(view.field);
    expect(values()).toEqual(passage);
    await view.user.keyboard('{Escape}');
    expect(document.activeElement).toBe(opener);
    expect(values()).toEqual(passage);
  });

  it.each([false, true])(
    'cancels a held Enter only when focus leaves the form (inside: %s)',
    async inside => {
      const view = setup([]);
      render(<button type="button">다른 작업</button>);
      const chapter = screen.getByRole<HTMLInputElement>('textbox', {
        name: '장',
      });
      const start = screen.getByRole<HTMLInputElement>('textbox', {
        name: '시작절',
      });
      const end = screen.getByRole<HTMLInputElement>('textbox', {name: '끝절'});
      fireEvent.change(view.field, {target: {value: '요'}});
      fireEvent.change(chapter, {target: {value: '3'}});
      await waitFor(() => expect(start.disabled).toBe(false));
      fireEvent.change(start, {target: {value: '16'}});
      await waitFor(() => expect(view.onPreview).toHaveBeenCalled());
      let finish: (reply: BibleLookupReply) => void = () => undefined;
      view.lookup.mockImplementationOnce(
        () =>
          new Promise(resolve => {
            finish = resolve;
          }),
      );
      end.focus();
      fireEvent.change(end, {target: {value: '18'}});
      fireEvent.keyDown(end, {key: 'Enter'});
      await waitFor(() =>
        expect(view.lookup).toHaveBeenLastCalledWith(
          lookupRequest('요한복음 3:16-18'),
        ),
      );
      (inside
        ? chapter
        : screen.getByRole('button', {name: '다른 작업'})
      ).focus();
      await act(async () =>
        finish(await formLookupReply(lookupRequest('요한복음 3:16-18'))),
      );
      await waitFor(() =>
        expect(view.onPreview).toHaveBeenLastCalledWith(
          expect.objectContaining({ref: '요한복음 3:16-18'}),
        ),
      );
      if (inside) {
        expect(view.onShow).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ref: '요한복음 3:16-18'}),
        );
      } else {
        expect(view.onShow).not.toHaveBeenCalled();
      }
    },
  );

  it('outputs the passage when Enter follows the final digit immediately', async () => {
    const view = setup([]);
    const chapter = screen.getByRole<HTMLInputElement>('textbox', {name: '장'});
    const start = screen.getByRole<HTMLInputElement>('textbox', {
      name: '시작절',
    });
    const end = screen.getByRole<HTMLInputElement>('textbox', {name: '끝절'});
    fireEvent.change(view.field, {target: {value: '요'}});
    fireEvent.change(chapter, {target: {value: '3'}});
    await waitFor(() => expect(start.disabled).toBe(false));
    fireEvent.change(start, {target: {value: '16'}});
    await waitFor(() => expect(end.disabled).toBe(false));
    act(() => {
      fireEvent.change(end, {target: {value: '18'}});
      fireEvent.keyDown(end, {key: 'Enter'});
    });
    await waitFor(() =>
      expect(view.onShow).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ref: '요한복음 3:16-18'}),
      ),
    );
  });

  it('clears a blocked manual-field error when choosing a valid recent passage', async () => {
    const view = setup();
    await view.user.type(view.field, 'unknown');
    await view.user.tab();
    expect(document.activeElement).toBe(view.field);
    expect(view.field.getAttribute('aria-invalid')).toBe('true');
    await view.user.click(screen.getByRole('option', {name: '요한복음 3:16'}));
    await waitFor(() => expect(view.onPreview).toHaveBeenCalled());
    expect(view.field.hasAttribute('aria-invalid')).toBe(false);
    expect(view.onShow).not.toHaveBeenCalled();
    await view.user.keyboard('{Enter}');
    expect(view.onShow).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ref: '요한복음 3:16'}),
    );
  });

  it('keeps a hovered recent out of Enter after the book query changes', async () => {
    const view = setup();
    await view.user.type(view.field, '베');
    const recent = screen.getByRole('option', {name: '요한복음 3:16'});
    await view.user.hover(recent);
    fireEvent.change(view.field, {target: {value: 'unknown'}});
    await view.user.keyboard('{Enter}');
    expect(view.field.getAttribute('aria-invalid')).toBe('true');
    expect(view.field.hasAttribute('aria-activedescendant')).toBe(false);
    expect(view.onPreview).not.toHaveBeenCalled();
    expect(view.onShow).not.toHaveBeenCalled();
  });

  it.each(['요한복음 3:16', '요한복음 3', '요한복음 3:35-4:2'])(
    'previews a recent %s in its original range before Enter outputs it',
    async ref => {
      const view = setup([ref]);
      await view.user.click(view.field);
      expect(screen.getByRole('option').textContent).toContain(
        ref.replace('-', '~'),
      );
      expect(screen.getByRole('option').getAttribute('aria-selected')).toBe(
        'false',
      );
      await view.user.click(screen.getByRole('option'));
      expect(view.onShow).not.toHaveBeenCalled();
      await waitFor(() =>
        expect(view.onPreview).toHaveBeenCalledWith(
          expect.objectContaining({ref}),
        ),
      );
      expect(view.field.value).toBe('');
      await view.user.keyboard('{Enter}');
      expect(view.onShow).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ref}),
      );
    },
  );

  it('caps recents at ten, keeps focus on click, and closes on resize and outside press', async () => {
    const view = setup(
      Array.from({length: 15}, (_, index) => `요한복음 3:${index + 1}`),
    );
    await view.user.click(view.field);
    expect(screen.getAllByRole('option')).toHaveLength(10);
    await view.user.click(screen.getAllByRole('option')[0] ?? view.field);
    expect(document.activeElement).toBe(view.field);
    expect(screen.queryByRole('listbox')).toBeNull();
    await view.user.click(view.field);
    fireEvent(window, new Event('resize'));
    expect(screen.queryByRole('listbox')).toBeNull();
    await view.user.click(view.field);
    await view.user.click(document.body);
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('uses the recent translation, then follows changed defaults without reusing old replies', async () => {
    const view = setup(
      ['요한복음 3:16'],
      lookupRequest('', 'recent').translation,
    );
    await view.user.click(view.field);
    await view.user.click(screen.getByRole('option'));
    await waitFor(() =>
      expect(view.onPreview).toHaveBeenLastCalledWith(
        expect.objectContaining({translation: 'recent'}),
      ),
    );
    let finish: (value: BibleLookupReply) => void = () => undefined;
    view.lookup.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = resolve;
        }),
    );
    const other = lookupRequest('요한복음 3:16', 'other');
    view.rerender(
      <BibleReferenceField {...view.props} translation={other.translation} />,
    );
    fireEvent.keyDown(view.field, {key: 'Enter'});
    expect(view.onShow).not.toHaveBeenCalled();
    await act(async () => finish(await formLookupReply(other)));
    await waitFor(() =>
      expect(view.onPreview).toHaveBeenLastCalledWith(
        expect.objectContaining({translation: other.translation}),
      ),
    );
    expect(view.onShow).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({translation: other.translation}),
    );
    view.rerender(
      <BibleReferenceField {...view.props} translation={undefined} />,
    );
    expect(view.field.disabled).toBe(true);
  });
});
