import {fireEvent, render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {useState, type JSX} from 'react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {TextArea} from '@renderer/ui/fields/TextArea';
import {TextField, type TextFieldProps} from '@renderer/ui/fields/TextField';
import {
  hoverForTooltip,
  resetTooltips,
} from '@fixtures/renderer/ui/tooltipTesting';

afterEach(resetTooltips);

type FieldOverrides = Omit<TextFieldProps, 'value' | 'onChange'>;

function Search({
  initial = '',
  onChange = () => {},
  ...props
}: FieldOverrides & {
  readonly initial?: string;
  readonly onChange?: (value: string) => void;
}): JSX.Element {
  const [value, setValue] = useState(initial);
  return (
    <TextField
      aria-label="라이브러리 검색"
      icon="search"
      clearable
      {...props}
      value={value}
      onChange={next => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

function searchBox(): HTMLInputElement {
  const input = screen.getByRole('textbox', {name: '라이브러리 검색'});
  if (!(input instanceof HTMLInputElement)) throw new Error('No input');
  return input;
}

describe('TextField', () => {
  it('reports every keystroke', async () => {
    const onChange = vi.fn();
    render(<Search onChange={onChange} />);
    await userEvent.type(searchBox(), '주님');
    expect(onChange).toHaveBeenLastCalledWith('주님');
    expect(searchBox().value).toBe('주님');
  });

  it('focuses the input on a press anywhere in the field', async () => {
    const {container} = render(<Search />);
    const icon = container.querySelector('[aria-hidden="true"]');
    if (icon === null) throw new Error('No icon');
    await userEvent.click(icon);
    expect(document.activeElement).toBe(searchBox());
  });

  it('shows the clear-text button only while there is a value', async () => {
    render(<Search />);
    expect(screen.queryByRole('button', {name: '검색어 지우기'})).toBeNull();
    await userEvent.type(searchBox(), '은혜');
    const clear = screen.getByRole('button', {name: '검색어 지우기'});
    expect(clear.tabIndex).toBe(-1);
    await userEvent.click(clear);
    expect(searchBox().value).toBe('');
    expect(document.activeElement).toBe(searchBox());
  });

  it('clears the value with Esc, then releases focus', async () => {
    const onOuterKey = vi.fn();
    render(
      <div
        onKeyDown={event => {
          onOuterKey(event.key);
        }}
      >
        <Search initial="은혜" />
      </div>,
    );
    await userEvent.click(searchBox());
    await userEvent.keyboard('{Escape}');
    expect(searchBox().value).toBe('');
    expect(document.activeElement).toBe(searchBox());
    expect(onOuterKey).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');
    expect(document.activeElement).not.toBe(searchBox());
  });

  it('leaves Esc on an empty search to the dialog around it, keeping focus', async () => {
    const onKey = vi.fn();
    render(
      <div
        role="dialog"
        aria-label="찾기"
        onKeyDown={event => {
          onKey(event.key, event.defaultPrevented);
        }}
      >
        <Search initial="" />
      </div>,
    );
    await userEvent.click(searchBox());
    await userEvent.keyboard('{Escape}');
    expect(document.activeElement).toBe(searchBox());
    expect(onKey).toHaveBeenCalledWith('Escape', false);
  });

  it('can leave Esc to its container while retaining the clear button', async () => {
    const onKey = vi.fn();
    render(
      <div
        onKeyDown={event => {
          onKey(event.key, event.defaultPrevented);
        }}
      >
        <Search initial="은혜" escapeClears={false} />
      </div>,
    );
    await userEvent.click(searchBox());
    await userEvent.keyboard('{Escape}');
    expect(searchBox().value).toBe('은혜');
    expect(onKey).toHaveBeenCalledWith('Escape', false);
    await userEvent.click(screen.getByRole('button', {name: '검색어 지우기'}));
    expect(searchBox().value).toBe('');
  });

  it('passes modified Escape without clearing search', () => {
    render(<Search initial="은혜" />);
    const field = searchBox();
    const keys = vi.fn();
    window.addEventListener('keydown', keys);
    for (const modifier of ['ctrlKey', 'altKey', 'metaKey', 'shiftKey']) {
      expect(fireEvent.keyDown(field, {key: 'Escape', [modifier]: true})).toBe(
        true,
      );
    }
    window.removeEventListener('keydown', keys);
    expect(keys).toHaveBeenCalledTimes(4);
    expect(field.value).toBe('은혜');
  });

  it('leaves Esc to the IME while Korean input is composed', async () => {
    render(<Search initial="은혜" />);
    fireEvent.keyDown(searchBox(), {key: 'Escape', isComposing: true});
    expect(searchBox().value).toBe('은혜');
  });

  it('leaves Esc alone when it is not a search field', async () => {
    const onChange = vi.fn();
    render(
      <TextField aria-label="이름" value="주일 예배" onChange={onChange} />,
    );
    await userEvent.click(screen.getByRole('textbox'));
    await userEvent.keyboard('{Escape}');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('marks an invalid value and gives the reason as its description', async () => {
    render(
      <TextField
        variant="title"
        aria-label="곡 제목"
        value="만복의 근원 하나님"
        onChange={() => {}}
        invalid
        invalidReason="라이브러리에 같은 제목의 곡이 있습니다."
      />,
    );
    const input = screen.getByRole('textbox', {name: '곡 제목'});
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).not.toBeNull();
    expect(
      screen.getByRole('textbox', {
        description: '라이브러리에 같은 제목의 곡이 있습니다.',
      }),
    ).toBe(input);
    expect((await hoverForTooltip(input))?.textContent).toBe(
      '라이브러리에 같은 제목의 곡이 있습니다.',
    );
  });

  it('keeps the caller description and drops the reason once valid', () => {
    const {rerender} = render(
      <TextField
        aria-label="제목"
        aria-describedby="hint"
        value=""
        onChange={() => {}}
        invalid
        invalidReason="이유"
      />,
    );
    const input = screen.getByRole('textbox');
    expect(input.getAttribute('aria-describedby')).toMatch(/^hint \S+$/);
    rerender(
      <TextField
        aria-label="제목"
        aria-describedby="hint"
        value=""
        onChange={() => {}}
        invalidReason="이유"
      />,
    );
    expect(input.getAttribute('aria-describedby')).toBe('hint');
    expect(input.hasAttribute('aria-invalid')).toBe(false);
  });

  it('has no clear-text button while disabled', () => {
    render(<Search initial="은혜" disabled title="이유" />);
    expect(searchBox().disabled).toBe(true);
    expect(screen.queryByRole('button', {name: '검색어 지우기'})).toBeNull();
  });

  it('keeps a read-only search value on Esc', async () => {
    const onChange = vi.fn();
    render(
      <TextField
        aria-label="폴더"
        icon="search"
        clearable
        readOnly
        value="D:/예배 자료"
        onChange={onChange}
      />,
    );
    await userEvent.click(screen.getByRole('textbox', {name: '폴더'}));
    await userEvent.keyboard('{Escape}');
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', {name: '검색어 지우기'})).toBeNull();
  });
});

describe('TextArea', () => {
  it('starts sizing from the content height when no height was remembered', () => {
    const viewport = vi
      .spyOn(document.documentElement, 'clientHeight', 'get')
      .mockReturnValue(400);
    try {
      const onResize = vi.fn();
      render(
        <TextArea
          aria-label="메모"
          value="첫 줄"
          onChange={() => {}}
          resize={{height: undefined, label: '높이 조절', onChange: onResize}}
        />,
      );
      const box = screen.getByRole('textbox', {name: '메모'});
      vi.spyOn(box, 'getBoundingClientRect').mockReturnValue(
        new DOMRect(0, 0, 300, 156),
      );
      const grip = screen.getByRole('button', {name: '높이 조절'});
      fireEvent.keyDown(grip, {key: 'Enter'});
      expect(onResize).not.toHaveBeenCalled();
      fireEvent.keyDown(grip, {key: 'ArrowDown'});
      expect(onResize).toHaveBeenLastCalledWith(172);
      fireEvent.keyDown(grip, {key: 'ArrowUp'});
      expect(onResize).toHaveBeenLastCalledWith(140);
      fireEvent.doubleClick(grip);
      expect(onResize).toHaveBeenLastCalledWith(72);
    } finally {
      viewport.mockRestore();
    }
  });

  it('reports typed text, line breaks included', async () => {
    const onChange = vi.fn();
    function Notes(): JSX.Element {
      const [value, setValue] = useState('');
      return (
        <TextArea
          aria-label="메모"
          value={value}
          onChange={next => {
            setValue(next);
            onChange(next);
          }}
        />
      );
    }
    render(<Notes />);
    await userEvent.type(
      screen.getByRole('textbox', {name: '메모'}),
      '첫 줄{Enter}둘',
    );
    expect(onChange).toHaveBeenLastCalledWith('첫 줄\n둘');
  });

  it('marks an invalid value with its reason', () => {
    render(
      <TextArea
        aria-label="메모"
        value=""
        onChange={() => {}}
        invalid
        invalidReason="너무 깁니다"
      />,
    );
    expect(
      screen.getByRole('textbox', {name: '메모', description: '너무 깁니다'}),
    ).toBeDefined();
  });
});

describe('TextField typed text', () => {
  it('keeps what was just typed when a render with the older value lands before its change is heard', () => {
    const onChange = vi.fn();
    const {rerender} = render(
      <TextField aria-label="책" value="창세" onChange={onChange} />,
    );
    const input = screen.getByRole('textbox', {name: '책'});
    if (!(input instanceof HTMLInputElement)) throw new Error('no input');
    // NOTE(0913vision): The browser has put 기 in; another update re-renders
    // the field with the value from before it (PROBE42, a slow PC).
    input.value = '창세기';
    rerender(<TextField aria-label="책" value="창세" onChange={onChange} />);
    expect(input.value).toBe('창세기');
  });

  it('still shows a value its owner sets, and puts back a change its owner refused', () => {
    const {rerender} = render(
      <TextField aria-label="장" value="12" onChange={() => undefined} />,
    );
    const input = screen.getByRole('textbox', {name: '장'});
    if (!(input instanceof HTMLInputElement)) throw new Error('no input');
    fireEvent.change(input, {target: {value: '12a'}});
    rerender(
      <TextField aria-label="장" value="12" onChange={() => undefined} />,
    );
    expect(input.value).toBe('12');
    rerender(
      <TextField aria-label="장" value="3" onChange={() => undefined} />,
    );
    expect(input.value).toBe('3');
  });
});

describe('TextArea typed text', () => {
  it('keeps what was just typed when a render with the older value lands before its change is heard', () => {
    const onChange = vi.fn();
    const {rerender} = render(
      <TextArea aria-label="메모" value="날마다" onChange={onChange} />,
    );
    const box = screen.getByRole('textbox', {name: '메모'});
    if (!(box instanceof HTMLTextAreaElement)) throw new Error('no box');
    box.value = '날마다 숨';
    rerender(<TextArea aria-label="메모" value="날마다" onChange={onChange} />);
    expect(box.value).toBe('날마다 숨');
    rerender(<TextArea aria-label="메모" value="" onChange={onChange} />);
    expect(box.value).toBe('');
  });
});
