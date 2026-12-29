import {act, renderHook} from '@testing-library/react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {useRowLayout} from '@renderer/ui/panels/useRowLayout';
import type {PanelRows} from '@core/schema/app/panelRows';

afterEach(() => {
  document.body.replaceChildren();
});

function setup(
  fixed = false,
  minimum = false,
  {
    preserveCollapsed = false,
    keptFrame = false,
    naturalContent = false,
    notes = false,
  }: {
    preserveCollapsed?: boolean;
    keptFrame?: boolean;
    naturalContent?: boolean;
    notes?: boolean;
  } = {},
) {
  const parent = document.createElement('div');
  parent.style.setProperty('--panel-gap', '4px');
  parent.style.setProperty('--size-panel-header', '34px');
  parent.style.display = 'flex';
  let height = fixed ? 616 : minimum ? 304 : 604;
  let contentHeight = 58;
  Object.defineProperty(parent, 'clientHeight', {get: () => height});
  const ids = notes
    ? ['show.preview', '', 'show.notes', 'show.tools']
    : fixed
      ? ['show.preview', '', 'show.tools']
      : ['show.order', 'show.quick'];
  const initial = notes
    ? [200, 58, 96, 250]
    : fixed
      ? [250, 58, 300]
      : [300, 300];
  const minimums = notes
    ? [140, 58, 60, 200]
    : fixed
      ? [140, 58, 240]
      : [100, 200];
  if (notes) {
    height = 616;
    contentHeight = 96;
  }
  const elements = ids.map((id, index) => {
    const element = document.createElement('div');
    element.dataset['resizePanel'] = id;
    if (!id) element.dataset['resizeFixed'] = '';
    if (id === 'show.notes') element.dataset['resizeContent'] = '';
    if (!id && naturalContent) element.dataset['resizeContent'] = '';
    element.style.minHeight = `${minimums[index] ?? 0}px`;
    vi.spyOn(element, 'getBoundingClientRect').mockImplementation(
      () =>
        new DOMRect(
          0,
          0,
          300,
          element.style.height
            ? parseFloat(element.style.height)
            : id === 'show.notes' || (!id && !notes)
              ? contentHeight
              : ((minimum ? minimums[index] : initial[index]) ?? 0),
        ),
    );
    parent.append(element);
    return element;
  });
  if (preserveCollapsed) {
    const workspace = document.createElement('main');
    workspace.dataset['workspaceLayout'] = 'show';
    Object.defineProperty(workspace, 'clientHeight', {value: 654});
    workspace.append(parent);
    document.body.append(workspace);
  } else if (keptFrame) {
    const frame = document.createElement('div');
    frame.dataset['workspaceFrame'] = 'show';
    frame.setAttribute('aria-hidden', 'false');
    frame.append(parent);
    document.body.append(frame);
  } else {
    document.body.append(parent);
  }
  let saved: PanelRows | undefined;
  const saveRows = vi.fn((_sizeClass: string, rows: PanelRows) => {
    saved = {...saved, ...rows};
  });
  const store = {
    loadRows: () => saved,
    saveRows,
    resetNotesHeight: () => {
      const next = {...saved};
      delete next['show.notes'];
      saved = next;
    },
  };
  const container = {current: parent};
  const hook = renderHook(() =>
    useRowLayout({
      container,
      store,
      sizeClass: 'normal',
      layoutKey: 'test',
      fill: notes ? 'last' : 'first',
      preserveCollapsed,
    }),
  );
  const heights = () =>
    elements.map(element => parseFloat(element.style.height));
  return {
    ...hook,
    parent,
    elements,
    heights,
    store,
    resize: (next: number) => {
      height = next;
      act(() => {
        window.dispatchEvent(new Event('resize'));
      });
    },
    resizeContent: (next: number) => {
      contentHeight = next;
      act(() => {
        window.dispatchEvent(new Event('resize'));
      });
    },
  };
}

