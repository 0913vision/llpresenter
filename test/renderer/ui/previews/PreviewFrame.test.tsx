import {fireEvent, render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {useEffect, useState, type JSX, type ReactNode} from 'react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {
  PreviewFrame,
  previewReason,
  smallPreviewName,
  type PreviewScreen,
} from '@renderer/ui/previews/PreviewFrame';
import {
  hoverForTooltip,
  resetTooltips,
} from '@fixtures/renderer/ui/tooltipTesting';

afterEach(resetTooltips);

type ScreenName = 'main' | 'stage' | 'broadcast';

const main: PreviewScreen<ScreenName> = {
  id: 'main',
  name: '회중 화면',
  target: {kind: 'display', label: '모니터 2'},
  status: {kind: 'on'},
};
const stage: PreviewScreen<ScreenName> = {
  id: 'stage',
  name: '무대 화면',
  target: {kind: 'display', label: '모니터 3'},
  status: {
    kind: 'warning',
    reason: '모니터 3 연결 끊김',
    detail: '창으로 표시 중',
  },
};
const broadcast: PreviewScreen<ScreenName> = {
  id: 'broadcast',
  name: '방송 화면',
  target: {kind: 'ndi', label: 'NDI'},
  status: {kind: 'off'},
  chroma: true,
};
const screens = [main, stage, broadcast];

function Preview({
  sizing = 'fill',
  tiles = true,
  onBigChange = () => {},
  renderScreen = shown => <span>{`${shown.name} 출력`}</span>,
}: {
  readonly sizing?: 'fill' | 'content';
  readonly tiles?: boolean;
  readonly onBigChange?: (id: ScreenName) => void;
  readonly renderScreen?: (shown: PreviewScreen<ScreenName>) => ReactNode;
}): JSX.Element {
  const [big, setBig] = useState<ScreenName>('main');
  return (
    <PreviewFrame
      sizing={sizing}
      tiles={tiles}
      screens={screens}
      big={big}
      onBigChange={id => {
        setBig(id);
        onBigChange(id);
      }}
      renderScreen={renderScreen}
    />
  );
}

function smallNames(): Array<string | null> {
  return screen
    .getAllByRole('button')
    .map(button => button.getAttribute('aria-label'));
}

