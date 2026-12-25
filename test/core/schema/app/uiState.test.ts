import {describe, expect, it} from 'vitest';
import {
  COLUMN_LIMITS,
  isLayoutChange,
  parseLayoutChange,
  parseRememberedViewChange,
  parseUiState,
} from '@core/schema/app/uiState';

it.each([5, 10, 17, 37, 50])(
  'accepts a canvas grid interval of %s percent in saved state and changes',
  spacingPercent => {
    const value = {canvasGrid: {show: false, snap: true, spacingPercent}};
    expect(parseUiState(value)).toEqual({ok: true, value});
    expect(parseRememberedViewChange(value)).toEqual({ok: true, value});
  },
);

it.each([0, 4, 51, 20.5, '20', undefined])(
  'rejects a malformed canvas grid interval %s',
  spacingPercent => {
    const value = {canvasGrid: {show: true, snap: true, spacingPercent}};
    expect(parseUiState(value).ok).toBe(false);
    expect(parseRememberedViewChange(value).ok).toBe(false);
  },
);

describe('parseLayoutChange', () => {
  it('accepts bounded panel heights alone and drops unknown row keys', () => {
    expect(
      parseLayoutChange({
        sizeClass: 'normal',
        rows: {'media.bin': 168, 'show.preview': 32_768, unknown: 5},
      }),
    ).toEqual({
      ok: true,
      value: {
        sizeClass: 'normal',
        rows: {'media.bin': 168, 'show.preview': 32_768},
      },
    });
  });

  it.each([0, -1, 32_769, 168.5, '168', null, NaN, Infinity])(
    'rejects invalid panel height %j',
    height => {
      expect(
        parseLayoutChange({sizeClass: 'normal', rows: {'media.bin': height}})
          .ok,
      ).toBe(false);
    },
  );

  it.each([{}, {unknown: 5}, [], null])(
    'rejects empty or malformed rows %j',
    rows => {
      expect(parseLayoutChange({sizeClass: 'normal', rows}).ok).toBe(false);
    },
  );
  it('accepts every size class at both ends of the ranges', () => {
    for (const sizeClass of ['narrow', 'normal', 'wide']) {
      for (const [left, right] of [
        [COLUMN_LIMITS.left.min, COLUMN_LIMITS.right.min],
        [COLUMN_LIMITS.left.max, COLUMN_LIMITS.right.max],
      ]) {
        expect(parseLayoutChange({sizeClass, left, right})).toEqual({
          ok: true,
          value: {sizeClass, left, right},
        });
      }
    }
  });

  it('drops fields it does not know', () => {
    expect(
      parseLayoutChange({sizeClass: 'wide', left: 300, right: 500, x: 1}),
    ).toEqual({ok: true, value: {sizeClass: 'wide', left: 300, right: 500}});
  });

  it.each([
    ['a left width under the range', {left: 199}, 'left'],
    ['a left width over the range', {left: 401}, 'left'],
    ['a right width under the range', {right: 319}, 'right'],
    ['a right width over the range', {right: 721}, 'right'],
    ['a fractional width', {left: 250.5}, 'left'],
    ['an unknown size class', {sizeClass: 'compact'}, 'sizeClass'],
    ['a width that is text', {right: '480'}, 'right'],
  ])('rejects %s', (_name, change, field) => {
    const result = parseLayoutChange({
      sizeClass: 'normal',
      left: 280,
      right: 480,
      ...change,
    });

    expect(result.ok ? undefined : result.error.field).toBe(field);
  });

  it('rejects values that are not objects', () => {
    for (const value of [null, undefined, 'normal', [], 3]) {
      expect(isLayoutChange(value)).toBe(false);
    }
  });
});

