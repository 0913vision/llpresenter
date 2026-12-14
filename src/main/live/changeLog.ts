import {BIBLE_BOOKS, DEFAULT_BIBLE, verseLabel} from '@core/bible';
import {sameJson} from '@core/common/sameJson';
import {slideTransitionFor} from '@core/output';
import type {SettingsReader} from '@core/schema/app/settingsReader';
import type {SettingsName} from '@core/schema/app/settingsDocuments';
import {
  layerKinds,
  type LiveState,
  type SlideLayer,
} from '@core/schema/live/live';
import type {LiveInput, SingleLiveCommand} from '@core/schema/live/liveCommand';
import type {SlideTransition} from '@core/schema/slides/slideTransition';
import type {Logger} from '../base/log';

const TITLE_LIMIT = 120;
const CUT = {kind: 'none', sec: 0} as const;

function shortTitle(value: string | undefined): string | undefined {
  if (
    value === undefined ||
    /(?:[a-z]:\/|\\|file:|^\s*\.{0,2}\/|\/[^/]+\.[a-z0-9]+$)/iu.test(value)
  ) {
    return undefined;
  }
  return value.replace(/\s+/gu, ' ').trim().slice(0, TITLE_LIMIT) || undefined;
}

function logSetting(settings: SettingsReader | undefined, name: SettingsName) {
  try {
    return settings?.get(name);
  } catch {
    return undefined;
  }
}

function verseTitle(
  slide: SlideLayer,
  settings?: SettingsReader,
): string | undefined {
  const {verse} = slide;
  if (verse === undefined) return undefined;
  const bible = logSetting(settings, 'bible');
  const installed =
    bible?.name === 'bible'
      ? bible.value.translations.find(({id}) => id === verse.translation)?.name
      : undefined;
  const translation =
    installed ??
    (verse.translation === DEFAULT_BIBLE.id
      ? DEFAULT_BIBLE.name
      : verse.translation);
  const book =
    BIBLE_BOOKS.find(({id}) => id === verse.book)?.korean ?? verse.book;
  return shortTitle(
    `${book} ${verse.chapter}:${verseLabel(verse)} ${translation}`,
  );
}

function describeItem(state: LiveState, settings?: SettingsReader) {
  const {slide, media} = state.layers;
  const {item} = state;
  if (slide !== null) {
    const saved = item?.id === slide.itemId ? item : undefined;
    const kind = saved?.kind ?? slide.kind;
    return {
      source:
        slide.source ??
        kind ??
        (slide.verse === undefined ? 'unknown' : 'bible'),
      itemId: slide.itemId,
      title:
        verseTitle(slide, settings) ?? shortTitle(slide.title ?? saved?.title),
      index: slide.position + 1,
      count: slide.sequenceLength,
    };
  }
  if (media?.chosen === true || (media !== null && item?.kind === 'media')) {
    return {
      source: 'media',
      itemId: media.itemId ?? item?.id ?? media.mediaId,
      title: shortTitle(media.title ?? item?.title),
    };
  }
  return {};
}

function slideEffect(before: LiveState, after: LiveState): SlideTransition {
  const from = before.layers.slide;
  const to = after.layers.slide;
  if (to?.transitionStartedAt === undefined) return CUT;
  if (
    from?.itemId === to.itemId &&
    from.slideId === to.slideId &&
    before.blackScreen !== true
  ) {
    return CUT;
  }
  const effect = slideTransitionFor(to);
  if (effect.kind === 'none') return CUT;
  return effect.kind === 'push' || effect.kind === 'wipe'
    ? {...effect, dir: effect.dir ?? 'left'}
    : effect;
}

function screenEffects(
  before: LiveState,
  after: LiveState,
  settings?: SettingsReader,
) {
  const screens = logSetting(settings, 'screens');
  if (screens?.name !== 'screens') return [];
  const slide = slideEffect(before, after);
  const fade = after.clearEffects?.find(
    effect => effect.target.kind === 'layer' && effect.target.layer === 'slide',
  );
  return screens.value.screens.flatMap(({id, name, kind}) => {
    if (after.outputs[id] !== true) return [];
    const effect =
      before.outputs[id] !== true
        ? CUT
        : fade !== undefined &&
            before.layers.slide !== null &&
            after.layers.slide === null
          ? {kind: 'fade', sec: fade.durationMs / 1000}
          : kind === 'audience'
            ? slide
            : CUT;
    return [{screen: shortTitle(name) ?? kind, ...effect}];
  });
}

interface CommittedChange {
  readonly before: LiveState;
  readonly after: LiveState;
  readonly commands: readonly SingleLiveCommand[];
  readonly input?: LiveInput | undefined;
  readonly settings?: SettingsReader | undefined;
}

function clearedLayers(before: LiveState, after: LiveState) {
  const removed = layerKinds.filter(
    layer => before.layers[layer] !== null && after.layers[layer] === null,
  );
  const partial = (['prop', 'message'] as const).filter(layer => {
    const previous = before.layers[layer];
    const current = after.layers[layer];
    return (
      previous !== null &&
      current !== null &&
      (previous.items?.length ?? 1) > (current.items?.length ?? 1)
    );
  });
  const stage = before.stageMessage != null && after.stageMessage == null;
  return [...removed, ...partial, ...(stage ? ['stage-message'] : [])];
}

/** Records the final picture of a committed transaction, once. */
export function logLiveChange(
  log: Pick<Logger, 'info'>,
  change: CommittedChange,
): void {
  const {before, after, commands, input, settings} = change;
  const removed = clearedLayers(before, after);
  const blackedOut = before.blackScreen !== true && after.blackScreen === true;
  const uncovered = before.blackScreen === true && after.blackScreen !== true;
  const {slide, media} = after.layers;
  const previousSlide = before.layers.slide;
  const slideChanged =
    previousSlide !== slide &&
    (previousSlide?.itemId !== slide?.itemId ||
      previousSlide?.slideId !== slide?.slideId ||
      !sameJson(previousSlide, slide));
  const mediaShown =
    slide === null &&
    media !== null &&
    (media.chosen === true || after.item?.kind === 'media') &&
    (previousSlide !== null ||
      before.layers.media?.mediaId !== media.mediaId ||
      (before.layers.media !== media &&
        commands.some(command => command.type === 'media.show')));
  const clear = blackedOut || removed.length > 0;
  if (!clear && !slideChanged && !mediaShown && !uncovered) return;
  const showing =
    !blackedOut &&
    ((slide !== null && (slideChanged || uncovered)) || mediaShown);
  const origin =
    input ??
    (commands.some(
      command =>
        command.type === 'slide.show' && command.origin === 'grid-click',
    )
      ? 'click'
      : undefined);
  log.info('live change', {
    action: showing ? 'show' : clear ? 'clear' : 'uncover',
    ...describeItem(showing || !clear ? after : before, settings),
    ...(removed.length === 0 ? {} : {cleared: removed}),
    ...(blackedOut ? {black: true} : {}),
    input: origin,
    ...(commands.some(command => command.type === 'macro.run')
      ? {macro: true}
      : {}),
    screens: screenEffects(before, after, settings),
  });
}
