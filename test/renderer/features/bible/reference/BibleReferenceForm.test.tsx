import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import type {
  BibleLookupPassage,
  BibleLookupReply,
} from '@core/schema/bible/bibleLookup';
import {BibleReferenceForm} from '@renderer/features/bible/reference/BibleReferenceForm';
import {Dialog} from '@renderer/ui/popups/Dialog';
import {formLookupReply} from '@fixtures/core/bibleReplies';
import {lookupRequest} from '@fixtures/core/bibleLookups';
import {BIBLE_BOOKS} from '@core/bible/bibleBooks';
import {createTranslationId} from '@core/schema/common/ids';

beforeEach(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
});

/** What the bubble under a field says, if one shows. */
function bubble(): string | undefined {
  return (
    document.querySelector('[data-field-bubble]')?.textContent ?? undefined
  );
}

function setup() {
  const lookup = vi.fn(formLookupReply);
  const onPreview = vi.fn();
  const onSubmit = vi.fn();
  const onSearching = vi.fn();
  const api = {lookup};
  const props = {
    api,
    translation: lookupRequest().translation,
    onPreview,
    onSubmit,
    onSearching,
  };
  const view = render(<BibleReferenceForm {...props} />);
  return {
    ...view,
    props,
    lookup,
    onPreview,
    onSubmit,
    user: userEvent.setup(),
    book: screen.getByRole<HTMLInputElement>('combobox', {name: '책'}),
    chapter: screen.getByRole<HTMLInputElement>('textbox', {name: '장'}),
    start: screen.getByRole<HTMLInputElement>('textbox', {name: '시작절'}),
    end: screen.getByRole<HTMLInputElement>('textbox', {name: '끝절'}),
  };
}

async function enterPassage(
  view: ReturnType<typeof setup>,
  end = '',
): Promise<void> {
  fireEvent.change(view.book, {target: {value: '요'}});
  fireEvent.change(view.chapter, {target: {value: '3'}});
  await waitFor(() => expect(view.start.disabled).toBe(false));
  fireEvent.change(view.start, {target: {value: '16'}});
  if (end) fireEvent.change(view.end, {target: {value: end}});
}