describe('PreviewFrame', () => {
  it('keeps each output shape when a different screen becomes large', () => {
    const {container} = render(
      <PreviewFrame
        sizing="content"
        screens={[main, {...stage, pictureSize: {width: 1024, height: 768}}]}
        big="stage"
        onBigChange={vi.fn()}
        renderScreen={() => null}
      />,
    );
    const large = container.querySelector<HTMLElement>('[data-role="large"]');
    const small = container.querySelector<HTMLElement>('[data-role="small"]');
    expect(Number(large?.style.getPropertyValue('--preview-aspect'))).toBe(
      4 / 3,
    );
    expect(Number(small?.style.getPropertyValue('--preview-aspect'))).toBe(
      16 / 9,
    );
  });

  it('hides a partial row and reveals the same picture when it fits', () => {
    type Notify = (entries: ReadonlyArray<{intersectionRatio: number}>) => void;
    const callbacks = new Map<Element, Notify>();
    class MockObserver {
      constructor(readonly callback: Notify) {}
      observe(element: Element) {
        callbacks.set(element, this.callback);
      }
      disconnect() {}
    }
    vi.stubGlobal('IntersectionObserver', MockObserver);
    try {
      const {container} = render(<Preview sizing="content" />);
      const cell = container.querySelector('[data-role="small"]');
      if (!cell) throw Error('Missing tile');
      const picture = cell.querySelector('[data-preview-picture]');
      const notify = callbacks.get(cell);
      if (!notify) throw Error('Missing observer');
      notify([{intersectionRatio: 0.5}]);
      expect(cell.hasAttribute('data-partial')).toBe(true);
      notify([{intersectionRatio: 1}]);
      expect(cell.hasAttribute('data-partial')).toBe(false);
      expect(cell.querySelector('[data-preview-picture]')).toBe(picture);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([1, 2, 3])(
    'gives %i small previews equal flexible columns',
    count => {
      const others = Array.from({length: count}, (_, index) => ({
        id: `other-${index}`,
        name: `Other ${index}`,
        status: {kind: 'on' as const},
      }));
      const {container} = render(
        <PreviewFrame
          screens={[main, ...others]}
          big="main"
          sizing="content"
          onBigChange={() => {}}
          renderScreen={() => null}
        />,
      );
      const large = container.querySelector<HTMLElement>('[data-role="large"]');
      const grid = large?.parentElement;
      expect(grid?.style.gridTemplateColumns).toBe(
        `repeat(${count}, minmax(0, 1fr))`,
      );
      expect(grid?.style.getPropertyValue('--preview-slots')).toBe(
        String(count),
      );
      const small = [
        ...container.querySelectorAll<HTMLElement>('[data-role="small"]'),
      ];
      expect(small).toHaveLength(count);
      expect(small.map(tile => tile.style.gridColumn)).toEqual(
        others.map((_, index) => String(index + 1)),
      );
    },
  );

  it('shows transition caption and progress on the audience screen only', () => {
    render(
      <PreviewFrame
        screens={[{...main, transitionProgress: 0.5}, stage]}
        big="main"
        onBigChange={() => {}}
        renderScreen={() => null}
      />,
    );
    expect(screen.getByText('전환 중')).toBeTruthy();
    expect(
      screen
        .getByText('전환 중')
        .parentElement?.querySelector('[style*="scaleX(0.5)"]'),
    ).not.toBeNull();
    expect(screen.getByText('무대 화면')).toBeTruthy();
  });

  it('does not switch previews on modified keyboard activation', () => {
    const onBigChange = vi.fn();
    render(<Preview onBigChange={onBigChange} />);
    const target = screen.getByRole('button', {
      name: '무대 화면 크게 보기, 모니터 3 연결 끊김',
    });
    for (const modifier of ['ctrlKey', 'altKey', 'metaKey', 'shiftKey']) {
      for (const key of [' ', 'Enter']) {
        fireEvent.keyDown(target, {key, [modifier]: true});
        fireEvent.keyUp(target, {key});
        fireEvent.click(target, {detail: 0});
      }
    }
    expect(onBigChange).not.toHaveBeenCalled();
    fireEvent.click(target, {detail: 1, ctrlKey: true});
    expect(onBigChange).toHaveBeenCalledExactlyOnceWith('stage');
  });

  it('shows one big picture and small tiles for the other screens only', () => {
    const {container} = render(<Preview />);
    expect(screen.getByText('회중 화면 출력')).toBeDefined();
    expect(smallNames()).toEqual([
      '무대 화면 크게 보기, 모니터 3 연결 끊김',
      '방송 화면 크게 보기, 출력 꺼짐',
    ]);
    expect(container.querySelectorAll('[data-screen]')).toHaveLength(3);
    expect(container.querySelectorAll('[data-preview-picture]')).toHaveLength(
      3,
    );
    const large = container.querySelector('[data-role="large"]');
    expect(large?.getAttribute('data-screen')).toBe('main');
    expect(container.querySelectorAll('[data-role="small"]')).toHaveLength(2);
    expect(screen.queryByRole('button', {pressed: true})).toBeNull();
    expect(container.querySelector('[data-selected-marker]')).toBeNull();
    expect(screen.getByText('모니터 2')).toBeDefined();
    expect(screen.getAllByText(/출력$/)).toHaveLength(3);
  });

  it('swaps a clicked tile with the big picture and keeps the other tile in order', async () => {
    const onBigChange = vi.fn<(id: ScreenName) => void>();
    const {container} = render(<Preview onBigChange={onBigChange} />);
    await userEvent.click(
      screen.getByRole('button', {
        name: '무대 화면 크게 보기, 모니터 3 연결 끊김',
      }),
    );
    expect(onBigChange).toHaveBeenCalledWith('stage');
    expect(smallNames()).toEqual([
      '회중 화면 크게 보기',
      '방송 화면 크게 보기, 출력 꺼짐',
    ]);
    expect(
      container
        .querySelector('[data-role="large"]')
        ?.getAttribute('data-screen'),
    ).toBe('stage');
    expect(screen.getByText('모니터 3')).toBeDefined();
    expect(screen.queryByText('모니터 2')).toBeNull();
    expect(screen.queryByText('NDI')).toBeNull();
  });

  it('keeps the tiles in keyboard order', async () => {
    const user = userEvent.setup();
    render(<Preview />);
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(2);
    await user.tab();
    expect(document.activeElement).toBe(buttons[0]);
    await user.tab();
    expect(document.activeElement).toBe(buttons[1]);
    await user.keyboard('{Enter}');
    expect(
      screen
        .getAllByRole('button')
        .map(button => button.getAttribute('aria-label')),
    ).toEqual([
      '회중 화면 크게 보기',
      '무대 화면 크게 보기, 모니터 3 연결 끊김',
    ]);
  });

  it('shows only the big picture without the tile row', () => {
    const {container} = render(<Preview tiles={false} />);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(container.querySelectorAll('[data-screen]')).toHaveLength(3);
    expect(
      container.querySelectorAll('[data-screen][aria-hidden="true"]'),
    ).toHaveLength(2);
    expect(screen.getByText('회중 화면 출력')).toBeDefined();
  });

  it('keeps hidden pictures mounted when the large screen changes', () => {
    const lifecycle: string[] = [];
    function Output({name}: {readonly name: string}): JSX.Element {
      useEffect(() => {
        lifecycle.push(`mount ${name}`);
        return () => {
          lifecycle.push(`unmount ${name}`);
        };
      }, [name]);
      return <span>{name}</span>;
    }
    const renderScreen = (shown: PreviewScreen<ScreenName>) => (
      <Output name={shown.name} />
    );
    const {rerender} = render(
      <PreviewFrame
        screens={screens}
        big="main"
        tiles={false}
        onBigChange={() => {}}
        renderScreen={renderScreen}
      />,
    );
    lifecycle.length = 0;
    rerender(
      <PreviewFrame
        screens={screens}
        big="stage"
        tiles={false}
        onBigChange={() => {}}
        renderScreen={renderScreen}
      />,
    );
    expect(lifecycle).toEqual([]);
  });

  it('draws the caption the owner asks for under the big picture only', () => {
    render(
      <PreviewFrame
        screens={screens}
        big="stage"
        onBigChange={() => {}}
        renderScreen={() => null}
        caption={shown => <span>{`자막 ${shown.name}`}</span>}
      />,
    );
    expect(screen.getByText('자막 무대 화면')).toBeDefined();
    expect(screen.queryByText('자막 회중 화면')).toBeNull();
    expect(screen.queryByText('모니터 3')).toBeNull();
  });

  it.each(['fill', 'content'] as const)(
    'keeps every screen mounted across swaps with %s sizing',
    async sizing => {
      const lifecycle: string[] = [];
      function Output({name}: {readonly name: string}): JSX.Element {
        useEffect(() => {
          lifecycle.push(`mount ${name}`);
          return () => {
            lifecycle.push(`unmount ${name}`);
          };
        }, [name]);
        return <span>{`${name} 출력`}</span>;
      }
      render(
        <Preview
          sizing={sizing}
          renderScreen={shown => <Output name={shown.name} />}
        />,
      );
      const stageOutput = screen.getByText('무대 화면 출력');
      const mainOutput = screen.getByText('회중 화면 출력');
      const parents = [stageOutput.parentElement, mainOutput.parentElement];
      lifecycle.length = 0;
      await userEvent.click(
        screen.getByRole('button', {
          name: '무대 화면 크게 보기, 모니터 3 연결 끊김',
        }),
      );
      await userEvent.click(
        screen.getByRole('button', {
          name: '방송 화면 크게 보기, 출력 꺼짐',
        }),
      );
      expect(lifecycle).toEqual([]);
      expect(screen.getByText('무대 화면 출력')).toBe(stageOutput);
      expect(screen.getByText('회중 화면 출력')).toBe(mainOutput);
      expect([stageOutput.parentElement, mainOutput.parentElement]).toEqual(
        parents,
      );
    },
  );

  it('marks the states and explains them in a tooltip', async () => {
    render(<Preview />);
    const warning = screen.getByRole('button', {
      name: '무대 화면 크게 보기, 모니터 3 연결 끊김',
    });
    expect(warning.closest('[data-state]')?.getAttribute('data-state')).toBe(
      'warning',
    );
    expect((await hoverForTooltip(warning))?.textContent).toBe(
      '모니터 3 연결 끊김, 창으로 표시 중',
    );
    resetTooltips();
    const off = screen.getByRole('button', {
      name: '방송 화면 크게 보기, 출력 꺼짐',
    });
    expect(off.closest('[data-state]')?.getAttribute('data-state')).toBe('off');
    expect((await hoverForTooltip(off))?.textContent).toBe(
      '방송 화면 출력 꺼짐',
    );
  });
});

describe('preview texts', () => {
  it('writes no reason while the output is on', () => {
    expect(previewReason(main)).toBe(undefined);
    expect(smallPreviewName(main)).toBe('회중 화면 크게 보기');
  });

  it('writes a warning without a detail as its reason alone', () => {
    const lost: PreviewScreen<ScreenName> = {
      ...stage,
      status: {kind: 'warning', reason: '모니터 3 연결 끊김'},
    };
    expect(previewReason(lost)).toBe('모니터 3 연결 끊김');
  });
});