describe('useRowLayout', () => {
  it.each([false, true])(
    'refits neighbors as a fixed row grows or collapses (explicit content sizing: %s)',
    naturalContent => {
      const h = setup(true, false, {naturalContent});
      const drag = h.result.current.begin(0);
      if (!drag) throw new Error('Missing drag');
      act(() => {
        drag.move(30);
        drag.end();
      });
      expect(h.heights()).toEqual([280, NaN, 270]);

      h.resizeContent(108);
      expect(h.heights()).toEqual([230, NaN, 270]);

      h.resizeContent(34);
      expect(h.heights()).toEqual([304, NaN, 270]);
      h.unmount();
    },
  );

  it('restores and saves the default row heights on reset', () => {
    const h = setup(true);
    const drag = h.result.current.begin(0);
    if (!drag) throw Error('Missing drag');
    act(() => drag.move(30));
    act(() => drag.end());
    act(() => h.result.current.reset());
    expect(h.store.saveRows).toHaveBeenLastCalledWith('normal', {
      'show.preview': 250,
      'show.tools': 300,
    });
    expect(h.heights()).toEqual([250, NaN, 300]);
    h.unmount();
  });
  it('keeps a dragged preview height when opening the media bin', () => {
    const h = setup(true, false, {preserveCollapsed: true});
    const drag = h.result.current.begin(0);
    if (!drag) throw Error('Missing drag');
    act(() => drag.move(30));
    act(() => drag.end());
    const collapsed = h.heights();
    h.resize(436);
    expect(h.heights()).toEqual(collapsed);
    h.resize(616);
    expect(h.heights()).toEqual(collapsed);
    h.unmount();
  });
  it('drags a row border, clamps both minimums, and saves only on release', () => {
    const h = setup();
    expect(h.result.current.canResize(0)).toBe(true);
    const drag = h.result.current.begin(0);
    if (!drag) throw new Error('Missing drag');
    act(() => drag.move(1000));
    expect(h.heights()).toEqual([400, 200]);
    expect(h.store.saveRows).not.toHaveBeenCalled();
    act(() => drag.move(-1000));
    expect(h.heights()).toEqual([100, 500]);
    act(() => drag.end());
    expect(h.store.saveRows).toHaveBeenCalledExactlyOnceWith('normal', {
      'show.order': 100,
      'show.quick': 500,
    });
    h.resize(304);
    expect(h.heights()).toEqual([100, 200]);
    expect(h.result.current.canResize(0)).toBe(false);
    expect(h.store.saveRows).toHaveBeenCalledOnce();
    h.resize(604);
    expect(h.heights()).toEqual([100, 500]);
    h.unmount();
  });

  it.each([0, 1])(
    'keeps a fixed control intact when dragging adjacent border %s',
    index => {
      const h = setup(true);
      const drag = h.result.current.begin(index);
      if (!drag) throw new Error('Missing drag');
      act(() => drag.move(100));
      expect(h.heights()).toEqual([310, NaN, 240]);
      act(() => drag.end());
      expect(h.store.saveRows).toHaveBeenCalledWith('normal', {
        'show.preview': 310,
        'show.tools': 240,
      });
      h.unmount();
    },
  );

  it('refuses a border with no room beyond its panel minimums', () => {
    const h = setup(false, true);
    expect(h.result.current.canResize(0)).toBe(false);
    expect(h.result.current.begin(0)).toBeUndefined();
    expect(h.store.saveRows).not.toHaveBeenCalled();
    h.unmount();
  });

  it('refits saved panel heights after resizing while ?? is hidden', async () => {
    const h = setup(false, false, {keptFrame: true});
    const frame = h.parent.parentElement;
    if (!frame) throw new Error('Missing workspace frame');
    const drag = h.result.current.begin(0);
    if (!drag) throw new Error('Missing drag');
    act(() => {
      drag.move(1000);
      drag.end();
    });
    expect(h.heights()).toEqual([400, 200]);
    frame.setAttribute('aria-hidden', 'true');
    h.resize(304);
    expect(h.heights()).toEqual([400, 200]);
    await act(async () => {
      frame.setAttribute('aria-hidden', 'false');
      await Promise.resolve();
    });
    expect(h.heights()).toEqual([100, 200]);
    h.resize(604);
    expect(h.heights()).toEqual([400, 200]);
    h.unmount();
  });

  it('releases observers and the active session on unmount', () => {
    const h = setup();
    const drag = h.result.current.begin(0);
    if (!drag) throw new Error('Missing drag');
    act(() => drag.move(20));
    h.unmount();
    drag.move(50);
    drag.end();
    expect(h.heights()).toEqual([320, 280]);
    expect(h.store.saveRows).not.toHaveBeenCalled();
  });
});

it.each([0, 1, 2])(
  'trades height across the notes border %i and restores content sizing',
  index => {
    const h = setup(true, false, {notes: true});
    const drag = h.result.current.begin(index);
    if (!drag) throw Error('Missing drag');
    act(() => {
      drag.move(20);
      drag.end();
    });
    const expected = index === 2 ? [200, NaN, 116, 230] : [220, NaN, 76, 250];
    expect(h.heights()).toEqual(expected);
    h.resizeContent(120);
    expect(h.heights()).toEqual(expected);
    act(() => h.result.current.resetNotes());
    expect(h.store.loadRows()?.['show.notes']).toBeUndefined();
    expect(h.heights()[2]).toBeNaN();
    expect(h.elements[2]?.getBoundingClientRect().height).toBe(120);
    h.unmount();
  },
);

it('keeps the natural height and writes nothing for a stationary notes drag', () => {
  const h = setup(true, false, {notes: true});
  const drag = h.result.current.begin(1);
  if (!drag) throw Error('Missing drag');
  act(() => {
    drag.move(0);
    drag.end();
  });
  expect(h.store.saveRows).not.toHaveBeenCalled();
  expect(h.heights()[2]).toBeNaN();
  h.unmount();
});