describe('shared Bible reference form', () => {
  it('keeps the quick preview range while its end is empty between edits', async () => {
    const view = setup();
    view.rerender(<BibleReferenceForm {...view.props} keepInputOnSubmit />);
    await enterPassage(view, '18');
    await waitFor(() =>
      expect(view.onPreview).toHaveBeenLastCalledWith(
        expect.objectContaining({ref: '요한복음 3:16-18'}),
      ),
    );
    view.onPreview.mockClear();
    await act(async () => fireEvent.change(view.end, {target: {value: ''}}));
    expect(view.onPreview).not.toHaveBeenCalled();
    fireEvent.change(view.end, {target: {value: '19'}});
    await waitFor(() =>
      expect(view.onPreview).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ref: '요한복음 3:16-19'}),
      ),
    );
    expect(view.onSubmit).not.toHaveBeenCalled();
  });

  it('keeps the quick range while deleting and waits for the replacement range', async () => {
    const view = setup();
    view.rerender(<BibleReferenceForm {...view.props} keepInputOnSubmit />);
    const editEnd = (value: string, inputType: string) =>
      fireEvent.input(view.end, {target: {value}, inputType});
    await enterPassage(view);
    fireEvent.change(view.start, {target: {value: '2'}});
    editEnd('28', 'insertText');
    await waitFor(() =>
      expect(view.onPreview).toHaveBeenLastCalledWith(
        expect.objectContaining({ref: '요한복음 3:2-28'}),
      ),
    );
    view.onPreview.mockClear();
    await act(async () => editEnd('2', 'deleteContentBackward'));
    await act(async () => editEnd('', 'deleteContentBackward'));
    await act(async () => editEnd('2', 'insertText'));
    expect(view.onPreview).not.toHaveBeenCalled();
    editEnd('25', 'insertText');
    await waitFor(() =>
      expect(view.onPreview).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ref: '요한복음 3:2-25'}),
      ),
    );
    expect(view.onSubmit).not.toHaveBeenCalled();
  });

  it('submits one verse explicitly while replacing the end of a range', async () => {
    const view = setup();
    view.rerender(<BibleReferenceForm {...view.props} keepInputOnSubmit />);
    await enterPassage(view, '18');
    await waitFor(() => expect(view.onPreview).toHaveBeenCalled());
    view.onPreview.mockClear();
    await act(async () => {
      fireEvent.input(view.end, {
        target: {value: ''},
        inputType: 'deleteContentBackward',
      });
    });
    expect(view.onPreview).not.toHaveBeenCalled();
    fireEvent.keyDown(view.end, {key: 'Enter', code: 'Enter'});
    await waitFor(() =>
      expect(view.onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ref: '요한복음 3:16'}),
      ),
    );
  });

  it('shows the end range reason when Tab refuses a value left by deletion', async () => {
    const view = setup();
    view.rerender(<BibleReferenceForm {...view.props} keepInputOnSubmit />);
    await enterPassage(view, '18');
    await view.user.click(view.end);
    fireEvent.input(view.end, {
      target: {value: '1'},
      inputType: 'deleteContentBackward',
    });
    expect(view.end.getAttribute('aria-invalid')).toBe('true');
    expect(bubble()).toBeUndefined();
    expect(fireEvent.keyDown(view.end, {key: 'Tab', code: 'Tab'})).toBe(false);
    expect(bubble()).toBe('16~36 중에서 입력하십시오.');
  });

  it.each([true, false])(
    'waits for file bounds before submitting a typed range (cancelled: %s)',
    async cancelled => {
      const view = setup();
      let finish: ((reply: BibleLookupReply) => void) | undefined;
      view.lookup.mockImplementationOnce(
        () =>
          new Promise(resolve => {
            finish = resolve;
          }),
      );
      fireEvent.change(view.book, {target: {value: '요'}});
      fireEvent.change(view.chapter, {target: {value: '3'}});
      fireEvent.change(view.start, {target: {value: '16'}});
      expect(view.end.disabled).toBe(false);
      fireEvent.change(view.end, {target: {value: '99'}});
      fireEvent.keyDown(view.end, {key: 'Enter'});
      await waitFor(() => expect(finish).toBeDefined());
      expect(view.props.onSearching).toHaveBeenLastCalledWith(true);
      expect(view.onSubmit).not.toHaveBeenCalled();
      if (cancelled) fireEvent.keyDown(view.end, {key: 'Escape'});
      await act(async () =>
        finish?.(await formLookupReply(lookupRequest('요한복음'))),
      );
      if (cancelled) {
        expect(view.onSubmit).not.toHaveBeenCalled();
      } else {
        await waitFor(() =>
          expect(view.onSubmit).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ref: '요한복음 3:16-36'}),
          ),
        );
        expect(view.end.value).toBe('36');
      }
      await waitFor(() =>
        expect(view.props.onSearching).toHaveBeenLastCalledWith(false),
      );
    },
  );

  it('clamps a full reference submitted before its file bounds arrive', async () => {
    const view = setup();
    let finish: ((reply: BibleLookupReply) => void) | undefined;
    view.lookup.mockImplementation(request =>
      request.input === '요한복음'
        ? new Promise(resolve => {
            finish = resolve;
          })
        : formLookupReply(request),
    );
    fireEvent.change(view.book, {target: {value: '요 3:16-99'}});
    fireEvent.keyDown(view.book, {key: 'Enter'});
    await waitFor(() => expect(finish).toBeDefined());
    expect(view.onSubmit).not.toHaveBeenCalled();
    await act(async () =>
      finish?.(await formLookupReply(lookupRequest('요한복음'))),
    );
    await waitFor(() =>
      expect(view.onSubmit).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ref: '요한복음 3:16-36'}),
      ),
    );
  });

  it('validates the 공동번역 chapter and verse range from its installed index', async () => {
    const lookup = vi.fn(
      async (request: Parameters<typeof formLookupReply>[0]) => ({
        ...(await formLookupReply(request)),
        bounds: {bookId: 29, chapterVerses: [20, 27, 5, 21]},
      }),
    );
    render(
      <BibleReferenceForm
        dialogMode
        api={{lookup}}
        translation={createTranslationId('cog')}
        onPreview={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByRole('combobox', {name: '책'}), {
      target: {value: '요엘'},
    });
    const chapter = screen.getByRole<HTMLInputElement>('textbox', {name: '장'});
    await waitFor(() => expect(chapter.placeholder).toBe('1~4'));
    fireEvent.change(chapter, {target: {value: '4'}});
    const start = screen.getByRole<HTMLInputElement>('textbox', {
      name: '시작절',
    });
    await waitFor(() => expect(start.placeholder).toBe('1~21'));
    fireEvent.change(chapter, {target: {value: '5'}});
    expect(start.disabled).toBe(true);
    expect(lookup.mock.calls.flat().map(request => request.input)).toEqual([
      '요엘',
    ]);
  });

  it('prefills the current passage in the book, chapter and verse fields', () => {
    render(
      <BibleReferenceForm
        initialRef="John 3:16-18"
        api={{lookup: vi.fn(formLookupReply)}}
        translation={lookupRequest().translation}
        onPreview={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );
    expect(
      screen.getByRole<HTMLInputElement>('combobox', {name: '책'}).value,
    ).toBe('요한복음');
    expect(
      screen.getByRole<HTMLInputElement>('textbox', {name: '장'}).value,
    ).toBe('3');
    expect(
      screen.getByRole<HTMLInputElement>('textbox', {
        name: '시작절',
      }).value,
    ).toBe('16');
    expect(
      screen.getByRole<HTMLInputElement>('textbox', {name: '끝절'}).value,
    ).toBe('18');
  });

  it('shows the chapter last verse as the end placeholder without filling it', async () => {
    const view = setup();
    expect(view.end.placeholder).toBe('끝절');
    fireEvent.change(view.book, {target: {value: '요'}});
    fireEvent.change(view.chapter, {target: {value: '3'}});
    await waitFor(() => expect(view.end.placeholder).toBe('36'));
    expect(view.end.value).toBe('');
    fireEvent.change(view.chapter, {target: {value: '1'}});
    await waitFor(() => expect(view.end.placeholder).toBe('8'));
  });

  it.each([
    ['요 3 16', '요한복음 3:16'],
    ['요한복음 3 16 18', '요한복음 3:16-18'],
    ['Jn 3:16', '요한복음 3:16'],
    ['시편 23편', '시편 23'],
  ])(
    'accepts a complete reference in the book field: %s',
    async (input, ref) => {
      const view = setup();
      view.lookup.mockImplementation(request =>
        formLookupReply(request, [19, 43]),
      );
      fireEvent.change(view.book, {target: {value: input}});
      expect(view.book.getAttribute('aria-invalid')).toBeNull();
      fireEvent.keyDown(view.book, {key: 'Enter', code: 'Enter'});
      await waitFor(() =>
        expect(view.onSubmit).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ref}),
        ),
      );
    },
  );
  it.each(['-', '~', '\uFF5E'])(
    'accepts a typed and pasted chapter and verse range with %s',
    async separator => {
      const view = setup();
      fireEvent.change(view.book, {target: {value: '요'}});
      await waitFor(() => expect(view.chapter.disabled).toBe(false));
      await view.user.click(view.chapter);
      await view.user.type(view.chapter, '3');
      await waitFor(() => expect(view.start.disabled).toBe(false));
      await view.user.keyboard(':16');
      await waitFor(() => expect(view.end.disabled).toBe(false));
      await view.user.keyboard(`${separator}18`);
      expect([view.chapter.value, view.start.value, view.end.value]).toEqual([
        '3',
        '16',
        '18',
      ]);
      await waitFor(() =>
        expect(view.onPreview).toHaveBeenLastCalledWith(
          expect.objectContaining({ref: '요한복음 3:16-18'}),
        ),
      );
      await view.user.click(view.chapter);
      await view.user.clear(view.chapter);
      await view.user.paste(`3:16${separator}18`);
      expect([view.chapter.value, view.start.value, view.end.value]).toEqual([
        '3',
        '16',
        '18',
      ]);
      await view.user.click(view.start);
      await view.user.clear(view.start);
      await view.user.paste(`16${separator}18`);
      expect([view.start.value, view.end.value]).toEqual(['16', '18']);
    },
  );

  it.each(['Tab'])(
    'completes Korean, English, jamo and IME-off names with %s without marking matches red',
    async key => {
      const view = setup();
      view.lookup.mockImplementation(request =>
        formLookupReply(
          request,
          BIBLE_BOOKS.map(book => book.id),
        ),
      );
      for (const input of [
        '창세기',
        '창',
        'Genesis',
        'GEN',
        'nesis',
        '차',
        'ㅊㅏ',
        '창세',
        'ckd',
        'ckdtp',
        'ckdtprl',
      ]) {
        await view.user.click(view.book);
        fireEvent.change(view.book, {target: {value: input}});
        expect(view.book.getAttribute('aria-invalid')).toBeNull();
        await view.user.keyboard(`{${key}}`);
        expect(view.book.value).toBe('창세기');
        expect(document.activeElement).toBe(view.chapter);
        fireEvent.change(view.chapter, {target: {value: '1'}});
        await waitFor(() => expect(view.start.disabled).toBe(false));
        expect(view.book.getAttribute('aria-invalid')).toBeNull();
      }
      expect(view.onSubmit).not.toHaveBeenCalled();
    },
  );

  it('explains an unmatched IME-off name and clears the error after correction', async () => {
    const view = setup();
    await view.user.type(view.book, 'chd');
    await view.user.tab();
    expect(document.activeElement).toBe(view.book);
    expect(view.book.getAttribute('aria-invalid')).toBe('true');
    expect(
      document.getElementById(view.book.getAttribute('aria-describedby') ?? '')
        ?.textContent,
    ).toBe('성경 책을 찾지 못했습니다. 책 이름을 확인하십시오.');
    fireEvent.change(view.book, {target: {value: 'ckd'}});
    await view.user.tab();
    expect(view.book.value).toBe('창세기');
    expect(view.book.getAttribute('aria-invalid')).toBeNull();
    expect(document.activeElement).toBe(view.chapter);
  });

  it('closes quick-field suggestions on Escape without clearing the book', async () => {
    const view = setup();
    await view.user.type(view.book, '베');
    expect(view.book.getAttribute('aria-expanded')).toBe('true');
    await view.user.keyboard('{Escape}');
    expect(view.book.getAttribute('aria-expanded')).toBe('false');
    expect(view.book.value).toBe('베');
  });

  it('advances from a completed book after its suggestions close', async () => {
    const view = setup();
    await view.user.type(view.book, 'ckd');
    await view.user.keyboard('{Escape}{Enter}');
    expect(view.book.value).toBe('창세기');
    expect(document.activeElement).toBe(view.chapter);
    expect(view.onSubmit).not.toHaveBeenCalled();
  });

  it.each(['Enter', 'Tab'])(
    'accepts the highlighted book with %s',
    async key => {
      const view = setup();
      await view.user.type(view.book, '베');
      await view.user.keyboard(`{ArrowDown}{ArrowDown}{${key}}`);
      expect(view.book.value).toBe('베드로후서');
      expect(document.activeElement).toBe(view.chapter);
      expect(view.onSubmit).not.toHaveBeenCalled();
    },
  );

  it('gives an exact name priority over an arrow selection on Tab as copible does', async () => {
    const view = setup();
    await view.user.type(view.book, '요');
    await view.user.keyboard('{ArrowDown}{Tab}');
    expect(view.book.value).toBe('요한복음');
    expect(document.activeElement).toBe(view.chapter);
  });

  it.each(['Tab'])(
    'advances through the four fields with %s and submits only at the end',
    async key => {
      const view = setup();
      await view.user.type(view.book, 'ckd');
      await view.user.keyboard(`{${key}}`);
      expect(document.activeElement).toBe(view.chapter);
      await view.user.type(view.chapter, '1');
      await waitFor(() => expect(view.start.disabled).toBe(false));
      await view.user.keyboard(`{${key}}`);
      expect(document.activeElement).toBe(view.start);
      await view.user.type(view.start, '1');
      await view.user.keyboard(`{${key}}`);
      expect(document.activeElement).toBe(view.end);
      expect(view.onSubmit).not.toHaveBeenCalled();
      await waitFor(() => expect(view.onPreview).toHaveBeenCalled());
      await view.user.keyboard('{Enter}');
      expect(view.onSubmit).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ref: '창세기 1:1'}),
      );
    },
  );

  it('completes mrk to Mark instead of the IME-off Zechariah containment match', async () => {
    const view = setup();
    view.lookup.mockImplementation(request => formLookupReply(request, [41]));
    await view.user.type(view.book, 'mrk');
    await view.user.tab();
    expect(view.book.value).toBe('마가복음');
    expect(document.activeElement).toBe(view.chapter);
  });

  it.each(['{ArrowUp}', '{ArrowDown}{ArrowUp}'])(
    'leaves no choice after %s and blocks ambiguous Tab',
    async keys => {
      const view = setup();
      await view.user.type(view.book, '베');
      await view.user.keyboard(keys);
      expect(view.book.hasAttribute('aria-activedescendant')).toBe(false);
      expect(
        screen
          .getAllByRole('option')
          .every(row => row.getAttribute('aria-selected') === 'false'),
      ).toBe(true);
      await view.user.tab();
      expect(view.book.value).toBe('베');
      expect(document.activeElement).toBe(view.book);
      await view.user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{Tab}');
      expect(view.book.value).toBe('에베소서');
      expect(document.activeElement).toBe(view.chapter);
    },
  );

  it('gates the numeric fields and clears descendants of invalid input', async () => {
    const view = setup();
    expect([
      view.chapter.disabled,
      view.start.disabled,
      view.end.disabled,
    ]).toEqual([true, true, true]);
    await view.user.type(view.book, '요');
    expect([
      view.chapter.disabled,
      view.start.disabled,
      view.end.disabled,
    ]).toEqual([false, true, true]);
    await view.user.type(view.chapter, '3');
    await waitFor(() => expect(view.start.disabled).toBe(false));
    expect(view.end.disabled).toBe(true);
    await view.user.type(view.start, '16');
    await view.user.type(view.end, '18');
    fireEvent.change(view.start, {target: {value: '37'}});
    expect(view.end.value).toBe('');
    expect(view.end.disabled).toBe(true);
    fireEvent.change(view.chapter, {target: {value: '22'}});
    expect(view.start.value).toBe('');
    expect(view.start.disabled).toBe(true);
    fireEvent.change(view.book, {target: {value: '베'}});
    expect(view.chapter.value).toBe('');
    expect(view.chapter.disabled).toBe(true);
    expect(view.onSubmit).not.toHaveBeenCalled();
  });

  it.each(['chapter', 'start', 'end'] as const)(
    'filters non-digit typing and paste in %s without breaking edit keys',
    async part => {
      const view = setup();
      await enterPassage(view, '18');
      await waitFor(() => expect(view.onPreview).toHaveBeenCalled());
      const field = view[part];
      const value = field.value;
      await view.user.click(field);
      await view.user.keyboard('a.+가');
      expect(field.value).toBe(value);
      await view.user.paste('1.5');
      expect(field.value).toBe(value);
      expect(view.end.value).toBe('18');
      expect(fireEvent.keyDown(field, {key: 'a', ctrlKey: true})).toBe(true);
      expect(fireEvent.keyDown(field, {key: 'a', metaKey: true})).toBe(true);
      expect(
        fireEvent.keyDown(field, {key: 'Process', isComposing: true}),
      ).toBe(true);
      await view.user.keyboard('{Home}{Delete}');
      expect(field.value).toBe(value.slice(1));
    },
  );

  it('accepts an ambiguous book absent from the installed translation', async () => {
    const view = setup();
    view.lookup.mockImplementation(request => formLookupReply(request, [43]));
    await view.user.type(view.book, '베');
    await view.user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{Tab}');
    expect(view.book.value).toBe('에베소서');
    expect(document.activeElement).toBe(view.chapter);
    expect(view.book.getAttribute('aria-invalid')).toBeNull();
    expect(view.onSubmit).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    'completes an ambiguous pick using static metadata while the reply is pending, available %s',
    async available => {
      const view = setup();
      let finish: (reply: BibleLookupReply) => void = () => undefined;
      view.lookup.mockImplementationOnce(
        () =>
          new Promise(resolve => {
            finish = resolve;
          }),
      );
      await view.user.type(view.book, '베');
      await view.user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{Tab}');
      expect(view.book.value).toBe('에베소서');
      expect(document.activeElement).toBe(view.chapter);
      await view.user.tab();
      expect(document.activeElement).toBe(view.chapter);
      await act(async () =>
        finish(
          await formLookupReply(
            lookupRequest('에베소서'),
            available ? [43, 49] : [43],
          ),
        ),
      );
      expect(document.activeElement).toBe(view.chapter);
      expect(view.book.getAttribute('aria-invalid')).toBeNull();
    },
  );

  it.each(['edit', 'blur', 'translation', 'composition'] as const)(
    'cancels a late unavailable-book focus correction after %s',
    async action => {
      const view = setup();
      view.lookup.mockImplementation(request => formLookupReply(request, [43]));
      let finish: (reply: BibleLookupReply) => void = () => undefined;
      view.lookup.mockImplementationOnce(
        () =>
          new Promise(resolve => {
            finish = resolve;
          }),
      );
      await view.user.type(view.book, '베');
      await view.user.keyboard('{ArrowDown}{Tab}');
      expect(document.activeElement).toBe(view.chapter);
      if (action === 'edit') {
        fireEvent.change(view.chapter, {target: {value: '2'}});
      } else if (action === 'blur') {
        await view.user.click(view.book);
      } else if (action === 'translation') {
        view.rerender(
          <BibleReferenceForm {...view.props} translation={undefined} />,
        );
      } else {
        fireEvent.compositionStart(view.chapter);
      }
      const focus = document.activeElement;
      await act(async () =>
        finish(await formLookupReply(lookupRequest('에베소서'), [43])),
      );
      if (action === 'translation') {
        view.rerender(<BibleReferenceForm {...view.props} />);
        await waitFor(() =>
          expect(view.book.getAttribute('aria-invalid')).toBeNull(),
        );
      }
      expect(document.activeElement).toBe(focus);
      if (action === 'blur') expect(document.activeElement).toBe(view.book);
      expect(view.onPreview).not.toHaveBeenCalled();
      expect(view.onSubmit).not.toHaveBeenCalled();
    },
  );

  it('accepts a canonical book absent from the installed translation', async () => {
    const view = setup();
    fireEvent.change(view.book, {target: {value: '시'}});
    expect(view.book.getAttribute('aria-invalid')).toBeNull();
    await view.user.click(view.book);
    await view.user.tab();
    expect(document.activeElement).toBe(view.chapter);
    expect(view.book.value).toBe('시편');
    expect(view.onSubmit).not.toHaveBeenCalled();
  });

  it('completes using static metadata even if an installed translation has no book', async () => {
    const view = setup();
    let finish: (reply: BibleLookupReply) => void = () => undefined;
    view.lookup.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = resolve;
        }),
    );
    fireEvent.change(view.book, {target: {value: '시'}});
    await view.user.click(view.book);
    await view.user.tab();
    expect(view.book.value).toBe('시편');
    expect(document.activeElement).toBe(view.chapter);
    await act(async () => finish(await formLookupReply(lookupRequest('시편'))));
    expect(view.book.getAttribute('aria-invalid')).toBeNull();
    await view.user.click(view.book);
    await view.user.tab();
    expect(document.activeElement).toBe(view.chapter);
    expect(view.onPreview).not.toHaveBeenCalled();
    expect(view.onSubmit).not.toHaveBeenCalled();
  });

  it('focuses the book after delayed translation availability when autofocus is requested', async () => {
    const view = setup();
    view.rerender(
      <BibleReferenceForm {...view.props} autoFocus translation={undefined} />,
    );
    expect(view.book.disabled).toBe(true);
    view.rerender(<BibleReferenceForm {...view.props} autoFocus />);
    await waitFor(() => expect(document.activeElement).toBe(view.book));
  });

  it('keeps pointer hover out of the keyboard choice and explains an ambiguous Enter', async () => {
    const view = setup();
    await view.user.type(view.book, '베');
    const [, second] = screen.getAllByRole('option');
    if (!second) throw new Error('Missing second book suggestion');
    fireEvent.mouseMove(second);
    await view.user.keyboard('{Enter}');
    expect(document.activeElement).toBe(view.book);
    expect(view.book.value).toBe('베');
    expect(view.book.hasAttribute('aria-activedescendant')).toBe(false);
    expect(view.book.getAttribute('aria-invalid')).toBe('true');
    expect(
      document.getElementById(view.book.getAttribute('aria-describedby') ?? '')
        ?.textContent,
    ).toBe('책 이름을 더 입력하거나 목록에서 책을 선택하십시오.');
    expect(view.onSubmit).not.toHaveBeenCalled();
    await view.user.keyboard('{ArrowDown}{Tab}');
    expect(view.book.value).toBe('베드로전서');
    expect(document.activeElement).toBe(view.chapter);
  });

  it('lets Tab leave an empty 책 field, and keeps completing a partial book', async () => {
    const view = setup();
    view.book.focus();

    await view.user.tab();

    expect(document.activeElement).not.toBe(view.book);
    expect(view.chapter.disabled).toBe(true);
    expect(view.book.value).toBe('');
    expect(view.book.getAttribute('aria-invalid')).not.toBe('true');

    await view.user.tab({shift: true});
    await view.user.type(view.book, '베');
    await view.user.tab();
    expect(document.activeElement).toBe(view.book);
  });

  it('lets Tab cross an untouched form and Shift Tab return without requiring a passage', async () => {
    const view = setup();
    render(<button type="button">다음 패널</button>);
    view.book.focus();

    for (const field of [view.chapter, view.start, view.end]) {
      expect(field.disabled).toBe(true);
    }
    await view.user.tab();
    expect(document.activeElement).toBe(
      screen.getByRole('button', {name: '다음 패널'}),
    );
    await view.user.tab({shift: true});
    expect(document.activeElement).toBe(view.book);
    expect(view.book.getAttribute('aria-invalid')).not.toBe('true');
    expect(view.onSubmit).not.toHaveBeenCalled();
    expect(view.onPreview).not.toHaveBeenCalled();
  });

  it('lets Tab leave an empty 책 field after an arrow key that points at nothing', async () => {
    const view = setup();
    view.book.focus();

    await view.user.keyboard('{ArrowDown}{Tab}');

    expect(view.book.value).toBe('');
    expect(document.activeElement).not.toBe(view.book);
    expect(view.chapter.disabled).toBe(true);
  });

  it('starts without a highlight and blocks ambiguous Tab until an arrow selects a book', async () => {
    const view = setup();
    await view.user.type(view.book, '베');
    expect(screen.getAllByRole('option')).toHaveLength(3);
    expect(
      screen
        .getAllByRole('option')
        .every(row => row.getAttribute('aria-selected') === 'false'),
    ).toBe(true);
    await view.user.tab();
    expect(document.activeElement).toBe(view.book);
    expect(view.book.value).toBe('베');
    expect(view.book.getAttribute('aria-invalid')).toBe('true');
    await view.user.keyboard('{ArrowDown}{Tab}');
    expect(view.book.value).toBe('베드로전서');
    expect(document.activeElement).toBe(view.chapter);
    expect(view.onSubmit).not.toHaveBeenCalled();
  });

  it.each(['창', 'ckdtp', 'Genesis', '요'])(
    'completes exact or unique input %s synchronously and advances Tab',
    async input => {
      const view = setup();
      view.lookup.mockImplementation(() => new Promise(() => undefined));
      await view.user.type(view.book, input);
      await view.user.tab();
      expect(view.book.value).toBe(input === '요' ? '요한복음' : '창세기');
      expect(document.activeElement).toBe(view.chapter);
    },
  );

  it('completes a book typed with Korean input when Tab arrives during composition', async () => {
    const view = setup();
    view.lookup.mockImplementation(() => new Promise(() => undefined));
    await view.user.type(view.book, '합');
    expect(
      fireEvent.keyDown(view.book, {
        key: 'Process',
        code: 'Tab',
        isComposing: true,
      }),
    ).toBe(false);
    expect(document.activeElement).toBe(view.book);
    fireEvent.compositionEnd(view.book);
    await waitFor(() => expect(view.book.value).toBe('하박국'));
    await waitFor(() => expect(document.activeElement).toBe(view.chapter));
  });

  it('moves on once when the IME splits one Tab press into a composing and a plain keydown', async () => {
    const view = setup();
    await view.user.click(view.book);
    fireEvent.compositionStart(view.book);
    fireEvent.change(view.book, {target: {value: '요'}});
    fireEvent.keyDown(view.book, {
      key: 'Process',
      code: 'Tab',
      isComposing: true,
    });
    fireEvent.compositionEnd(view.book);
    expect(view.book.value).toBe('요한복음');
    expect(document.activeElement).toBe(view.chapter);
    await act(async () => undefined);
    expect(fireEvent.keyDown(view.chapter, {key: 'Tab', code: 'Tab'})).toBe(
      false,
    );
    expect(document.activeElement).toBe(view.chapter);
    expect(view.chapter.getAttribute('aria-invalid')).toBeNull();
    expect(bubble()).toBeUndefined();
    fireEvent.keyUp(view.chapter, {key: 'Tab', code: 'Tab'});
    expect(fireEvent.keyDown(view.chapter, {key: 'Tab', code: 'Tab'})).toBe(
      false,
    );
    expect(document.activeElement).toBe(view.chapter);
    expect(bubble()).toBe('1~21 중에서 입력하십시오.');
  });

  it('lists the books of the syllable being composed and keeps them over a half syllable', async () => {
    const view = setup();
    const options = () =>
      screen.getAllByRole('option').map(option => option.textContent);
    await view.user.click(view.book);
    fireEvent.compositionStart(view.book);
    fireEvent.change(view.book, {target: {value: 'ㅁ'}});
    expect(screen.getByRole('option', {name: '마태복음'})).toBeTruthy();
    fireEvent.change(view.book, {target: {value: '마'}});
    const atSyllable = options();
    expect(atSyllable).toHaveLength(4);
    fireEvent.change(view.book, {target: {value: '맡'}});
    expect(view.book.value).toBe('맡');
    expect(options()).toEqual(atSyllable);
    fireEvent.change(view.book, {target: {value: '마태'}});
    expect(screen.getAllByRole('option')).toHaveLength(1);
    expect(screen.getByRole('option', {name: '마태복음'})).toBeTruthy();
    fireEvent.compositionEnd(view.book);
    expect(screen.getAllByRole('option')).toHaveLength(1);
    expect(screen.getByRole('option', {name: '마태복음'})).toBeTruthy();
    expect(view.onPreview).not.toHaveBeenCalled();
    expect(view.onSubmit).not.toHaveBeenCalled();
  });

  it('lists books for a composing jamo and completes a Tab pressed during composition', async () => {
    const view = setup();
    await view.user.click(view.book);
    fireEvent.compositionStart(view.book);
    fireEvent.change(view.book, {target: {value: 'ㅎ'}});
    expect(view.book.value).toBe('ㅎ');
    expect(screen.getByRole('option', {name: '하박국'})).toBeTruthy();
    fireEvent.change(view.book, {target: {value: '합'}});
    expect(screen.getAllByRole('option')).toHaveLength(1);
    fireEvent.keyDown(view.book, {
      key: 'Process',
      code: 'Tab',
      isComposing: true,
    });
    fireEvent.compositionEnd(view.book);
    expect(view.book.value).toBe('하박국');
    expect(document.activeElement).toBe(view.chapter);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(view.onSubmit).not.toHaveBeenCalled();
  });

  it.each([
    ['창', '창세기'],
    ['마', '마태복음'],
    ['요', '요한복음'],
    ['시', '시편'],
  ])(
    'completes %s on a Tab right after composition ends and closes its list',
    async (value, book) => {
      const view = setup();
      await view.user.click(view.book);
      fireEvent.compositionStart(view.book);
      fireEvent.change(view.book, {target: {value}});
      expect(screen.getByRole('option', {name: book})).toBeTruthy();
      fireEvent.compositionEnd(view.book);
      expect(screen.getByRole('option', {name: book})).toBeTruthy();
      fireEvent.keyDown(view.book, {key: 'Tab', code: 'Tab'});
      expect(view.book.value).toBe(book);
      expect(document.activeElement).toBe(view.chapter);
      expect(screen.queryByRole('listbox')).toBeNull();
      expect(view.onPreview).not.toHaveBeenCalled();
      expect(view.onSubmit).not.toHaveBeenCalled();
    },
  );

  it('shows fresh choices when an immediate Tab cannot complete the IME commit', async () => {
    const view = setup();
    await view.user.click(view.book);
    fireEvent.compositionStart(view.book);
    fireEvent.change(view.book, {target: {value: '서'}});
    fireEvent.compositionEnd(view.book);
    expect(screen.getAllByRole('option').length).toBeGreaterThan(1);
    fireEvent.keyDown(view.book, {key: 'Tab', code: 'Tab'});
    expect(view.book.value).toBe('서');
    expect(document.activeElement).toBe(view.book);
    expect(screen.getAllByRole('option').length).toBeGreaterThan(1);
    expect(view.onSubmit).not.toHaveBeenCalled();
  });

  it('lists the matching quick books while erasing a whole address', async () => {
    const view = setup();
    view.rerender(<BibleReferenceForm {...view.props} keepInputOnSubmit />);
    await view.user.click(view.book);
    fireEvent.change(view.book, {target: {value: '창세기 1'}});
    expect(screen.queryByRole('listbox')).toBeNull();
    for (const value of ['창세기 ', '창세기', '창세', '창']) {
      fireEvent.input(view.book, {
        target: {value},
        inputType: 'deleteContentBackward',
      });
      expect(screen.getByRole('option', {name: '창세기'})).toBeTruthy();
      expect(document.activeElement).toBe(view.book);
    }
    fireEvent.input(view.book, {
      target: {value: ''},
      inputType: 'deleteContentBackward',
    });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(view.book);
  });

  it('keeps all matches beyond eight and lets a click complete a book and move to 장 without output', async () => {
    const view = setup();
    await view.user.type(view.book, '서');
    expect(screen.getByRole('listbox').hasAttribute('data-over-modal')).toBe(
      false,
    );
    expect(screen.getAllByRole('option').length).toBeGreaterThan(8);
    await view.user.click(screen.getByRole('option', {name: '요한일서'}));
    expect(view.book.value).toBe('요한일서');
    expect(document.activeElement).toBe(view.chapter);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(view.onSubmit).not.toHaveBeenCalled();
  });

  it('moves through valid fields, leaves Shift Tab and IME keys alone, and previews before output', async () => {
    const view = setup();
    await enterPassage(view);
    await waitFor(() => expect(view.onPreview).toHaveBeenCalled());
    await view.user.click(view.chapter);
    await view.user.tab();
    expect(document.activeElement).toBe(view.start);
    await view.user.tab();
    expect(document.activeElement).toBe(view.end);
    await view.user.tab({shift: true});
    expect(document.activeElement).toBe(view.start);
    expect(fireEvent.keyDown(view.start, {key: 'Tab', isComposing: true})).toBe(
      true,
    );
    fireEvent.keyDown(view.start, {key: 'Enter', isComposing: true});
    expect(view.onSubmit).not.toHaveBeenCalled();
    await view.user.keyboard('{Enter}');
    expect(view.onSubmit).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ref: '요한복음 3:16'}),
    );
    fireEvent.keyDown(view.end, {key: 'Enter', repeat: true});
    expect(view.onSubmit).toHaveBeenCalledOnce();
  });

  it.each([
    ['chapter', '22', '1~21 중에서 입력하십시오.'],
    ['chapter', '0', '1~21 중에서 입력하십시오.'],
    ['start', '37', '1~36 중에서 입력하십시오.'],
    ['end', '15', '16~36 중에서 입력하십시오.'],
  ] as const)(
    'blocks invalid %s %s and says why under it while it has focus',
    async (part, value, why) => {
      const view = setup();
      await enterPassage(view);
      await waitFor(() => expect(view.onPreview).toHaveBeenCalled());
      fireEvent.change(view[part], {target: {value}});
      await view.user.click(view[part]);
      await view.user.tab();
      expect(document.activeElement).toBe(view[part]);
      expect(view[part].getAttribute('aria-invalid')).toBe('true');
      const description = document.getElementById(
        view[part].getAttribute('aria-describedby') ?? '',
      );
      expect(description?.textContent).toBe(why);
      expect(bubble()).toBe(why);
      await view.user.keyboard('{Enter}');
      expect(view.onSubmit).not.toHaveBeenCalled();
    },
  );

  it('shows the reason under 장 at once as it is typed, and drops it once the chapter is right or focus leaves', async () => {
    const view = setup();
    await view.user.type(view.book, '요한복음');
    await view.user.click(view.chapter);
    await view.user.keyboard('2');
    expect(bubble()).toBeUndefined();
    await view.user.keyboard('2');
    expect(bubble()).toBe('1~21 중에서 입력하십시오.');
    await view.user.keyboard('{Backspace}');
    expect(bubble()).toBeUndefined();
    await view.user.keyboard('2');
    expect(bubble()).toBe('1~21 중에서 입력하십시오.');
    act(() => view.chapter.blur());
    expect(bubble()).toBeUndefined();
  });

  it('lets Shift Tab leave a blocked field and Esc return to 책 without the reason', async () => {
    const view = setup();
    await view.user.type(view.book, '요');
    await view.user.click(view.chapter);
    await view.user.tab();
    expect(document.activeElement).toBe(view.chapter);
    expect(view.chapter.getAttribute('aria-invalid')).toBe('true');
    await view.user.tab({shift: true});
    expect(document.activeElement).toBe(view.book);
    fireEvent.change(view.chapter, {target: {value: '3'}});
    await waitFor(() => expect(view.start.disabled).toBe(false));
    await view.user.click(view.start);
    await view.user.tab();
    expect(document.activeElement).toBe(view.start);
    expect(view.start.getAttribute('aria-invalid')).toBe('true');
    await view.user.keyboard('{Escape}');
    expect(document.activeElement).toBe(view.book);
    expect(view.start.getAttribute('aria-invalid')).toBeNull();
  });

  it('blocks Tab on an oversized end, clamps its lookup, and clears it when the start changes', async () => {
    const view = setup();
    await enterPassage(view, '99');
    await waitFor(() =>
      expect(view.onPreview).toHaveBeenLastCalledWith(
        expect.objectContaining({ref: '요한복음 3:16-36'}),
      ),
    );
    await view.user.click(view.end);
    await view.user.tab();
    expect(document.activeElement).toBe(view.end);
    await view.user.keyboard('{Enter}');
    expect(view.end.value).toBe('36');
    expect(view.onSubmit).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ref: '요한복음 3:16-36'}),
    );
    fireEvent.change(view.start, {target: {value: '17'}});
    expect(view.end.value).toBe('');
  });

  it('does not submit an old passage when returning to it during a new lookup', async () => {
    const view = setup();
    await enterPassage(view);
    await waitFor(() => expect(view.onPreview).toHaveBeenCalled());
    let finish: (reply: BibleLookupReply) => void = () => undefined;
    let finishReturn: (reply: BibleLookupReply) => void = () => undefined;
    view.lookup
      .mockImplementationOnce(
        () =>
          new Promise(resolve => {
            finish = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise(resolve => {
            finishReturn = resolve;
          }),
      );
    fireEvent.change(view.start, {target: {value: '17'}});
    await waitFor(() =>
      expect(view.lookup).toHaveBeenLastCalledWith(
        lookupRequest('요한복음 3:17'),
      ),
    );
    fireEvent.change(view.start, {target: {value: '16'}});
    fireEvent.keyDown(view.end, {key: 'Enter'});
    expect(view.onSubmit).not.toHaveBeenCalled();
    await act(async () =>
      finish(await formLookupReply(lookupRequest('요한복음 3:17'))),
    );
    await waitFor(() =>
      expect(view.lookup).toHaveBeenLastCalledWith(
        lookupRequest('요한복음 3:16'),
      ),
    );
    fireEvent.keyDown(view.end, {key: 'Enter'});
    expect(view.onSubmit).not.toHaveBeenCalled();
    await act(async () =>
      finishReturn(await formLookupReply(lookupRequest('요한복음 3:16'))),
    );
    await waitFor(() => expect(view.onPreview).toHaveBeenCalledTimes(2));
    expect(view.onSubmit).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ref: '요한복음 3:16'}),
    );
  });

  it('submits the final field when Enter immediately follows typing', async () => {
    const view = setup();
    await enterPassage(view);
    await waitFor(() => expect(view.end.disabled).toBe(false));
    act(() => {
      fireEvent.change(view.end, {target: {value: '18'}});
      fireEvent.keyDown(view.end, {key: 'Enter'});
    });
    await waitFor(() =>
      expect(view.onSubmit).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ref: '요한복음 3:16-18'}),
      ),
    );
  });

  it('shows an invalid end on immediate Enter without submitting', async () => {
    const view = setup();
    await enterPassage(view);
    await waitFor(() => expect(view.end.disabled).toBe(false));
    act(() => {
      fireEvent.change(view.end, {target: {value: '15'}});
      fireEvent.keyDown(view.end, {key: 'Enter'});
    });
    expect(view.end.getAttribute('aria-invalid')).toBe('true');
    expect(view.onSubmit).not.toHaveBeenCalled();
  });

  it('cancels a pending Enter when the reference is edited', async () => {
    const view = setup();
    await enterPassage(view);
    await waitFor(() => expect(view.onPreview).toHaveBeenCalled());
    let finish: (reply: BibleLookupReply) => void = () => undefined;
    view.lookup.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = resolve;
        }),
    );
    fireEvent.change(view.end, {target: {value: '18'}});
    fireEvent.keyDown(view.end, {key: 'Enter'});
    await waitFor(() =>
      expect(view.lookup).toHaveBeenLastCalledWith(
        lookupRequest('요한복음 3:16-18'),
      ),
    );
    fireEvent.change(view.end, {target: {value: '19'}});
    await act(async () =>
      finish(await formLookupReply(lookupRequest('요한복음 3:16-18'))),
    );
    await waitFor(() =>
      expect(view.onPreview).toHaveBeenLastCalledWith(
        expect.objectContaining({ref: '요한복음 3:16-19'}),
      ),
    );
    expect(view.onSubmit).not.toHaveBeenCalled();
  });

  it('keeps static bounds but does not use an old passage while a different translation is pending', async () => {
    const view = setup();
    await enterPassage(view);
    await waitFor(() => expect(view.onPreview).toHaveBeenCalled());
    let finish: (reply: BibleLookupReply) => void = () => undefined;
    view.lookup.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = resolve;
        }),
    );
    const other = lookupRequest('요한복음', 'other');
    view.rerender(
      <BibleReferenceForm {...view.props} translation={other.translation} />,
    );
    expect(view.start.value).toBe('16');
    expect(view.start.disabled).toBe(false);
    expect(view.end.disabled).toBe(false);
    fireEvent.keyDown(view.end, {key: 'Enter'});
    expect(view.onSubmit).not.toHaveBeenCalled();
    await act(async () => finish(await formLookupReply(other)));
    await waitFor(() =>
      expect(view.onPreview).toHaveBeenLastCalledWith(
        expect.objectContaining({translation: other.translation}),
      ),
    );
    expect(view.start.disabled).toBe(false);
    expect(view.end.disabled).toBe(false);
    await waitFor(() =>
      expect(view.onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({translation: other.translation}),
      ),
    );
    view.onSubmit.mockClear();
    view.rerender(
      <BibleReferenceForm {...view.props} translation={undefined} />,
    );
    expect(view.book.disabled).toBe(true);
    expect(view.end.disabled).toBe(true);
    fireEvent.keyDown(view.end, {key: 'Enter'});
    expect(view.onSubmit).not.toHaveBeenCalled();
  });

  it('logs transport errors and ignores a reply after unmount', async () => {
    const view = setup();
    const error = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    view.lookup.mockRejectedValueOnce(new Error('Invented failure'));
    fireEvent.change(view.book, {target: {value: '요'}});
    await waitFor(() => expect(error).toHaveBeenCalled());
    let finish: (reply: BibleLookupReply) => void = () => undefined;
    view.lookup.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = resolve;
        }),
    );
    fireEvent.change(view.book, {target: {value: '창'}});
    view.unmount();
    await act(async () =>
      finish(await formLookupReply(lookupRequest('창세기'))),
    );
    expect(view.onPreview).not.toHaveBeenCalled();
  });
});

