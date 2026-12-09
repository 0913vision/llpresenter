import {useState, type JSX} from 'react';
import {subjectParticle} from '@core/common/korean';
import {SCREEN_KIND_ORDER} from '@core/schema/screens/screens';
import {THEME_FILE_LIMITS, type ThemeFile} from '@core/schema/screens/theme';
import {KIND_NAMES} from '@core/screens';
import {
  copiedThemeName,
  lostThemeBoxes,
  resolveThemeScreen,
  templateTokens,
} from '@core/theme';
import {AlertDialog} from '@renderer/ui/popups/AlertDialog';
import {Button} from '@renderer/ui/buttons/Button';
import {
  USAGE_LOADING,
  USAGE_UNAVAILABLE,
  usageMeta as usageLine,
} from '@renderer/ui/text/usageText';
import {RenameDialog} from '@renderer/ui/popups/RenameDialog';
import {themeProblems} from '../themeNames';
import type {ThemeModel} from '../useThemeEditor';
import {useThemeUsage, type ThemeUsage} from './useThemeUsage';
import styles from './ThemeWarning.module.css';

const draft: unknown = import.meta.env.LLP_DRAFT_THEME_WARNING;

function usageMeta(usage: ThemeUsage): readonly string[] {
  if (usage === 'loading') return [USAGE_LOADING];
  if (usage === 'failed') return [USAGE_UNAVAILABLE];
  return usageLine(usage, '예배 순서 항목');
}

function lostFacts(model: ThemeModel, theme: ThemeFile) {
  const saved = model.document?.value.themes.find(
    entry => entry.id === theme.id,
  );
  if (saved === undefined) return [];
  return [...lostThemeBoxes(saved, theme, model.screens)].flatMap(
    ([key, names]) => {
      const kind = SCREEN_KIND_ORDER.find(entry => entry === key);
      const screen = model.screens.find(entry =>
        kind === undefined ? entry.id === key : entry.kind === kind,
      );
      const name = kind === undefined ? screen?.name : KIND_NAMES[kind];
      if (name === undefined) return [];
      const label = name.endsWith(' 화면') ? name : `${name} 화면`;
      const layout =
        screen === undefined
          ? kind === undefined
            ? undefined
            : resolveThemeScreen(saved, {kind})?.layout
          : resolveThemeScreen(saved, screen)?.layout;
      return names.map(box => {
        const element = layout?.elements.findLast(
          item =>
            item.kind === 'text' &&
            templateTokens([
              ...item.content,
              ...(item.empty?.content ?? []),
            ]).has(box),
        );
        return {label, box, screen, element};
      });
    },
  );
}

function SaveQuestion({
  model,
  theme,
}: {
  readonly model: ThemeModel;
  readonly theme: ThemeFile;
}): JSX.Element {
  const {dialog, saving} = model;
  const facts = lostFacts(model, theme);
  const enabled =
    (draft === 'a' || draft === 'b' || draft === 'c') && facts.length > 0;
  const [stage, setStage] = useState<'question' | 'warning' | 'overwrite'>(
    dialog?.kind === 'overwrite' && enabled ? 'warning' : 'question',
  );
  const usage = useThemeUsage(
    theme.id,
    dialog?.kind === 'overwrite' || stage === 'overwrite',
  );
  if (dialog === null || dialog.kind === 'saveAs') {
    throw new Error('Missing save question');
  }
  const proceed = dialog.kind === 'leave' ? dialog.proceed : undefined;
  const save = (): void => {
    if (proceed === undefined) model.confirmOverwrite();
    else model.saveAndLeave(proceed);
  };
  if (stage === 'warning') {
    const screens = [
      ...new Set(facts.map(fact => fact.label.replace(/ 화면$/, ''))),
    ];
    const boxes = [...new Set(facts.map(fact => fact.box))];
    const last = boxes.at(-1) ?? '';
    const title = `저장하면 ${screens.join(', ')} 화면에 ${boxes.map(box => `‘${box}’`).join(', ')}${subjectParticle(last)} 나오지 않습니다.`;
    const meta = facts.map(
      fact =>
        `‘${theme.name}’ 테마의 ${fact.label} 문구에 {${fact.box}}${subjectParticle(fact.box)} 없습니다.`,
    );
    return (
      <AlertDialog
        key="warning"
        icon="warning"
        tone={draft === 'c' ? 'error' : 'warning'}
        title={draft === 'b' ? '저장하면 나오지 않는 글이 있습니다.' : title}
        meta={draft === 'b' ? [] : meta}
        initialFocus="cancel"
        onCancel={model.closeDialog}
        actions={[
          {
            label: '그래도 저장',
            primary: true,
            onSelect: () => setStage('overwrite'),
          },
        ]}
        list={
          draft !== 'b'
            ? undefined
            : {
                label: '나오지 않는 글',
                children: facts.map(fact => (
                  <div className={styles.row} key={`${fact.label}:${fact.box}`}>
                    <span>{fact.label}</span>
                    <span className={styles.value}>‘{fact.box}’</span>
                    <Button
                      onClick={() => {
                        if (
                          fact.screen !== undefined &&
                          fact.element !== undefined
                        ) {
                          model.findElement(fact.screen.id, fact.element.id);
                        }
                        model.closeDialog();
                      }}
                    >
                      찾기
                    </Button>
                  </div>
                )),
              }
        }
      />
    );
  }
  if (dialog.kind === 'overwrite' || stage === 'overwrite') {
    return (
      <AlertDialog
        key="overwrite"
        icon="layers"
        title={`‘${theme.name}’ 테마를 덮어쓰시겠습니까?`}
        meta={usageMeta(usage)}
        onCancel={model.closeDialog}
        actions={[
          {label: '덮어쓰기', primary: true, disabled: saving, onSelect: save},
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
            if (enabled) setStage('warning');
            else model.saveAndLeave(dialog.proceed);
          },
        },
      ]}
    />
  );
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
  return <SaveQuestion key={dialog.kind} model={model} theme={theme} />;
}
