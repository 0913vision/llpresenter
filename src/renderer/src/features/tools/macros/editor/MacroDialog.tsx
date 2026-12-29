import {useState, type JSX} from 'react';
import {
  draftMacroAction,
  prepareMacroAction,
  type MacroActionDraft,
} from '@core/macros';
import {NAME_LIMIT} from '@core/schema/common/primitives';
import {
  MACRO_FILE_LIMITS,
  isKnownMacroAction,
  type Macro,
  type MacroAction,
  type MacroActionKind,
  type KnownMacroAction,
} from '@core/schema/tools/macros';
import {limitReason} from '@core/common/limitReason';
import {Button} from '@renderer/ui/buttons/Button';
import {IconButton} from '@renderer/ui/buttons/IconButton';
import {TextField} from '@renderer/ui/fields/TextField';
import {nameReason} from '@renderer/ui/fields/nameReason';
import {MacroColorPicker} from '@renderer/ui/labels/LabelColorPicker';
import {Menu} from '@renderer/ui/menus/Menu';
import {useMenuHandoff} from '@renderer/ui/menus/useMenuHandoff';
import {Properties, PropertyRow} from '@renderer/ui/panels/PropertyRow';
import {Dialog, DialogBox} from '@renderer/ui/popups/Dialog';
import type {Notice} from '@renderer/ui/popups/notices';
import {MACRO_ACTIONS} from '../actions/macroActionCatalog';
import {MACRO_OPERATIONS} from '../actions/macroActionChoices';
import {macroTargetText} from '@renderer/platform/macroTargetText';
import {WarningMark} from '@renderer/ui/lists/WarningMark';
import {useMacroTargets} from '../actions/useMacroTargets';
import {
  macroActionName,
  macroAddActionChoices,
} from '../menu/macroActionMenuEntries';
import type {MacroDetails} from '../macroEdits';
import {MacroActionDialog, type MacroActionChoices} from './MacroActionDialog';
import {MacroIconDialog} from './MacroIconDialog';
import styles from './MacroDialog.module.css';

interface DraftAction {
  readonly key: string;
  readonly action: MacroAction;
}

interface ActionSettings {
  readonly draft: MacroActionDraft;
  readonly index?: number | undefined;
}

function actionLabels(
  action: MacroAction,
  targets: MacroActionChoices | undefined,
) {
  const target = macroActionName(action, targets);
  if (!isKnownMacroAction(action)) return {name: target, settings: ''};
  const name = MACRO_ACTIONS[action.kind].label;
  const draft = draftMacroAction(action);
  const operation =
    action.kind === 'timer' || action.kind === 'prop' || action.kind === 'audio'
      ? MACRO_OPERATIONS[action.kind].find(
          mode => mode.value === draft.operation,
        )?.label
      : undefined;
  const settings = [
    target === name || (action.kind === 'audio' && action.operation !== 'play')
      ? undefined
      : target,
    operation,
  ];
  return {name, settings: settings.filter(Boolean).join(', ')};
}

interface ActionRowProps {
  readonly action: MacroAction;
  readonly index: number;
  readonly count: number;
  readonly targets: MacroActionChoices | undefined;
  readonly warning: string | undefined;
  readonly locked: boolean;
  readonly onMove: (index: number, to: number) => void;
  readonly onEdit: (settings: ActionSettings) => void;
  readonly onRemove: (index: number) => void;
}

function ActionRow({
  action,
  index,
  count,
  targets,
  warning,
  locked,
  onMove,
  onEdit,
  onRemove,
}: ActionRowProps): JSX.Element {
  const {name, settings} = actionLabels(action, targets);
  const label = settings ? `${name}, ${settings}` : name;
  return (
    <li className={styles.action}>
      <div className={styles.actionText}>
        <span>{name}</span>
        {settings ? <span className={styles.settings}>{settings}</span> : null}
      </div>
      {warning ? <WarningMark reason={warning} /> : null}
      {isKnownMacroAction(action) ? (
        <IconButton
          icon="edit"
          label={`${label} 설정…`}
          disabled={locked || targets === undefined}
          onClick={() => onEdit({draft: draftMacroAction(action), index})}
        />
      ) : null}
      <IconButton
        icon="up"
        label={`${label} 위로 이동`}
        disabled={locked || index === 0}
        onClick={() => onMove(index, index - 1)}
      />
      <IconButton
        icon="down"
        label={`${label} 아래로 이동`}
        disabled={locked || index === count - 1}
        onClick={() => onMove(index, index + 1)}
      />
      <IconButton
        icon="trash"
        label={`${label} 삭제`}
        disabled={locked}
        onClick={() => onRemove(index)}
      />
    </li>
  );
}

