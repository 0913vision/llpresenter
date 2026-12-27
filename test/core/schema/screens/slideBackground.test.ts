import * as v from 'valibot';
import {expect, it} from 'vitest';
import {slideBackgroundSchema} from '@core/schema/screens/theme';
import {fixtureMedia} from '@fixtures/core/mediaList';

const background = {kind: 'media', media: fixtureMedia.dawn};

it('preserves optional background sound and loop choices', () => {
  for (const value of [
    background,
    {...background, sound: true, loop: false},
    {...background, sound: false},
  ]) {
    expect(v.parse(slideBackgroundSchema, value)).toEqual(value);
  }
});

it.each(['true', 1, null, undefined])(
  'rejects nonboolean background sound %s',
  sound => {
    expect(
      v.safeParse(slideBackgroundSchema, {...background, sound}).success,
    ).toBe(false);
  },
);
