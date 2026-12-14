import {afterEach, expect, it} from 'vitest';
import {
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

afterEach(() => useReturnOrigin.setState({origin: null}));

it('returns the remembered origin once', () => {
  rememberReturnOrigin(origin);
  expect(takeReturnOrigin()).toEqual(origin);
  expect(takeReturnOrigin()).toBeNull();
});

it('has no origin when no item was transferred', () => {
  expect(takeReturnOrigin()).toBeNull();
});