describe('parseLayoutChange with thumbnail scale', () => {
  it.each([
    ['nothing to change', {sizeClass: 'wide'}, ''],
    ['a left width without a right one', {sizeClass: 'wide', left: 300}, ''],
    ['a right width without a left one', {sizeClass: 'wide', right: 500}, ''],
    ['an unknown field alone', {sizeClass: 'wide', columns: 3}, ''],
  ])('rejects %s', (_name, change, field) => {
    const result = parseLayoutChange(change);

    expect(result.ok ? undefined : result.error.field).toBe(field);
  });
  it('accepts whole percentages in every size class, alone or with widths', () => {
    for (const sizeClass of ['narrow', 'normal', 'wide']) {
      for (const thumbnailScalePercent of [50, 100, 123, 200]) {
        for (const fields of [{}, {left: 280, right: 480}]) {
          const change = {sizeClass, thumbnailScalePercent, ...fields};
          expect(parseLayoutChange(change)).toEqual({ok: true, value: change});
        }
      }
    }
  });

  it.each([49, 201, 100.5, 0, -1, '100', null, NaN, Infinity])(
    'rejects invalid scale %j even alongside valid widths',
    thumbnailScalePercent => {
      const result = parseLayoutChange({
        sizeClass: 'normal',
        left: 280,
        right: 480,
        thumbnailScalePercent,
      });
      expect(result.ok ? undefined : result.error.field).toBe(
        'thumbnailScalePercent',
      );
    },
  );

  it('still requires paired widths when a scale is present', () => {
    for (const widths of [{left: 280}, {right: 480}]) {
      expect(
        isLayoutChange({
          sizeClass: 'normal',
          thumbnailScalePercent: 100,
          ...widths,
        }),
      ).toBe(false);
    }
  });

  it('drops an unknown field alongside a valid scale, widths, or both', () => {
    for (const fields of [
      {thumbnailScalePercent: 123},
      {left: 280, right: 480},
      {left: 280, right: 480, thumbnailScalePercent: 123},
    ]) {
      const change = {sizeClass: 'normal', ...fields};
      expect(parseLayoutChange({...change, columns: 3})).toEqual({
        ok: true,
        value: change,
      });
    }
  });
});

describe('panel visibility changes', () => {
  it.each([true, false])(
    'accepts a boolean media choice and sidebar state %s alone or with existing fields',
    value => {
      expect(
        parseRememberedViewChange({mediaStrip: value, ignored: 1}),
      ).toEqual({ok: true, value: {mediaStrip: value}});
      for (const sizeClass of ['narrow', 'normal', 'wide']) {
        for (const fields of [
          {},
          {left: 280, right: 480, thumbnailScalePercent: 100},
        ]) {
          const change = {sizeClass, leftCollapsed: value, ...fields};
          expect(parseLayoutChange(change)).toEqual({ok: true, value: change});
        }
        const state = {
          mediaStrip: value,
          layout: {[sizeClass]: {leftCollapsed: value}},
        };
        expect(parseUiState(state)).toEqual({ok: true, value: state});
      }
    },
  );

  it.each([undefined, null, 0, 'true', [], {}])(
    'rejects invalid visibility %j',
    value => {
      expect(parseRememberedViewChange({mediaStrip: value}).ok).toBe(false);
      expect(
        parseLayoutChange({sizeClass: 'normal', leftCollapsed: value}).ok,
      ).toBe(false);
      expect(parseUiState({mediaStrip: value}).ok).toBe(false);
      expect(parseUiState({layout: {normal: {leftCollapsed: value}}}).ok).toBe(
        false,
      );
    },
  );

  it.each([null, [], true, 'false', 1])(
    'rejects a non-object media change %j',
    value => {
      expect(parseRememberedViewChange(value).ok).toBe(false);
    },
  );

  it('keeps the paired-width rule when sidebar state is included', () => {
    for (const widths of [{left: 280}, {right: 480}]) {
      expect(
        parseLayoutChange({sizeClass: 'normal', leftCollapsed: true, ...widths})
          .ok,
      ).toBe(false);
    }
  });
});

describe('notes pane visibility', () => {
  it.each([true, false])(
    'accepts notesPaneCollapsed %s in changes and reads',
    value => {
      const state = {notesPaneCollapsed: value};
      expect(parseRememberedViewChange(state)).toEqual({
        ok: true,
        value: state,
      });
      expect(parseUiState(state)).toEqual({ok: true, value: state});
    },
  );

  it('rejects a non-boolean notes pane state', () => {
    const state = {notesPaneCollapsed: 'collapsed'};
    expect(parseRememberedViewChange(state).ok).toBe(false);
    expect(parseUiState(state).ok).toBe(false);
  });
});

