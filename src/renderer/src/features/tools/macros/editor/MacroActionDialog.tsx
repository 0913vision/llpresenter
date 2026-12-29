import {useState, type JSX} from 'react';
import type {
  KnownMacroAction,
  MacroActionKind,
} from '@core/schema/tools/macros';
import {Dialog} from '@renderer/ui/popups/Dialog';
import {Properties, PropertyRow} from '@renderer/ui/panels/PropertyRow';
import {SelectMenu} from '@renderer/ui/choices/SelectMenu';
import {TextField} from '@renderer/ui/fields/TextField';
import {
  messageShows,
  prepareMacroAction,
  type MacroActionDraft,
} from '@core/macros';
import {
  MAX_MESSAGE_CHARACTERS,
  MISSING_TARGET_REASON,
  selectedScreens,
} from '@core/overlays';
import {MACRO_OPERATIONS} from '../actions/macroActionChoices';
import {ScreenTargetsRow, screenTargetsOrAll} from '../../ScreenTargetsRow';
import {initialMessageTargets} from '../../initialTargets';
import type {MacroTargetSources} from '../actions/macroTargets';
import {DisplayTimeRow} from '../../DisplayTimeRow';

/** One target a 동작 dialog offers for the kind it edits. */
export interface MacroActionChoice {
  readonly id: string;
  readonly name: string;
  readonly clearTarget?: 'layer' | 'prop' | undefined;
  readonly blanks?: readonly string[] | undefined;
  readonly text?: string | undefined;
}
/** The targets on offer, by 동작 kind. */
export type MacroActionChoices = Partial<
  Readonly<Record<MacroActionKind, readonly MacroActionChoice[]>>
>;

const modes: Partial<
  Readonly<
    Record<MacroActionKind, ReadonlyArray<{value: string; label: string}>>
  >
> = MACRO_OPERATIONS;
const defaultMode: Partial<Readonly<Record<MacroActionKind, string>>> = {
  prop: 'on',
  timer: 'start',
  audio: 'play',
};

/**
 * The dialog that adds or changes one 동작 of a macro; `locked` shows it without
 * letting it change.
 */
export function MacroActionDialog({
  kind,
  choices,
  screens,
  editing,
  initial,
  locked,
  onCancel,
  onSave,
}: {
  readonly kind: MacroActionKind;
  readonly choices: MacroActionChoices;
  readonly screens: MacroTargetSources['screens'];
  readonly editing: boolean;
  readonly initial?: MacroActionDraft | undefined;
  readonly locked: boolean;
  readonly onCancel: () => void;
  readonly onSave: (action: KnownMacroAction) => void;
}): JSX.Element {
  const [target, setTarget] = useState(initial?.target);
  const [operation, setOperation] = useState(
    initial?.operation ?? defaultMode[kind],
  );
  const [values, setValues] = useState<Readonly<Record<string, string>>>(
    initial?.values ?? {},
  );
  const [targets, setTargets] = useState<readonly string[] | 'all'>(() =>
    editing
      ? (initial?.targets ?? 'all')
      : initialMessageTargets('macro', screens),
  );
  const [duration, setDuration] = useState(initial?.duration ?? null);
  const options = choices[kind] ?? [];
  const selected = options.find(option => option.id === target);
  const modeOptions = modes[kind];
  const needsTarget =
    kind !== 'clearAll' && !(kind === 'audio' && operation !== 'play');
  const currentTargets =
    targets === 'all' ? 'all' : selectedScreens(targets, screens);
  const blanks = selected?.blanks ?? [];
  const valueOf = (name: string): string =>
    Object.hasOwn(values, name) ? (values[name] ?? '') : '';
  const draft: MacroActionDraft = {
    kind,
    target: selected?.id,
    operation,
    clearTarget: selected?.clearTarget,
    values: Object.fromEntries(blanks.map(name => [name, valueOf(name)])),
    targets: currentTargets,
    duration,
    transition: initial?.transition,
  };
  const action =
    kind === 'message' &&
    !messageShows(draft, {text: selected?.text, screens: screens.length})
      ? undefined
      : prepareMacroAction(draft);
  return (
    <Dialog
      title={editing ? '동작 수정' : '동작 추가'}
      size={kind === 'message' ? 'm' : 's'}
      onCancel={onCancel}
      primary={{
        label: editing ? '확인' : '추가',
        disabled: locked || !action,
        title: action
          ? undefined
          : kind === 'message' && currentTargets.length === 0
            ? MISSING_TARGET_REASON
            : '동작 설정을 확인하십시오.',
        onSelect: () => {
          if (action) onSave(action);
        },
      }}
    >
      <Properties placement="window">
        {kind === 'clearAll' ? (
          <PropertyRow label={'동작'}>
            {() => <span>{'모두 지우기'}</span>}
          </PropertyRow>
        ) : null}
        {modeOptions ? (
          <PropertyRow label="동작">
            {({controlId}) => (
              <SelectMenu
                id={controlId}
                block
                disabled={locked}
                value={operation}
                options={modeOptions}
                onChange={setOperation}
              />
            )}
          </PropertyRow>
        ) : null}
        {needsTarget ? (
          <PropertyRow label="대상">
            {({controlId}) => (
              <SelectMenu
                id={controlId}
                block
                disabled={locked || options.length === 0}
                value={selected?.id}
                valueText={
                  target && !selected
                    ? '동작의 대상을 찾을 수 없습니다.'
                    : undefined
                }
                options={options.map(option => ({
                  value: option.id,
                  label: option.name,
                }))}
                onChange={setTarget}
              />
            )}
          </PropertyRow>
        ) : null}
        {kind === 'message' ? (
          <>
            {blanks.map(name => (
              <PropertyRow key={name} label={name}>
                {({controlId}) => (
                  <TextField
                    id={controlId}
                    block
                    readOnly={locked}
                    maxLength={MAX_MESSAGE_CHARACTERS}
                    value={valueOf(name)}
                    onChange={value =>
                      setValues(old => ({...old, [name]: value}))
                    }
                  />
                )}
              </PropertyRow>
            ))}
            <ScreenTargetsRow
              screens={screens}
              targets={currentTargets}
              locked={locked}
              onChange={targets =>
                setTargets(screenTargetsOrAll(targets, screens))
              }
            />
            <DisplayTimeRow
              duration={duration}
              saved={initial?.duration ?? null}
              locked={locked}
              onChange={setDuration}
            />
          </>
        ) : null}
      </Properties>
    </Dialog>
  );
}
