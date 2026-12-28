import {limitReason} from '@core/common/limitReason';
import {createThemeId, type ThemeId} from '@core/schema/common/ids';
import type {SlidePurpose, ThemeFile} from '@core/schema/screens/theme';
import {THEMES_LIMITS} from '@core/schema/screens/themes';
import {
  builtInTheme,
  copiedThemeName,
  newTheme,
  ownThemeCount,
  themeFor,
} from '@core/theme';
import {useWindowShortcuts} from '@renderer/platform/shortcuts/windowShortcuts';
import {useRef, useState} from 'react';
import {countThemeSlides} from '../saving/useThemeUsage';
import {useAlive} from '@renderer/ui/useAlive';
import {themeProblems} from '../themeNames';
import type {ThemeModel} from '../useThemeEditor';

function newId(): ThemeId {
  return createThemeId(crypto.randomUUID());
}

/**
 * The edits of the 테마 list: add, copy, move, rename, delete, make default,
 * and restore. A new theme or copy is chosen and its row takes the focus.
 */
export function useThemeListActions(model: ThemeModel) {
  const {list, reason} = model;
  const alive = useAlive();
  const checking = useRef(false);
  const [question, setQuestion] = useState<{
    theme: ThemeFile;
    count: number;
  } | null>(null);
  const execute = async (
    edit: Parameters<ThemeModel['change']>[0],
    completion?: 'saved',
  ): Promise<boolean> => {
    const result = await model.change(edit, completion);
    if (!alive.current) return false;
    if (!result.ok) {
      model.report(themeProblems[result.error]);
      return false;
    }
    return result.value;
  };
  const run = (edit: Parameters<typeof execute>[0]): void => {
    execute(edit).catch(model.reportError);
  };

  const full = list !== null && ownThemeCount(list) >= THEMES_LIMITS.themes;
  /** Why no theme can be added now, if it cannot. */
  const addReason =
    reason ?? (full ? limitReason('테마', THEMES_LIMITS.themes) : undefined);

  const duplicate = (theme: ThemeFile): void => {
    if (list === null) return;
    model.askLeave(() => {
      run(value => {
        const source = value.themes.find(row => row.id === theme.id) ?? theme;
        return {
          kind: 'add',
          theme: {
            ...source,
            id: newId(),
            name: copiedThemeName(value, source.name),
          },
          after: source.id,
        };
      });
    });
  };
  useWindowShortcuts([
    {
      id: 'edit.duplicate',
      when: event =>
        event.target instanceof Element &&
        event.target.closest('[role="listbox"][aria-label="테마"]') !== null &&
        model.theme !== undefined,
      unavailable: () => addReason,
      run: () => {
        if (addReason === undefined && model.theme !== undefined) {
          duplicate(model.theme);
        }
      },
    },
  ]);

  const remove = (theme: ThemeFile): Promise<boolean> => {
    setQuestion(null);
    if (model.dirtyThemeId === theme.id) model.discard();
    return execute(() => ({kind: 'delete', id: theme.id}));
  };
  const checkDelete = async (theme: ThemeFile): Promise<boolean> => {
    const api = window.llp;
    if (
      !api ||
      checking.current ||
      question ||
      reason !== undefined ||
      builtInTheme(theme.id) !== undefined
    ) {
      return false;
    }
    const unchanged = model.guardInteraction();
    checking.current = true;
    try {
      const count = await countThemeSlides(api, theme.id);
      if (!unchanged()) return false;
      if (count === 0) return await remove(theme);
      setQuestion({theme, count});
      return false;
    } finally {
      checking.current = false;
    }
  };

  const trackDelete = (save: Promise<boolean>): void => {
    model.pendingDelete.track(save);
    save.catch(model.reportError);
  };

  return {
    addReason,
    duplicate,
    /** Adds a new theme of a purpose after that purpose's default. */
    add: (purpose: SlidePurpose): void => {
      if (list === null) return;
      model.askLeave(() => {
        run(value => ({
          kind: 'add',
          theme: newTheme(value, purpose, newId()),
          after: themeFor(value, purpose).id,
        }));
      });
    },
    move: (id: ThemeId, before: ThemeId | null): void =>
      run(() => ({kind: 'move', id, before})),
    rename: (id: ThemeId, name: string): Promise<boolean> =>
      execute(() => ({kind: 'rename', id, name}), 'saved'),
    question,
    cancelDelete: () => setQuestion(null),
    confirmDelete: () => {
      if (question) trackDelete(remove(question.theme));
    },
    requestDelete: (theme: ThemeFile): void => {
      if (!checking.current) trackDelete(checkDelete(theme));
    },
    makeDefault: (id: ThemeId): void => run(() => ({kind: 'default', id})),
    /** Puts a built-in theme back as it came, dropping unsaved changes. */
    restore: (id: ThemeId): void => {
      if (model.dirtyThemeId === id) model.discard();
      run(() => ({kind: 'restore', id}));
    },
    isDefault: (theme: ThemeFile): boolean =>
      list !== null && themeFor(list, theme.purpose).id === theme.id,
  };
}
