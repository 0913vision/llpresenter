import type {SlideTransitionDefaults} from '@core/schema/app/preferences';
import {createSlideId} from '@core/schema/common/ids';
import type {Slide} from '@core/schema/slides/slide';
import type {SlideTransition} from '@core/schema/slides/slideTransition';
import type {SlidePurpose} from '@core/schema/screens/theme';
import type {Themes} from '@core/schema/screens/themes';
import {themeFor} from '@core/theme';

/** What every new slide is made with: the themes and the transitions. */
export interface SlideMaking {
  readonly themes:
    | (Pick<Themes, 'themes' | 'defaults'> & Partial<Pick<Themes, 'titles'>>)
    | null
    | undefined;
  readonly transitions: SlideTransitionDefaults;
}

const TRANSITION_OF = {
  songTitle: 'songTitle',
  lyrics: 'song',
  sermonTitle: 'sermonTitle',
  scripture: 'bible',
  notice: 'ad',
  title: 'section',
  creed: 'creed',
  preparation: 'blank',
  standby: 'blank',
  blank: 'blank',
  picture: 'blank',
  media: 'blank',
} as const satisfies Record<SlidePurpose, keyof SlideTransitionDefaults>;

/** The transition a new slide for a purpose comes in with. */
export function transitionFor(
  {transitions}: Pick<SlideMaking, 'transitions'>,
  purpose: SlidePurpose,
): SlideTransition {
  return transitions[TRANSITION_OF[purpose]];
}

/** A new slide for a purpose, in the theme the operator uses for it. */
export function makeSlide(
  making: SlideMaking,
  purpose: SlidePurpose,
  slide: Partial<Omit<Slide, 'id'>> = {},
): Slide {
  return {
    id: createSlideId(crypto.randomUUID()),
    theme: themeFor(making.themes, purpose).id,
    texts: {},
    transition: transitionFor(making, purpose),
    ...slide,
  };
}

/** A copy of a slide with its own identity, and no hot key taken with it. */
export function copySlide(slide: Slide): Slide {
  const {hotKey: _hotKey, ...copied} = slide;
  return {...copied, id: createSlideId(crypto.randomUUID())};
}