describe('Bible reference form readiness', () => {
  function ready(view: ReturnType<typeof setup>) {
    const onReady = vi.fn<(passage: BibleLookupPassage | null) => void>();
    view.rerender(<BibleReferenceForm {...view.props} onReady={onReady} />);
    return onReady;
  }

  it('clears the ready passage when a new book replaces a valid one', async () => {
    const view = setup();
    const onReady = ready(view);
    view.lookup.mockImplementation(request => formLookupReply(request, [43]));
    await enterPassage(view);
    await waitFor(() => expect(onReady.mock.lastCall?.[0]).toBeTruthy());

    await view.user.clear(view.book);
    await view.user.type(view.book, '베');
    await view.user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{Tab}');

    expect(view.book.getAttribute('aria-invalid')).toBeNull();
    expect(view.book.value).toBe('에베소서');
    await waitFor(() => expect(onReady).toHaveBeenLastCalledWith(null));
  });

  it.each([
    ['장', '22'],
    ['시작절', '37'],
    ['끝절', '15'],
  ] as const)(
    'reports no ready passage for an invalid %s',
    async (label, value) => {
      const view = setup();
      const onReady = ready(view);
      await enterPassage(view);
      await waitFor(() => expect(onReady.mock.lastCall?.[0]).toBeTruthy());

      fireEvent.change(screen.getByRole('textbox', {name: label}), {
        target: {value},
      });

      await waitFor(() => expect(onReady).toHaveBeenLastCalledWith(null));
    },
  );
});

