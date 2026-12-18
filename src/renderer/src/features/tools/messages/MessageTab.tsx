import {useScreenList} from '@renderer/platform/screens/useScreenList';
import {useWindowShortcuts} from '@renderer/platform/shortcuts/windowShortcuts';
import {
  memo,
  useState,
  type Dispatch,
  type SetStateAction,
  type JSX,
} from 'react';
import type {MessageTemplate} from '@core/schema/tools/messages';
import type {Screen} from '@core/schema/screens/screens';
import {
  messageBlankNames,
  MAX_MESSAGE_CHARACTERS,
  currentMessageTargets,
  prepareMessage,
  type DraftTargets,
} from '@core/overlays';
import {useSettingsDocument} from '@renderer/platform/documents/useSettingsDocument';
import {sendLive} from '@renderer/session/live';
import {Button} from '@renderer/ui/buttons/Button';
import {ListRow} from '@renderer/ui/lists/ListRow';
import {Properties, PropertyRow} from '@renderer/ui/panels/PropertyRow';
import {TextField} from '@renderer/ui/fields/TextField';
import type {Notice} from '@renderer/ui/popups/notices';
import {StageMessageSection} from '../stage/StageControls';
import styles from './MessageTab.module.css';
import {MessageEditing} from './MessageEditing';
import {ActiveMessages} from './ActiveMessages';
import {ScreenTargetsRow} from '../ScreenTargetsRow';
import {DisplayTimeRow} from '../DisplayTimeRow';
import {ListBox} from '@renderer/ui/lists/ListBox';
import {MessageDraftList} from './MessageDraftList';

function Sentence({text}: {readonly text: string}): JSX.Element {
  const names = messageBlankNames(text);
  const parts = text.slice(0, MAX_MESSAGE_CHARACTERS).split(/(\{[^{}]+\})/gu);
  return (
    <span className={styles.sentence}>
      {parts.map((part, index) =>
        part.startsWith('{') &&
        part.endsWith('}') &&
        names.includes(part.slice(1, -1)) ? (
          <span key={index} className={styles.blank}>
            {part.slice(1, -1)}
          </span>
        ) : (
          part
        ),
      )}
    </span>
  );
}

const BlankField = memo(
  ({
    name,
    value,
    setValues,
  }: {
    readonly name: string;
    readonly value: string;
    readonly setValues: Dispatch<SetStateAction<ReadonlyMap<string, string>>>;
  }): JSX.Element => (
    <PropertyRow label={name.trim() || '빈칸'}>
      {({controlId}) => (
        <TextField
          id={controlId}
          block
          value={value}
          maxLength={MAX_MESSAGE_CHARACTERS}
          onChange={value =>
            setValues(current => new Map(current).set(name, value))
          }
        />
      )}
    </PropertyRow>
  ),
);

const TemplateRow = memo(
  ({template}: {readonly template: MessageTemplate}): JSX.Element => (
    <ListRow
      value={template.id}
      title={template.name || '이름 없음'}
      icon={template.icon}
      sub={[<Sentence key="sentence" text={template.text} />]}
    />
  ),
);

function Composer({
  template,
  screens,
}: {
  readonly template: MessageTemplate;
  readonly screens: readonly Screen[];
}): JSX.Element {
  const [values, setValues] = useState<ReadonlyMap<string, string>>(new Map());
  const [selectedTargets, setTargets] = useState<DraftTargets>(
    template.targets ?? 'all',
  );
  const [duration, setDuration] = useState<number | null>(
    template.duration ?? null,
  );
  const targets = currentMessageTargets(selectedTargets, screens);
  const ready = prepareMessage({
    template,
    values,
    targets,
    screenCount: screens.length,
  });
  const send = (): void => {
    if (ready.reason === undefined) {
      sendLive({
        type: 'message.send',
        text: ready.text,
        targets,
        duration,
      });
    }
  };
  useWindowShortcuts([{id: 'message.send', run: send}]);
  return (
    <>
      <div className={styles.composer}>
        <Properties>
          {messageBlankNames(template.text).map(name => (
            <BlankField
              key={name}
              name={name}
              value={values.get(name) ?? ''}
              setValues={setValues}
            />
          ))}
          <ScreenTargetsRow
            screens={screens}
            targets={targets}
            onChange={setTargets}
          />
          <DisplayTimeRow
            duration={duration}
            label="메시지 표시 시간"
            saved={template.duration}
            onChange={setDuration}
          />
        </Properties>
        <output className={styles.preview} aria-label="메시지 미리보기">
          {ready.text}
        </output>
      </div>
      <div className={styles.actions}>
        <Button
          variant="primary"
          disabled={ready.reason !== undefined}
          title={ready.reason}
          onKeyDown={event => {
            if (event.key === 'Enter' && event.repeat) {
              event.preventDefault();
              event.stopPropagation();
            }
          }}
          onClick={send}
        >
          보내기
        </Button>
      </div>
    </>
  );
}

/** The 메시지 tab of the 진행 tools: the message templates. */
export function MessageTab({
  onProblem,
}: {
  readonly onProblem?: ((notice: Notice) => void) | undefined;
}): JSX.Element {
  const draft =
    new URLSearchParams(window.location.search).get('messageDraft') ??
    localStorage.getItem('messageDraft');
  const messages = useSettingsDocument('messages', '메시지', onProblem);
  const screens = useScreenList(onProblem);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected =
    messages?.value.templates.find(template => template.id === selectedId) ??
    messages?.value.templates[0];
  return (
    <MessageEditing
      document={messages}
      draft={draft ?? undefined}
      screens={screens ?? []}
      onProblem={onProblem}
      onSelect={setSelectedId}
      beforeList={
        <>
          <StageMessageSection onProblem={onProblem} />
          {draft ? null : <ActiveMessages />}
        </>
      }
      afterList={
        draft || selected === undefined ? null : (
          <Composer
            key={JSON.stringify([
              selected.id,
              selected.text,
              selected.targets ?? 'all',
              selected.duration ?? null,
            ])}
            template={selected}
            screens={screens ?? []}
          />
        )
      }
    >
      {draft ? (
        <MessageDraftList
          templates={messages?.value.templates ?? []}
          screens={screens ?? []}
          variant={draft}
          selected={selected?.id}
          onSelect={setSelectedId}
        />
      ) : (
        <ListBox
          label="메시지"
          workspace="show"
          selected={selected?.id}
          onSelect={setSelectedId}
        >
          {messages?.value.templates.map(template => (
            <TemplateRow key={template.id} template={template} />
          ))}
        </ListBox>
      )}
    </MessageEditing>
  );
}
