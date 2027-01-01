import {expect, it} from 'vitest';
import * as v from 'valibot';
import {themeListSchema} from '@core/schema/screens/themes';

it.each(['name', 'english'])(
  'limits the saved title %s to 128 characters',
  field => {
    const accepts = (length: number) =>
      v.safeParse(themeListSchema, {
        format: 'llsettings.themes',
        schemaVersion: 1,
        defaults: {},
        order: [],
        titles: [
          {
            id: '00000000-0000-4000-8000-000000000701',
            name: 'Opening',
            english: '',
            [field]: 'a'.repeat(length),
          },
        ],
      }).success;
    expect(accepts(128)).toBe(true);
    expect(accepts(129)).toBe(false);
  },
);
