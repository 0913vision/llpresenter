import {expect, it} from 'vitest';
import {BUILT_IN_THEMES, themesForPurpose, themeFor} from '@core/theme';
import {createThemeId} from '@core/schema/common/ids';

it.each(['media', 'lyrics', 'title'] as const)(
  'keeps built-in %s options ahead of user themes and excludes other purposes',
  purpose => {
    const own = themeFor(null, purpose);
    const custom = {
      ...own,
      id: createThemeId('10000000-0000-4000-8000-000000000001'),
    };
    const options = themesForPurpose(
      [custom, ...BUILT_IN_THEMES.toReversed()],
      purpose,
    );
    expect(options.map(theme => theme.id)).toEqual([
      ...BUILT_IN_THEMES.filter(theme => theme.purpose === purpose).map(
        theme => theme.id,
      ),
      custom.id,
    ]);
  },
);
