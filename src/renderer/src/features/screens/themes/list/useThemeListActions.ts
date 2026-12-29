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
    requestDelete: (theme: ThemeFile): void => {
      if (!window.llp || reason !== undefined || builtInTheme(theme.id)) return;
      if (model.dirtyThemeId === theme.id) model.discard();
      const save = execute(() => ({kind: 'delete', id: theme.id}));
      model.pendingDelete.track(save);
      save.catch(model.reportError);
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