/** Creates or edits a macro from one local draft. */
export function MacroDialog({
  item,
  mode,
  pendingAction,
  locked,
  onProblem,
  onCancel,
  onSave,
}: {
  readonly item: Macro;
  readonly pendingAction?: MacroActionKind | undefined;
  readonly mode: 'create-macro' | 'edit-macro';
  readonly locked: boolean;
  readonly onProblem: ((notice: Notice) => void) | undefined;
  readonly onCancel: () => void;
  readonly onSave: (details: MacroDetails) => void;
}): JSX.Element {
  const [name, setName] = useState(item.name);
  const [color, setColor] = useState(item.color);
  const [icon, setIcon] = useState(item.icon);
  const [actions, setActions] = useState<readonly DraftAction[]>(() =>
    item.actions.map((action, index) => ({key: String(index), action})),
  );
  const [menu, setMenu] = useState<HTMLButtonElement | null>(null);
  const [iconOpen, setIconOpen] = useState(false);
  const [actionSettings, setActionSettings] = useState<ActionSettings | null>(
    pendingAction === undefined ? null : {draft: {kind: pendingAction}},
  );
  const configureAfterMenu = useMenuHandoff<ActionSettings>(
    menu !== null,
    setActionSettings,
  );
  const targets = useMacroTargets(onProblem);
  const problem = nameReason(name, NAME_LIMIT);
  const draftActions = actions.map(row => row.action);
  const warnings = targets?.warnings({...item, actions: draftActions});
  const full = actions.length >= MACRO_FILE_LIMITS.actions;
  const addAction = (action: KnownMacroAction): void => {
    if (full) return;
    const row = {action, key: crypto.randomUUID()};
    setActions(old => [...old, row]);
  };
  const chooseAction = (draft: MacroActionDraft): void => {
    if (draft.kind === 'message') {
      configureAfterMenu({draft});
      return;
    }
    const action = prepareMacroAction(draft);
    if (action !== undefined) addAction(action);
  };
  const saveAction = (action: KnownMacroAction): void => {
    const index = actionSettings?.index;
    if (index === undefined) addAction(action);
    else {
      setActions(old =>
        old.map((row, position) =>
          position === index ? {...row, action} : row,
        ),
      );
    }
    setActionSettings(null);
  };
  const moveAction = (index: number, to: number): void => {
    setActions(old => {
      const row = old[index];
      if (row === undefined || to < 0 || to >= old.length) return old;
      return old.toSpliced(index, 1).toSpliced(to, 0, row);
    });
  };
  return (
    <>
      <Dialog
        title={mode === 'create-macro' ? '새 매크로' : '매크로 수정'}
        size="m"
        onCancel={onCancel}
        bodyClassName={styles.body}
        primary={{
          label: mode === 'create-macro' ? '만들기' : '확인',
          disabled: locked || problem !== undefined,
          title: problem,
          onSelect: () => {
            onSave({
              name: name.trim(),
              color,
              icon,
              actions: draftActions,
            });
          },
        }}
      >
        <Properties placement="window">
          <PropertyRow label="이름">
            {({controlId}) => (
              <TextField
                id={controlId}
                block
                maxLength={NAME_LIMIT}
                readOnly={locked}
                value={name}
                onChange={setName}
                invalid={problem !== undefined}
                invalidReason={problem}
              />
            )}
          </PropertyRow>
          <PropertyRow label="색">
            {() => (
              <MacroColorPicker
                label="색"
                value={color}
                onChange={setColor}
                disabled={locked}
              />
            )}
          </PropertyRow>
          <PropertyRow label="아이콘">
            {({controlId}) => (
              <IconButton
                id={controlId}
                icon={icon}
                label="아이콘 바꾸기…"
                disabled={locked}
                onClick={() => setIconOpen(true)}
              />
            )}
          </PropertyRow>
        </Properties>
        <DialogBox title="동작">
          <ol className={styles.list}>
            {actions.map(({key, action}, index) => (
              <ActionRow
                key={key}
                action={action}
                warning={macroTargetText(warnings?.[index] ?? [])}
                index={index}
                count={actions.length}
                targets={targets?.choices}
                locked={locked}
                onMove={moveAction}
                onEdit={setActionSettings}
                onRemove={index => setActions(old => old.toSpliced(index, 1))}
              />
            ))}
          </ol>
        </DialogBox>
        <Button
          icon="plus"
          aria-haspopup="menu"
          aria-expanded={menu !== null}
          disabled={locked || full}
          title={
            full ? limitReason('동작', MACRO_FILE_LIMITS.actions) : undefined
          }
          onClick={event => setMenu(event.currentTarget)}
        >
          동작 추가
        </Button>
        {menu === null ? null : (
          <Menu
            label="동작 추가"
            anchor={{kind: 'element', element: menu}}
            onClose={() => setMenu(null)}
            entries={macroAddActionChoices(
              {
                item: {...item, actions: draftActions},
                locked,
                targets: targets?.choices,
              },
              chooseAction,
            )}
          />
        )}
      </Dialog>
      {!iconOpen ? null : (
        <MacroIconDialog
          value={icon}
          locked={locked}
          close={() => setIconOpen(false)}
          save={value => {
            setIcon(value);
            setIconOpen(false);
          }}
        />
      )}
      {actionSettings === null || targets === null ? null : (
        <MacroActionDialog
          kind={actionSettings.draft.kind}
          editing={actionSettings.index !== undefined}
          initial={actionSettings.draft}
          choices={targets.choices}
          screens={targets.screens}
          locked={locked}
          onCancel={() => setActionSettings(null)}
          onSave={saveAction}
        />
      )}
    </>
  );
}
