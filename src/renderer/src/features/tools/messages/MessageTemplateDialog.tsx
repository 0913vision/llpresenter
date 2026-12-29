import {useState, type JSX} from 'react';
import {NAME_LIMIT} from '@core/schema/common/primitives';
import type {Screen} from '@core/schema/screens/screens';
import type {MessageTemplate} from '@core/schema/tools/messages';
import {
  MAX_MESSAGE_CHARACTERS,
  MISSING_TARGET_REASON,
  selectedScreens,
} from '@core/overlays';
import {SelectMenu} from '@renderer/ui/choices/SelectMenu';
import {nameReason} from '@renderer/ui/fields/nameReason';
import {TextArea} from '@renderer/ui/fields/TextArea';
import {TextField} from '@renderer/ui/fields/TextField';
import {Properties, PropertyRow} from '@renderer/ui/panels/PropertyRow';
import {Dialog} from '@renderer/ui/popups/Dialog';
import {DisplayTimeRow} from '../DisplayTimeRow';
import {ScreenTargetsRow, screenTargetsOrAll} from '../ScreenTargetsRow';
import {initialMessageTargets} from '../initialTargets';
import {messageTextReason, type MessageFields} from './messageEdits';

/** Which dialog is open: 새 메시지, or 메시지 수정 of one template. */
export type MessageEditor =
  | {readonly kind: 'add'}
  | {readonly kind: 'edit'; readonly item: MessageTemplate};

/** Every field of the dialog, as a new template starts or as `item` has it. */
type DialogFields = Required<Omit<MessageFields, 'duration'>> & {
  readonly duration: number | null;
};

function startFields(
  editor: MessageEditor,
  screens: readonly Screen[],
): DialogFields {
  if (editor.kind === 'add') {
    return {
      name: '',
      text: '',
      icon: 'msg',
      targets: initialMessageTargets('message', screens),
      duration: null,
    };
  }
  const {item} = editor;
  return {
    name: item.name,
    text: item.text,
    icon: item.icon,
    targets: item.targets ?? 'all',
    duration: item.duration ?? null,
  };
}

/** The 새 메시지 and 메시지 수정 dialog. */
export function MessageTemplateDialog({
  editor,
  screens,
  locked,
  onCancel,
  onSave,
}: {
  readonly editor: MessageEditor;
  readonly screens: readonly Screen[];
  readonly locked: boolean;
  readonly onCancel: () => void;
  readonly onSave: (fields: MessageFields) => void;
}): JSX.Element {
  const [fields, setFields] = useState(() => startFields(editor, screens));
  const change = (patch: Partial<DialogFields>): void =>
    setFields(current => ({...current, ...patch}));
  const targetProblem =
    fields.targets !== 'all' &&
    selectedScreens(fields.targets, screens).length === 0
      ? MISSING_TARGET_REASON
      : undefined;
  const nameProblem = nameReason(fields.name, NAME_LIMIT);
  const textReason = messageTextReason(fields.text);
  // NOTE(0913vision): A blank field is not marked; 만들기 stays off and says
  // why, as in the other creation dialogs.
  const nameShown = fields.name.trim() === '' ? undefined : nameProblem;
  const textShown = fields.text.trim() === '' ? undefined : textReason;
  return (
    <Dialog
      title={editor.kind === 'add' ? '새 메시지' : '메시지 수정'}
      size="m"
      onCancel={onCancel}
      primary={{
        label: editor.kind === 'add' ? '만들기' : '확인',
        disabled:
          locked ||
          targetProblem !== undefined ||
          nameProblem !== undefined ||
          textReason !== undefined,
        title: targetProblem ?? nameProblem ?? textReason,
        onSelect: () => onSave(fields),
      }}
    >
      <Properties placement="window">
        <PropertyRow label="이름">
          {({controlId}) => (
            <TextField
              id={controlId}
              block
              value={fields.name}
              onChange={name => change({name})}
              maxLength={NAME_LIMIT}
              readOnly={locked}
              invalid={nameShown !== undefined}
              invalidReason={nameShown}
            />
          )}
        </PropertyRow>
        <PropertyRow label="문구" alignTop>
          {({controlId}) => (
            <TextArea
              id={controlId}
              value={fields.text}
              onChange={text => change({text})}
              maxLength={MAX_MESSAGE_CHARACTERS}
              readOnly={locked}
              invalid={textShown !== undefined}
              invalidReason={textShown}
            />
          )}
        </PropertyRow>
        <PropertyRow label="아이콘">
          {({controlId}) => (
            <SelectMenu
              id={controlId}
              value={fields.icon}
              disabled={locked}
              options={[
                {value: 'msg', label: '메시지'},
                {value: 'user', label: '사람'},
              ]}
              onChange={icon => change({icon})}
            />
          )}
        </PropertyRow>
        <ScreenTargetsRow
          screens={screens}
          targets={fields.targets}
          locked={locked}
          onChange={targets =>
            change({targets: screenTargetsOrAll(targets, screens)})
          }
        />
        <DisplayTimeRow
          duration={fields.duration}
          saved={editor.kind === 'edit' ? (editor.item.duration ?? null) : null}
          locked={locked}
          onChange={duration => change({duration})}
        />
      </Properties>
    </Dialog>
  );
}
