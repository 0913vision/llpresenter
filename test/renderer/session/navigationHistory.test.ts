import {describe, expect, it} from 'vitest';
import {
  createSlideId,
  createSongId,
  createThemeId,
} from '@core/schema/common/ids';
import {
  backPlace,
  pushPlace,
  takesBackKey,
  type NavigationPlace,
} from '@renderer/session/navigationHistory';

const slideId = createSlideId('00000000-0000-4000-8000-000000000001');
const prep: NavigationPlace = {
  workspace: 'prep',
  serviceId: 'service',
  itemId: 'item',
  sourceSong: null,
  slideId,
  editItem: 'item',
  editSlide: slideId,
  preview: null,
};
const show: NavigationPlace = {
  ...prep,
  workspace: 'show',
  editItem: null,
  editSlide: null,
};
const library: NavigationPlace = {
  workspace: 'library',
  serviceId: 'service',
  songId: createSongId('00000000-0000-4000-8000-000000000002'),
  slideId,
};
const theme: NavigationPlace = {
  workspace: 'screens',
  serviceId: 'service',
  themeId: createThemeId('00000000-0000-4000-8000-000000000003'),
  screenId: null,
};

describe('control window navigation', () => {
  it.each([
    ['saving a service item to the library', prep, library],
    ['opening an item from its source', show, prep],
    ['viewing the original library song', prep, library],
    ['opening a search result in the library', show, library],
    ['editing a slide theme', library, theme],
    ['switching workspace tabs', theme, show],
  ] as const)(
    'returns to the exact origin after %s',
    (_, origin, destination) => {
      expect(backPlace(pushPlace([], origin, destination), () => true)).toEqual(
        {
          place: origin,
          remaining: [],
        },
      );
    },
  );

  it('keeps a distinct selection within the same workspace and ignores no-op navigation', () => {
    const destination = {...prep, editSlide: null};
    const history = pushPlace([], prep, destination);
    expect(pushPlace(history, destination, {...destination})).toBe(history);
    expect(backPlace(history, () => true)?.place).toBe(prep);
  });

  it('skips removed songs, services and themes and discards them when it pops', () => {
    const removedService = {...prep, serviceId: 'removed'};
    const history = [show, prep, library, removedService, theme];
    expect(
      backPlace(history, place => place === show || place === prep),
    ).toEqual({
      place: prep,
      remaining: [show],
    });
    expect(backPlace(history, () => false)).toBeNull();
    expect(backPlace([], () => true)).toBeNull();
  });

  it('retains only the most recent 50 origins', () => {
    const origins = Array.from({length: 51}, (_, index) => ({
      ...prep,
      itemId: String(index),
    }));
    const history = origins.reduce<readonly NavigationPlace[]>(
      (previous, origin) => pushPlace(previous, origin, theme),
      [],
    );
    expect(history).toEqual(origins.slice(1));
    expect(backPlace(history, () => true)?.place).toBe(origins.at(-1));
  });

  it('takes Alt+Left only when a text box does not own it', () => {
    const event = new KeyboardEvent('keydown', {
      key: 'ArrowLeft',
      altKey: true,
      cancelable: true,
    });
    expect(takesBackKey(event, false)).toBe(true);
    expect(takesBackKey(event, true)).toBe(false);
    event.preventDefault();
    expect(takesBackKey(event, false)).toBe(false);
  });

  it.each([
    {key: 'ArrowLeft'},
    {key: 'ArrowRight', altKey: true},
    {key: 'ArrowLeft', altKey: true, ctrlKey: true},
    {key: 'ArrowLeft', altKey: true, shiftKey: true},
    {key: 'ArrowLeft', altKey: true, metaKey: true},
    {key: 'ArrowLeft', altKey: true, isComposing: true},
    {key: 'ArrowLeft', altKey: true, repeat: true},
  ])('leaves other key presses alone (%j)', init => {
    expect(takesBackKey(new KeyboardEvent('keydown', init), false)).toBe(false);
  });
});
