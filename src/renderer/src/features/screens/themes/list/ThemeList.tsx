import {themeFonts} from '@core/theme';
import {missingFontReason} from '../../fonts/fontAvailability';
import {useFontCatalog} from '../../fonts/useFontCatalog';
import {useMemo, useState, type JSX} from 'react';
import {
  slidePurposes,
  THEME_FILE_LIMITS,
  type ThemeFile,
} from '@core/schema/screens/theme';
import {AlertDialog} from '@renderer/ui/popups/AlertDialog';
import {IconButton} from '@renderer/ui/buttons/IconButton';
import {Menu} from '@renderer/ui/menus/Menu';
import {
  Panel,
  PanelActions,
  PanelHeader,
  PanelTitle,
} from '@renderer/ui/panels/Panel';
import {useMenuHandoff} from '@renderer/ui/menus/useMenuHandoff';
import {ChoiceRows} from './ChoiceRows';
import {purposeNames} from '../themeNames';
import {ThemeRowMenu} from './ThemeRowMenu';
import type {ThemeModel} from '../useThemeEditor';
import {useThemeListActions} from './useThemeListActions';
import styles from '../Themes.module.css';
import {type MenuAnchor} from '@renderer/ui/menus/menuModel';

/** 기본 on the default theme of its purpose, else the purpose a renamed theme is for. */
function ThemeTag({
  theme,
  isDefault,
}: {
  readonly theme: ThemeFile;
  readonly isDefault: boolean;
}): JSX.Element {
  return (
    <span className={styles.tags}>
      {isDefault ? (
        <span className={styles.tag}>기본</span>
      ) : theme.name === purposeNames[theme.purpose] ? null : (
        <span className={styles.tag}>{purposeNames[theme.purpose]}</span>
      )}
    </span>
  );
}

/** The list of themes; the one on air as `liveId` is marked as in use. */
export function ThemeList({
  model,
  liveId,
}: {
  readonly model: ThemeModel;
  readonly liveId: string | undefined;
}): JSX.Element {
  const {list, reason} = model;
  const fonts = useFontCatalog();
  const warnings = useMemo(() => {
    const reasons = new Map<string, string>();
    for (const theme of list?.themes ?? []) {
      const warning = missingFontReason(themeFonts(theme), fonts);
      if (warning) reasons.set(theme.id, warning);
    }
    return reasons;
  }, [list, fonts]);
  const [menu, setMenu] = useState<{
    readonly theme: ThemeFile;
    readonly anchor: MenuAnchor;
  } | null>(null);
  const [adding, setAdding] = useState<HTMLElement | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const actions = useThemeListActions(model);
  const rename = (theme: ThemeFile): void => {
    if (reason !== undefined) return;
    model.chooseTheme(theme.id);
    setRenaming(theme.id);
  };
  const renameAfterMenu = useMenuHandoff<ThemeFile>(menu !== null, rename);
  const deleteAfterMenu = useMenuHandoff<ThemeFile>(
    menu !== null,
    actions.requestDelete,
  );
  const choices = list?.themes ?? [];
  const find = (id: string | null): ThemeFile | undefined =>
    choices.find(theme => theme.id === id);
  return (
    <>
      <Panel rowId="theme.list" label="테마 목록" className={styles.themeList}>
        <PanelHeader>
          <PanelTitle title="테마" />
          <PanelActions>
            <IconButton
              icon="plus"
              label="새 테마"
              disabled={actions.addReason !== undefined}
              title={actions.addReason}
              onClick={event => setAdding(event.currentTarget)}
            />
          </PanelActions>
        </PanelHeader>
        <ChoiceRows
          choices={choices}
          warnings={warnings}
          selected={model.theme?.id}
          focusCreated={model.dialog === null ? model.focusCreated : undefined}
          inUse={new Set(liveId === undefined ? [] : [liveId])}
          modified={
            new Set(model.dirtyThemeId === null ? [] : [model.dirtyThemeId])
          }
          label="테마"
          onSelect={id => {
            const theme = find(id);
            if (theme !== undefined) model.chooseTheme(theme.id);
          }}
          canMove={() => reason === undefined}
          onMove={(id, before) => {
            const source = find(id);
            if (source !== undefined) {
              actions.move(source.id, find(before)?.id ?? null);
            }
          }}
          onRename={rename}
          onDelete={actions.requestDelete}
          onMenu={(theme, anchor) => {
            model.chooseTheme(theme.id);
            setMenu({theme, anchor});
          }}
          renaming={
            renaming === null
              ? null
              : {
                  id: renaming,
                  handlers: {
                    cancelBlank: true,
                    maxLength: THEME_FILE_LIMITS.name,
                    onCommit: async name => {
                      const theme = find(renaming);
                      return theme === undefined
                        ? false
                        : actions.rename(theme.id, name);
                    },
                    onClose: () => setRenaming(null),
                  },
                }
          }
          rowEnd={theme => (
            <ThemeTag theme={theme} isDefault={actions.isDefault(theme)} />
          )}
        />
      </Panel>
      {actions.question && (
        <AlertDialog
          icon="trash"
          tone="error"
          title="테마를 삭제하시겠습니까?"
          meta={[
            `이 테마를 쓰는 슬라이드가 ${actions.question.count}장 있습니다. 삭제하면 그 슬라이드는 기본 테마로 보입니다.`,
          ]}
          initialFocus="cancel"
          onCancel={actions.cancelDelete}
          actions={[
            {label: '삭제', primary: true, onSelect: actions.confirmDelete},
          ]}
        />
      )}
      {menu === null ? null : (
        <ThemeRowMenu
          theme={menu.theme}
          anchor={menu.anchor}
          actions={{
            isDefault: actions.isDefault(menu.theme),
            reason,
            addReason: actions.addReason,
            makeDefault: () => actions.makeDefault(menu.theme.id),
            duplicate: () => actions.duplicate(menu.theme),
            rename: () => renameAfterMenu(menu.theme),
            restore: () => actions.restore(menu.theme.id),
            remove: () => {
              deleteAfterMenu(menu.theme);
              setMenu(null);
            },
          }}
          onClose={() => setMenu(null)}
        />
      )}
      {adding === null || list === null ? null : (
        <Menu
          label="새 테마"
          anchor={{kind: 'element', element: adding}}
          entries={slidePurposes.map(purpose => ({
            kind: 'item',
            id: purpose,
            label: purposeNames[purpose],
            onSelect: () => actions.add(purpose),
          }))}
          onClose={() => setAdding(null)}
        />
      )}
    </>
  );
}
