import type {MessageTemplate} from '@core/schema/tools/messages';
import type {Screen} from '@core/schema/screens/screens';
import {MAX_TARGET_SCREENS} from '@core/schema/live/overlayState';
import {
  fillMessageText,
  messageBlankNames,
  MAX_MESSAGE_CHARACTERS,
} from './messageText';

/** Why a message with no text cannot be sent, on any screen. */
export const EMPTY_MESSAGE_REASON = '보낼 메시지를 입력하십시오.';
/** Why a message longer than a screen holds cannot be sent. */
export const LONG_MESSAGE_REASON = '메시지가 너무 깁니다.';

/** The screens a message is sent to: every screen, or a list of screen ids. */
export type DraftTargets = Exclude<MessageTemplate['targets'], undefined>;

/** Why a screen selection is empty. */
export const MISSING_TARGET_REASON = '화면을 하나 이상 선택하십시오.';

/** The selected IDs among the screens offered by a dialog. */
export function selectedScreens<Id extends string>(
  targets: readonly Id[] | 'all',
  screens: ReadonlyArray<{readonly id: Id}>,
): readonly Id[] {
  const ids = screens.map(screen => screen.id);
  return targets === 'all' ? ids : targets.filter(id => ids.includes(id));
}

/**
 * Adds or removes one screen. Starting from every screen, it leaves only that
 * screen.
 */
export function toggleMessageScreen(
  targets: DraftTargets,
  id: Screen['id'],
): DraftTargets {
  if (targets === 'all') return [id];
  return targets.includes(id)
    ? targets.filter(value => value !== id)
    : [...targets, id];
}

/**
 * The targets without repeats and without screens that no longer exist; every
 * screen stays as it is.
 */
export function currentMessageTargets(
  targets: DraftTargets,
  screens: readonly Screen[],
): DraftTargets {
  if (targets === 'all') return targets;
  const ids = new Set(screens.map(screen => screen.id));
  return [...new Set(targets)].filter(id => ids.has(id));
}

/**
 * Checks a message and fills its blanks. `reason` is the Korean reason it
 * cannot be sent, or undefined when it can.
 */
export function prepareMessage({
  template,
  values,
  targets,
  screenCount,
}: {
  readonly template: MessageTemplate;
  readonly values: ReadonlyMap<string, string>;
  readonly targets: DraftTargets;
  readonly screenCount: number;
}) {
  if (template.text.length > MAX_MESSAGE_CHARACTERS) {
    return {reason: LONG_MESSAGE_REASON, text: ''};
  }
  const blanks = messageBlankNames(template.text);
  if (blanks.some(name => (values.get(name) ?? '').trim() === '')) {
    return {reason: '메시지의 빈칸을 채우십시오.', text: ''};
  }
  let text: string;
  try {
    text = fillMessageText(template, Object.fromEntries(values));
  } catch {
    return {reason: LONG_MESSAGE_REASON, text: ''};
  }
  if (text.trim() === '') {
    return {reason: EMPTY_MESSAGE_REASON, text};
  }
  const count = targets === 'all' ? screenCount : targets.length;
  if (count === 0) {
    return {reason: MISSING_TARGET_REASON, text};
  }
  if (count > MAX_TARGET_SCREENS) {
    return {
      reason: '메시지를 보낼 화면이 너무 많습니다.',
      text,
    };
  }
  return {reason: undefined, text};
}
