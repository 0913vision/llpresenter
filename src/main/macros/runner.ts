import {
  macroMissingTargetProblem,
  type AppProblemOf,
} from '@core/schema/app/appProblem';
import {MACRO_TARGET_KINDS} from '@core/schema/tools/macroTargets';
import type {SettingsReader} from '@core/schema/app/settingsReader';
import type {MacroId} from '@core/schema/common/ids';
import type {MediaList} from '@core/schema/media/mediaList';
import type {LiveHistory} from '../live/history';
import type {CommandOf, MacroCommandPort, SliceContext} from '../live/slice';
import type {Logger} from '../base/log';
import {readMacroCatalog} from './catalog';
import {compileMacro} from './compiler';
import {requireMacroTarget} from './actions';
import type {ActionContext, MacroPlan} from './types';

/** The most problems of one run that the log lists. */
export const MAX_LOGGED_MACRO_PROBLEMS = 5;

/**
 * What the 매크로 runner uses: the settings, the current media list, which
 * commands the live store supports, and the log.
 */
export interface MacroRunnerOptions {
  readonly settings: SettingsReader;
  readonly media: () => MediaList;
  readonly supports: ActionContext['supports'];
  readonly log: Logger;
  readonly report?:
    ((problem: AppProblemOf<'macro-missing-target'>) => void) | undefined;
}

/**
 * The media list without the items whose file is missing, so an action that
 * names one is skipped like one whose target is gone (spec 07, 08).
 */
function shownMedia(
  media: MediaList,
  {isMissingMedia}: Pick<SliceContext, 'isMissingMedia'>,
): MediaList {
  if (isMissingMedia === undefined) return media;
  const items = media.items.filter(item => !isMissingMedia(item.id));
  return items.length === media.items.length ? media : {...media, items};
}

/** Compiles against the latest catalog and reduces through the existing batch transaction. */
export class MacroRunner implements MacroCommandPort {
  private latest: MacroPlan | null = null;

  constructor(private readonly options: MacroRunnerOptions) {}

  get lastRun(): MacroPlan | null {
    return this.latest;
  }

  run(
    history: LiveHistory,
    command: CommandOf<'macro.run'>,
    context: SliceContext,
  ): LiveHistory {
    const id = command.macroId;
    const catalog = readMacroCatalog(
      this.options.settings,
      shownMedia(this.options.media(), context),
    );
    const macro = requireMacroTarget(
      catalog.macros.macros.find(item => item.id === id),
      'macro',
      id,
    );
    context.ranMacro({macroId: macro.id, name: macro.name});
    const plan = compileMacro({
      catalog,
      macro,
      state: history.state,
      supports: this.options.supports,
    });
    context.defer(() => {
      this.report(plan, macro.name);
    });
    const next = context.apply(history, {
      type: 'live.batch',
      commands: plan.commands,
    });
    if (next.state.lastMacroId === macro.id) return next;
    return {
      ...next,
      state: {
        ...next.state,
        version: next === history ? next.state.version + 1 : next.state.version,
        lastMacroId: macro.id,
      },
    };
  }

  private report(plan: MacroPlan, name: string): void {
    this.latest = plan;
    const problems = plan.problems.filter(
      problem => problem.reason !== 'unsupported-command',
    );
    const missing = new Set(
      problems
        .filter(problem => problem.reason === 'missing-target')
        .map(problem => problem.target?.kind),
    );
    const targets = MACRO_TARGET_KINDS.filter(kind => missing.has(kind));
    if (targets.length > 0) {
      this.options.report?.(
        macroMissingTargetProblem(plan.macroId, name, targets),
      );
    }
    if (problems.length > 0) {
      this.options.log.warn('skipped macro actions', {
        macroId: plan.macroId,
        count: problems.length,
        problems: problems.slice(0, MAX_LOGGED_MACRO_PROBLEMS),
      });
    }
  }

  startupIds(): readonly MacroId[] {
    const document = this.options.settings.get('macros');
    return document.name === 'macros'
      ? document.value.macros
          .filter(macro => macro.runOnStartup === true)
          .map(macro => macro.id)
      : [];
  }
}