describe('Bible reference suggestions in a dialog', () => {
  it('lifts its suggestions over the dialog and takes a pointer choice', async () => {
    const user = userEvent.setup();
    render(
      <Dialog
        title="성경 구절"
        size="s"
        onCancel={vi.fn()}
        primary={{label: '추가', onSelect: vi.fn()}}
      >
        <BibleReferenceForm
          api={{lookup: vi.fn(formLookupReply)}}
          translation={lookupRequest().translation}
          onPreview={vi.fn()}
          onSubmit={vi.fn()}
        />
      </Dialog>,
    );
    const book = screen.getByRole<HTMLInputElement>('combobox', {name: '책'});

    await user.type(book, '요');
    const list = screen.getByRole('listbox', {name: '성경 구절 추천'});
    expect(list.hasAttribute('data-over-modal')).toBe(true);
    expect(list.closest('[inert]')).toBeNull();
    await user.click(within(list).getByRole('option', {name: '요한복음'}));

    expect(book.value).toBe('요한복음');
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});

it.each(['book', 'chapter', 'start', 'end'] as const)(
  'submits the typed passage from %s without advancing focus',
  async part => {
    const view = setup();
    await enterPassage(view, '18');
    await waitFor(() => expect(view.onPreview).toHaveBeenCalled());
    view[part].focus();
    fireEvent.keyDown(view[part], {key: 'Enter', code: 'Enter'});
    await waitFor(() => expect(view.onSubmit).toHaveBeenCalledOnce());
    expect(view.onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ref: '요한복음 3:16-18'}),
    );
    expect(document.activeElement).toBe(view[part]);
  },
);
