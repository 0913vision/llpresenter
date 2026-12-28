import {useRef} from 'react';
import {render} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {useReflow} from '@renderer/ui/panels/useReflow';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(HTMLElement.prototype, 'animate');
});

function Rows({ids, scope = 'one'}: {ids: string[]; scope?: string}) {
  const root = useRef<HTMLDivElement>(null);
  useReflow(root, {
    ids,
    selector: '[data-id]',
    attribute: 'data-id',
    scope,
  });
  return (
    <div ref={root}>
      {ids.map(id => (
        <div key={id} data-id={id}>
          {id}
        </div>
      ))}
    </div>
  );
}

function setup() {
  const motion = {matches: false};
  vi.stubGlobal('matchMedia', () => motion);
  const calls: string[] = [];
  const animate = vi.fn(function (this: HTMLElement) {
    const id = this.textContent;
    calls.push(`animate ${id}`);
    const animation = {
      playState: 'running',
      cancel: vi.fn(() => {
        calls.push(`cancel ${id}`);
        animation.playState = 'idle';
      }),
    };
    return animation;
  });
  Object.defineProperty(HTMLElement.prototype, 'animate', {
    configurable: true,
    value: animate,
  });
  const scroll = vi
    .spyOn(Element.prototype, 'scrollTop', 'get')
    .mockReturnValue(10);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: HTMLElement) {
      calls.push(`measure ${this.textContent}`);
      const index = [...(this.parentElement?.children ?? [])].indexOf(this);
      return {
        left: 0,
        top: index * 100,
        right: 100,
        bottom: index * 100 + 100,
        width: 100,
        height: 100,
        x: 0,
        y: index * 100,
        toJSON: () => ({}),
      };
    },
  );
  const view = render(<Rows ids={['a', 'b', 'c']} />);
  calls.length = 0;
  scroll.mockClear();
  return {view, calls, animate, motion, scroll};
}

it('animates reordered rows and respects reduced motion', () => {
  const {view, calls, animate, motion, scroll} = setup();
  view.rerender(<Rows ids={['a', 'c', 'b']} />);
  expect(calls).toEqual([
    'measure a',
    'measure c',
    'measure b',
    'animate c',
    'animate b',
  ]);
  expect(scroll.mock.contexts).toEqual([
    view.container.firstElementChild,
    view.container,
    document.body,
    document.documentElement,
  ]);
  expect(animate).toHaveBeenCalledTimes(2);
  expect(animate).toHaveBeenCalledWith(
    [{transform: 'translate(0px, 100px)'}, {transform: 'translate(0, 0)'}],
    expect.objectContaining({
      duration: 250,
      easing: 'cubic-bezier(0, 0, 0, 1)',
    }),
  );
  animate.mockClear();
  view.rerender(<Rows ids={['a', 'c', 'b']} />);
  expect(animate).not.toHaveBeenCalled();
  motion.matches = true;
  view.rerender(<Rows ids={['a', 'b', 'c']} />);
  expect(animate).not.toHaveBeenCalled();
  expect(calls).toContain('cancel b');
});

it('samples both running glides before cancelling and starts from the shown positions', () => {
  const {view, calls, animate} = setup();
  view.rerender(<Rows ids={['a', 'c', 'b']} />);
  view.rerender(<Rows ids={['a', 'c', 'b']} />);
  vi.stubGlobal(
    'DOMMatrixReadOnly',
    class {
      readonly m41 = 0;
      readonly m42: number;
      constructor(transform: string) {
        this.m42 = Number(transform.split(', ').at(-1)?.replace(')', ''));
      }
    },
  );
  vi.spyOn(window, 'getComputedStyle').mockImplementation(element => {
    calls.push(`sample ${element.textContent}`);
    const style = document.createElement('div').style;
    const offset = element.textContent === 'b' ? -40 : 40;
    style.transform = `matrix(1, 0, 0, 1, 0, ${offset})`;
    return style;
  });
  calls.length = 0;
  animate.mockClear();
  view.rerender(<Rows ids={['a', 'b', 'c']} />);
  expect(calls).toEqual([
    'sample b',
    'sample c',
    'cancel b',
    'cancel c',
    'measure a',
    'measure b',
    'measure c',
    'animate b',
    'animate c',
  ]);
  expect(animate).toHaveBeenNthCalledWith(
    1,
    [{transform: 'translate(0px, 60px)'}, {transform: 'translate(0, 0)'}],
    expect.anything(),
  );
  expect(animate).toHaveBeenNthCalledWith(
    2,
    [{transform: 'translate(0px, -60px)'}, {transform: 'translate(0, 0)'}],
    expect.anything(),
  );
});

it('cancels on a scope change and uses the new positions for the next edit', () => {
  const {view, calls, animate} = setup();
  view.rerender(<Rows ids={['a', 'c', 'b']} />);
  calls.length = 0;
  animate.mockClear();
  view.rerender(<Rows scope="two" ids={['a', 'b', 'c']} />);
  expect(calls).toEqual([
    'cancel b',
    'cancel c',
    'measure a',
    'measure b',
    'measure c',
  ]);
  expect(animate).not.toHaveBeenCalled();
  view.rerender(<Rows scope="two" ids={['a', 'c', 'b']} />);
  expect(animate).toHaveBeenCalledTimes(2);
});
