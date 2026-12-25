import {fireEvent, render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {useState, type JSX} from 'react';
import {afterEach, beforeAll, describe, expect, it, vi} from 'vitest';
import {SelectMenu, type SelectOption} from '@renderer/ui/choices/SelectMenu';

beforeAll(() => {
  Element.prototype.scrollIntoView = () => undefined;
});

type Interval = 'one' | 'five' | 'off';

const intervals: ReadonlyArray<SelectOption<Interval>> = [
  {value: 'one', label: '1분마다'},
  {value: 'five', label: '5분마다'},
  {value: 'off', label: '끄기', disabled: true, title: '사용 불가'},
];

function Autosave({
  onChange = () => {},
}: {
  readonly onChange?: (value: Interval) => void;
}): JSX.Element {
  const [value, setValue] = useState<Interval>('one');
  return (
    <SelectMenu
      aria-label="자동 백업"
      options={intervals}
      value={value}
      onChange={next => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

function trigger(): HTMLElement {
  return screen.getByRole('button', {name: '자동 백업'});
}

describe('SelectMenu', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([
    {top: 111, direction: 'below', y: 141, limit: 151},
    {top: 132, direction: 'below', y: 162, limit: 130},
    {top: 140, direction: 'above', y: 50, limit: 132},
    {top: 200, direction: 'above', y: 110, limit: 192},
    {top: 10, direction: 'below', y: 40, limit: 252},
  ])(
    'joins the box $direction at $top and limits the list to the available space',
    async ({top, direction, y, limit}) => {
      vi.stubGlobal('innerHeight', 300);
      vi.stubGlobal('innerWidth', 400);
      render(<Autosave />);
      vi.spyOn(trigger(), 'getBoundingClientRect').mockReturnValue(
        new DOMRect(230, top, 110, 30),
      );
      const measure = HTMLElement.prototype.getBoundingClientRect;
      vi.spyOn(
        HTMLElement.prototype,
        'getBoundingClientRect',
      ).mockImplementation(function (this: HTMLElement) {
        if (this.getAttribute('role') === 'menu') {
          return new DOMRect(0, 0, 170, 90);
        }
        return measure.call(this);
      });
      await userEvent.click(trigger());
      const list = screen.getByRole('menu');
      expect(list.style.left).toBe('230px');
      expect(list.style.top).toBe(`${y}px`);
      expect(list.style.minWidth).toBe('110px');
      expect(list.style.maxWidth).toBe('170px');
      expect(list.style.maxHeight).toBe(`${limit}px`);
      expect(list.dataset.selectDirection).toBe(direction);
      expect(trigger().dataset.selectDirection).toBe(direction);
      expect(trigger().hasAttribute('data-select-list')).toBe(true);
      expect(list.hasAttribute('data-select-list')).toBe(true);
    },
  );

  it.each(['{ArrowDown}', '{ArrowUp}', '{Enter}', ' '])(
    'opens with %s on the current choice and moves from it',
    async key => {
      render(
        <SelectMenu
          aria-label="Interval"
          options={intervals}
          value="five"
          onChange={() => {}}
        />,
      );
      await userEvent.tab();
      await userEvent.keyboard(key);
      expect(
        screen.getByRole('menuitemradio', {name: '5분마다'}).dataset.pointed,
      ).toBe('true');
      await userEvent.keyboard('{ArrowUp}');
      expect(
        screen.getByRole('menuitemradio', {name: '1분마다'}).dataset.pointed,
      ).toBe('true');
    },
  );

  it.each([
    ['{ArrowDown}', '끄기'],
    ['{ArrowUp}', '1분마다'],
  ])(
    'starts %s from the current choice after a mouse click',
    async (key, name) => {
      render(
        <SelectMenu
          aria-label="Interval"
          options={intervals}
          value="five"
          onChange={() => {}}
        />,
      );
      await userEvent.click(screen.getByRole('button'));
      expect(
        screen.getByRole('menu').querySelector('[data-pointed="true"]'),
      ).toBeNull();
      await userEvent.keyboard(key);
      expect(screen.getByRole('menuitemradio', {name}).dataset.pointed).toBe(
        'true',
      );
    },
  );

  it.each([
    ['{ArrowDown}', '1분마다'],
    ['{ArrowUp}', '끄기'],
  ])(
    'opens with %s at the appropriate end without a choice',
    async (key, name) => {
      render(
        <SelectMenu
          aria-label="Interval"
          options={intervals}
          value={undefined}
          onChange={() => {}}
        />,
      );
      await userEvent.tab();
      await userEvent.keyboard(key);
      expect(screen.getByRole('menuitemradio', {name}).dataset.pointed).toBe(
        'true',
      );
    },
  );

  it('caps the list at ten rows and centers the current choice once', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockReturnValue(312);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(26);
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(260);
    render(
      <SelectMenu
        aria-label="Options"
        options={Array.from({length: 20}, (_, index) => ({
          value: String(index),
          label: String(index),
        }))}
        value="12"
        onChange={() => {}}
      />,
    );
    const button = screen.getByRole('button');
    vi.spyOn(button, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(20, 30, 150, 26),
    );
    button.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(
      screen.getByRole('menuitemradio', {name: '12'}).dataset.pointed,
    ).toBe('true');
    expect(screen.getByRole('menu').style.maxHeight).toBe('261px');
    const list = screen.getByRole('menuitemradio', {name: '12'}).parentElement;
    if (!list) throw Error('Missing scrolling list');
    expect(list.scrollTop).toBe(195);
    list.scrollTop = 240;
    await userEvent.keyboard('{End}');
    expect(list.scrollTop).toBe(240);
  });

  it('keeps the choice marked as the pointer and keyboard move between rows', async () => {
    const onChange = vi.fn();
    render(<Autosave onChange={onChange} />);
    await userEvent.click(trigger());
    const first = screen.getByRole('menuitemradio', {checked: true});
    const second = screen.getAllByRole('menuitemradio', {checked: false})[0];
    if (!second) throw Error('Missing next choice');
    fireEvent.pointerMove(second);
    expect(first.getAttribute('aria-checked')).toBe('true');
    expect(second.dataset.pointed).toBe('true');
    await userEvent.keyboard('{Home}');
    expect(first.dataset.pointed).toBe('true');
    expect(second.dataset.pointed).toBe('false');
    await userEvent.keyboard('{ArrowDown}{Enter}');
    expect(onChange).toHaveBeenCalledWith('five');
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
  });

  it('closes when the open trigger is clicked through the menu catcher', async () => {
    render(<Autosave />);
    vi.spyOn(trigger(), 'getBoundingClientRect').mockReturnValue({
      x: 10,
      y: 10,
      left: 10,
      top: 10,
      right: 110,
      bottom: 40,
      width: 100,
      height: 30,
      toJSON: () => ({}),
    });
    await userEvent.click(trigger());
    const menu = screen.getByRole('menu');
    const catcher = menu.previousElementSibling;
    if (catcher === null) throw Error('Missing menu catcher');
    fireEvent.pointerDown(catcher, {clientX: 50, clientY: 20});
    fireEvent.click(catcher, {clientX: 50, clientY: 20});
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
  });
  it('marks the current choice and opens the joined list', async () => {
    render(<Autosave />);
    await userEvent.click(trigger());
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('menu', {name: '자동 백업'})).toBeDefined();
    expect(
      screen
        .getByRole('menuitemradio', {name: '1분마다'})
        .getAttribute('aria-checked'),
    ).toBe('true');
  });

  it('chooses, closes, and gives focus back to the button', async () => {
    const onChange = vi.fn();
    render(<Autosave onChange={onChange} />);
    await userEvent.click(trigger());
    await userEvent.click(screen.getByRole('menuitemradio', {name: '5분마다'}));
    expect(onChange).toHaveBeenCalledWith('five');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger().textContent).toBe('5분마다');
    expect(document.activeElement).toBe(trigger());
  });

  it('opens with the down arrow and closes with Esc without choosing', async () => {
    const onChange = vi.fn();
    render(<Autosave onChange={onChange} />);
    await userEvent.tab();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menu')).toBeDefined();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(trigger());
  });

  it('runs a command below the choices without choosing', async () => {
    const onChange = vi.fn();
    const onSelect = vi.fn();
    render(
      <SelectMenu
        aria-label="구성"
        options={intervals}
        value="one"
        onChange={onChange}
        actions={[{id: 'new', label: '새 구성', icon: 'plus', onSelect}]}
      />,
    );
    await userEvent.click(screen.getByRole('button', {name: '구성'}));
    const menu = screen.getByRole('menu', {name: '구성'});
    expect(menu.querySelectorAll('[role="separator"]')).toHaveLength(1);
    const command = screen.getByRole('menuitem', {name: '새 구성'});
    expect(command.getAttribute('aria-checked')).toBeNull();
    await userEvent.click(command);
    expect(onSelect).toHaveBeenCalledOnce();
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('writes 없음 when nothing is chosen', () => {
    render(
      <SelectMenu
        aria-label="시작할 때"
        options={intervals}
        value={undefined}
        onChange={() => {}}
      />,
    );
    expect(screen.getByRole('button', {name: '시작할 때'}).textContent).toBe(
      '없음',
    );
  });
});