describe('parseUiState', () => {
  it('accepts an empty state and a saved layout', () => {
    const state = {
      layout: {normal: {left: 280, right: 480}, wide: {columns: 6}},
    };

    expect(parseUiState({})).toEqual({ok: true, value: {}});
    expect(parseUiState(state)).toEqual({ok: true, value: state});
  });

  it('preserves new and legacy fields, including positive values for the shell to clamp', () => {
    const state = {
      layout: {
        narrow: {columns: 3, thumbnailScalePercent: 1},
        normal: {left: 280, right: 480, thumbnailScalePercent: 123},
        wide: {columns: 6, thumbnailScalePercent: 999, future: true},
      },
    };
    expect(parseUiState(state)).toEqual({ok: true, value: state});
  });

  it.each([
    [
      'a width that is text',
      {layout: {normal: {left: 'bad'}}},
      'layout.normal.left',
    ],
    ['a layout that is an array', {layout: []}, 'layout'],
    ['a state that is an array', [], ''],
    ['a size class that is an array', {layout: {wide: []}}, 'layout.wide'],
    [
      'a fractional scale',
      {layout: {normal: {thumbnailScalePercent: 100.5}}},
      'layout.normal.thumbnailScalePercent',
    ],
    [
      'zero scale',
      {layout: {normal: {thumbnailScalePercent: 0}}},
      'layout.normal.thumbnailScalePercent',
    ],
  ])('rejects %s', (_name, value, field) => {
    const result = parseUiState(value);

    expect(result.ok ? undefined : result.error.field).toBe(field);
  });

  it('rejects values that are not objects', () => {
    for (const value of [null, undefined, 'state', 3]) {
      expect(parseUiState(value).ok).toBe(false);
    }
  });
});

describe('editor slide view layout', () => {
  it('accepts a view and bounded scale and rejects invalid values', () => {
    expect(
      parseLayoutChange({
        sizeClass: 'normal',
        editorSlideView: 'grid',
        editorSlideScalePercent: 125,
      }).ok,
    ).toBe(true);
    expect(
      parseLayoutChange({sizeClass: 'normal', editorSlideView: 'tiles'}).ok,
    ).toBe(false);
    expect(
      parseLayoutChange({sizeClass: 'normal', editorSlideScalePercent: 201}).ok,
    ).toBe(false);
    expect(
      parseUiState({
        layout: {
          normal: {editorSlideView: 'grid', editorSlideScalePercent: 125},
        },
      }).ok,
    ).toBe(true);
  });
});

it('validates and retains the independent details slide scale', () => {
  for (const value of [50, 100, 200]) {
    const change = {sizeClass: 'normal', detailsSlideScalePercent: value};
    expect(parseLayoutChange(change)).toEqual({ok: true, value: change});
    const state = {layout: {normal: {detailsSlideScalePercent: value}}};
    expect(parseUiState(state)).toEqual({ok: true, value: state});
  }
  for (const value of [49, 201, 100.5, '100', null]) {
    expect(
      parseLayoutChange({sizeClass: 'normal', detailsSlideScalePercent: value})
        .ok,
    ).toBe(false);
  }
});

it('loads a 0.262.0 layout with its retired fit columns', () => {
  const state = {
    mediaStrip: false,
    layout: {
      narrow: {left: 220, right: 360, detailsSlideFitColumns: 3},
      normal: {
        thumbnailScalePercent: 85,
        thumbnailFitColumns: 4,
        detailsSlideScalePercent: 70,
        detailsSlideFitColumns: null,
        editorSlideView: 'grid',
        editorSlideScalePercent: 125,
        editorSlideFitColumns: 5,
      },
      wide: {prepRight: 520, editorSlideFitColumns: 6},
    },
  };
  expect(parseUiState(state)).toEqual({ok: true, value: state});
  expect(
    parseLayoutChange({sizeClass: 'normal', thumbnailFitColumns: 4}).ok,
  ).toBe(false);
});

it('accepts a notes height within the row limits or a reset for one size class', () => {
  for (const height of [1, 32_768]) {
    expect(
      parseLayoutChange({sizeClass: 'normal', rows: {'show.notes': height}}).ok,
    ).toBe(true);
  }
  expect(
    parseLayoutChange({sizeClass: 'wide', resetNotesHeight: true}).ok,
  ).toBe(true);
});

it('rejects invalid notes heights and conflicting resets', () => {
  for (const height of [0, 32_769, 1.5]) {
    expect(
      parseLayoutChange({sizeClass: 'normal', rows: {'show.notes': height}}).ok,
    ).toBe(false);
  }
  expect(
    parseLayoutChange({sizeClass: 'normal', resetNotesHeight: false}).ok,
  ).toBe(false);
  expect(
    parseLayoutChange({
      sizeClass: 'normal',
      rows: {'show.notes': 110},
      resetNotesHeight: true,
    }).ok,
  ).toBe(false);
});
