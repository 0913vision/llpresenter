import type {JSX} from 'react';
import {subjectParticle} from '@core/common/korean';
import {SCREEN_KIND_ORDER} from '@core/schema/screens/screens';
import {THEME_FILE_LIMITS, type ThemeFile} from '@core/schema/screens/theme';
import {KIND_NAMES} from '@core/screens';
import {copiedThemeName, lostThemeBoxes} from '@core/theme';
import {AlertDialog} from '@renderer/ui/popups/AlertDialog';
import {
  USAGE_LOADING,
  USAGE_UNAVAILABLE,
  usageMeta as usageLine,
} from '@renderer/ui/text/usageText';
import {RenameDialog} from '@renderer/ui/popups/RenameDialog';
import {themeProblems} from '../themeNames';
import type {ThemeModel} from '../useThemeEditor';
import {useThemeUsage, type ThemeUsage} from './useThemeUsage';

function usageMeta(usage: ThemeUsage): readonly string[] {
  if (usage === 'loading') return [USAGE_LOADING];
  if (usage === 'failed') return [USAGE_UNAVAILABLE];
  return usageLine(usage, '예배 순서 항목');
}

function lostBoxLines(model: ThemeModel, theme: ThemeFile): readonly string[] {
  const saved = model.document?.value.themes.find(
    entry => entry.id === theme.id,
  );
  if (saved === undefined) return [];
  const {screens} = model;
  return [...lostThemeBoxes(saved, theme, screens)].flatMap(([key, names]) => {
    const kind = SCREEN_KIND_ORDER.find(entry => entry === key);
    const name =
      kind === undefined
        ? screens.find(screen => screen.id === key)?.name
        : KIND_NAMES[kind];
    const last = names.at(-1);
    if (name === undefined || last === undefined) return [];
    const label = name.endsWith(' 화면') ? name : `${name} 화면`;
    const boxes = names.map(box => `‘${box}’`).join(', ');
    return [`${label}에 ${boxes}${subjectParticle(last)} 나오지 않게 됩니다.`];
  });
}

/** The questions of 저장, 다른 이름으로 저장…, and leaving with unsaved edits. */
export function ThemeSaveDialogs({
  model,
}: {
  readonly model: ThemeModel;
}): JSX.Element | null {
  const {dialog, theme, list, saving} = model;
  const usage = useThemeUsage(theme?.id, dialog?.kind === 'overwrite');
  if (dialog === null || theme === undefined || list === null) return null;
  if (dialog.kind === 'saveAs') {
    const taken = new Set(list.themes.map(entry => entry.name));
    return (
      <RenameDialog
        title="다른 이름으로 저장"
        label="테마 이름"
        name={copiedThemeName(list, theme.name)}
        rename={{
          maxLength: THEME_FILE_LIMITS.name,
          commitsUnchanged: true,
          validate: name => (taken.has(name) ? themeProblems.taken : undefined),
          onCommit: async name => {
            const id = await model.saveAs(theme.id, name);
            if (id !== undefined) model.chooseSaved(id);
            return id !== undefined;
          },
          onClose: model.closeDialog,
        }}
      />
    );
  }
  const warnings = lostBoxLines(model, theme);
  if (dialog.kind === 'overwrite') {
    return (
      <AlertDialog
        icon="layers"
        title={`‘${theme.name}’ 테마를 덮어쓰시겠습니까?`}
        metaLines={warnings}
        meta={usageMeta(usage)}
        onCancel={model.closeDialog}
        actions={[
          {
            label: '덮어쓰기',
            primary: true,
            disabled: saving,
            onSelect: model.confirmOverwrite,
          },
        ]}
      />
    );
  }
  return (
    <AlertDialog
      icon="layers"
      title={`‘${theme.name}’ 테마의 변경을 저장하시겠습니까?`}
      metaLines={warnings}
      onCancel={model.closeDialog}
      actions={[
        {
          label: '저장 안 함',
          disabled: saving,
          onSelect: () => model.discardAndLeave(dialog.proceed),
        },
        {
          label: '저장',
          primary: true,
          disabled: saving,
          onSelect: () => model.saveAndLeave(dialog.proceed),
        },
      ]}
    />
  );
}
