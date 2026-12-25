import {limitReason} from '@core/common/limitReason';
import {createThemeId, type ThemeId} from '@core/schema/common/ids';
import type {SlidePurpose, ThemeFile} from '@core/schema/screens/theme';
import {THEMES_LIMITS} from '@core/schema/screens/themes';
import {
  builtInTheme,
  copiedThemeName,
  editThemeList,
  newTheme,
  ownThemeCount,
  themeFor,
  type ThemeListEdit,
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
  const execute = async (edit: ThemeListEdit): Promise<boolean> => {
    const unchanged = model.guardInteraction();
    const result = await model.change(
      value => editThemeList(value, edit),
      edit.kind === 'rename' ? 'saved' : 'applied',
    );
    if (!alive.current) return false;
    if (!result.ok) {
      model.report(themeProblems[result.error]);
      return false;
    }
    if (result.value && edit.kind === 'add' && unchanged()) {
      model.chooseAdded(edit.theme.id);
    }
    return result.value;
  };
  const run = (edit: ThemeListEdit): void => {
    execute(edit).catch(model.reportError);
  };

  const full = list !== null && ownThemeCount(list) >= THEMES_LIMITS.themes;
  /** Why no theme can be added now, if it cannot. */
  const addReason =
    reason ?? (full ? limitReason('테마', THEMES_LIMITS.themes) : undefined);

  const duplicate = (theme: ThemeFile): void => {
    if (list === null) return;
    run({
      kind: 'add',
      theme: {...theme, id: newId(), name: copiedThemeName(list, theme.name)},
      after: theme.id,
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

  const remove = (theme: ThemeFile): void => {
    setQuestion(null);
    if (model.dirtyThemeId === theme.id) model.discard();
    run({kind: 'delete', id: theme.id});
  };
  const checkDelete = async (theme: ThemeFile): Promise<void> => {
    const api = window.llp;
    if (
      !api ||
      checking.current ||
      question ||
      reason !== undefined ||
      builtInTheme(theme.id) !== undefined
    ) {
      return;
    }
    const unchanged = model.guardInteraction();
    checking.current = true;
    try {
      const count = await countThemeSlides(api, theme.id);
      if (!unchanged()) return;
      if (count === 0) remove(theme);
      else setQuestion({theme, count});
    } finally {
      checking.current = false;
    }
  };

  return {
    addReason,
    duplicate,
    /** Adds a new theme of a purpose after that purpose's default. */
    add: (purpose: SlidePurpose): void => {
      if (list === null) return;
      run({
        kind: 'add',
        theme: newTheme(list, purpose, newId()),
        after: themeFor(list, purpose).id,
      });
    },
    move: (id: ThemeId, before: ThemeId | null): void =>
      run({kind: 'move', id, before}),
    rename: (id: ThemeId, name: string): Promise<boolean> =>
      execute({kind: 'rename', id, name}),
    question,
    cancelDelete: () => setQuestion(null),
    confirmDelete: () => {
      if (question) remove(question.theme);
    },
    requestDelete: (theme: ThemeFile): void => {
      checkDelete(theme).catch(model.reportError);
    },
    makeDefault: (id: ThemeId): void => run({kind: 'default', id}),
    /** Puts a built-in theme back as it came, dropping unsaved changes. */
    restore: (id: ThemeId): void => {
      if (model.dirtyThemeId === id) model.discard();
      run({kind: 'restore', id});
    },
    isDefault: (theme: ThemeFile): boolean =>
      list !== null && themeFor(list, theme.purpose).id === theme.id,
  };
}
