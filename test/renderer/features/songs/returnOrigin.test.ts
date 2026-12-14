import {afterEach, expect, it} from 'vitest';
import {
  noteReturnSave,
  rememberReturnOrigin,
  takeReturnOrigin,
  useReturnOrigin,
} from '@renderer/session/prepTarget';

const origin = {
  serviceId: 'service',
  itemId: 'item',
  songId: 'song',
  title: 'Song',
};

afterEach(() => useReturnOrigin.setState({origin: null, saved: 0}));

it('records a save of the transferred song and returns its origin once', () => {
  rememberReturnOrigin(origin);
  noteReturnSave('song');
  expect(useReturnOrigin.getState().saved).toBe(1);
  expect(takeReturnOrigin()).toEqual(origin);
  expect(takeReturnOrigin()).toBeNull();
});

it('ignores a save of another song', () => {
  rememberReturnOrigin(origin);
  noteReturnSave('another');
  expect(useReturnOrigin.getState().saved).toBe(0);
});
