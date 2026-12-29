import {useState, type JSX} from 'react';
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

interface SaveWarning {
  readonly title: string;
  readonly meta: readonly string[];
}

type SaveQuestionDialog = Exclude<
  NonNullable<ThemeModel['dialog']>,
  {kind: 'saveAs'}
>;

function saveWarning(model: ThemeModel, theme: ThemeFile): SaveWarning | null {
  const saved = model.document?.value.themes.find(
    entry => entry.id === theme.id,
  );
  if (saved === undefined) return null;
  const {screens} = model;
  const losses = [...lostThemeBoxes(saved, theme, screens)].flatMap(
    ([key, boxes]) => {
      const kind = SCREEN_KIND_ORDER.find(entry => entry === key);
      const name =
        kind === undefined
          ? screens.find(screen => screen.id === key)?.name
          : KIND_NAMES[kind];
      return name === undefined
        ? []
        : [{name: name.replace(/ 화면$/u, ''), boxes}];
    },
  );
  const names = [...new Set(losses.map(loss => loss.name))].join(', ');
  const boxes = [...new Set(losses.flatMap(loss => loss.boxes))];
  const last = boxes.at(-1);
  if (last === undefined) return null;
  const quotedBoxes = boxes.map(box => `‘${box}’`).join(', ');
  return {
    title: `저장하면 ${names} 화면에 ${quotedBoxes}${subjectParticle(last)} 나오지 않습니다.`,
    meta: losses.map(loss => {
      const tokens = loss.boxes.map(box => `{${box}}`).join(', ');
      return `‘${theme.name}’ 테마의 ${loss.name} 화면 문구에 ${tokens}${subjectParticle(loss.boxes.at(-1) ?? '')} 없습니다.`;
    }),
  };
}

/** The questions of 저장, 다른 이름으로 저장…, and leaving with unsaved edits. */
export function ThemeSaveDialogs({
  model,
}: {
  readonly model: ThemeModel;
}): JSX.Element | null {
  const {dialog, theme, list} = model;
  if (dialog === null || theme === undefined || list === null) return null;
  if (dialog.kind === 'saveAs') {
    const taken = new Set(list.themes.map(entry => entry.name));
    return (
      <RenameDialog
        title="다른 이름으로 저장"
        primaryLabel="저장"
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
  return (
    <SaveQuestion
      key={dialog.kind}
      model={model}
      theme={theme}
      dialog={dialog}
    />
  );
}

function SaveQuestion({
  model,
  theme,
  dialog,
}: {
  readonly model: ThemeModel;
  readonly theme: ThemeFile;
  readonly dialog: SaveQuestionDialog;
}): JSX.Element {
  const [step, setStep] = useState<'question' | 'leaveWarning' | 'overwrite'>(
    'question',
  );
  const {saving} = model;
  const warning = step === 'overwrite' ? null : saveWarning(model, theme);
  const usage = useThemeUsage(
    theme.id,
    dialog.kind === 'overwrite' && warning === null,
  );

  if (
    warning !== null &&
    (dialog.kind === 'overwrite' || step === 'leaveWarning')
  ) {
    return (
      <AlertDialog
        key="warning"
        icon="warning"
        tone="error"
        title={warning.title}
        meta={warning.meta}
        initialFocus="cancel"
        onCancel={model.closeDialog}
        actions={[
          {
            label: '그래도 저장',
            primary: true,
            disabled: saving,
            onSelect: () => {
              if (dialog.kind === 'leave') model.saveAndLeave(dialog.proceed);
              else setStep('overwrite');
            },
          },
        ]}
      />
    );
  }
  if (dialog.kind === 'overwrite') {
    return (
      <AlertDialog
        key="overwrite"
        icon="layers"
        title={`‘${theme.name}’ 테마를 덮어쓰시겠습니까?`}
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
      key="leave"
      icon="layers"
      title={`‘${theme.name}’ 테마의 변경을 저장하시겠습니까?`}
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
          onSelect: () => {
            if (warning === null) model.saveAndLeave(dialog.proceed);
            else setStep('leaveWarning');
          },
        },
      ]}
    />
  );
}
