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
} from '@core/overlays';
import {useSettingsDocument} from '@renderer/platform/documents/useSettingsDocument';
import {sendLive, useLive} from '@renderer/session/live';
import {EmptyState} from '@renderer/ui/lists/EmptyState';
import {Button} from '@renderer/ui/buttons/Button';
import {IconButton} from '@renderer/ui/buttons/IconButton';
import {ListRow} from '@renderer/ui/lists/ListRow';
import {Properties, PropertyRow} from '@renderer/ui/panels/PropertyRow';
import {TextField} from '@renderer/ui/fields/TextField';
import {Dialog} from '@renderer/ui/popups/Dialog';
import type {Notice} from '@renderer/ui/popups/notices';
import type {MenuAnchor} from '@renderer/ui/menus/menuModel';
import {StageMessageSection} from '../stage/StageControls';
import styles from './MessageTab.module.css';
import {MessageEditing} from './MessageEditing';
import {ActiveMessages} from './ActiveMessages';
import {ListBox} from '@renderer/ui/lists/ListBox';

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

function messageDraft(
  template: MessageTemplate,
  screens: readonly Screen[],
  values: ReadonlyMap<string, string>,
) {
  const targets = currentMessageTargets(template.targets ?? 'all', screens);
  return {
    targets,
    ...prepareMessage({template, values, targets, screenCount: screens.length}),
  };
}

function sendTemplate(
  template: MessageTemplate,
  screens: readonly Screen[],
  values: ReadonlyMap<string, string>,
): boolean {
  const {targets, text, reason} = messageDraft(template, screens, values);
  if (reason !== undefined) return false;
  sendLive({
    type: 'message.send',
    templateId: template.id,
    text,
    targets,
    duration: template.duration ?? null,
  });
  return true;
}

function TokenPrompt({
  template,
  screens,
  onClose,
}: {
  readonly template: MessageTemplate;
  readonly screens: readonly Screen[];
  readonly onClose: () => void;
}): JSX.Element {
  const [values, setValues] = useState<ReadonlyMap<string, string>>(new Map());
  const ready = messageDraft(template, screens, values);
  return (
    <Dialog
      title="메시지 보내기"
      size="s"
      onCancel={onClose}
      primary={{
        label: '보내기',
        disabled: ready.reason !== undefined,
        title: ready.reason,
        onSelect: () => {
          if (sendTemplate(template, screens, values)) onClose();
        },
      }}
    >
      <Properties placement="window">
        {messageBlankNames(template.text).map(name => (
          <BlankField
            key={name}
            name={name}
            value={values.get(name) ?? ''}
            setValues={setValues}
          />
        ))}
      </Properties>
      <output className={styles.preview} aria-label="메시지 미리보기">
        {ready.text}
      </output>
    </Dialog>
  );
}

/** The message tab of the show tools. */
export function MessageTab({
  onProblem,
}: {
  readonly onProblem?: ((notice: Notice) => void) | undefined;
}): JSX.Element {
  const messages = useSettingsDocument('messages', '메시지', onProblem);
  const screens = useScreenList(onProblem) ?? [];
  const layer = useLive(view => view.state?.layers.message);
  const active = layer?.items ?? [];
  const templates = messages?.value.templates ?? [];
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [promptId, setPromptId] = useState<string | null>(null);
  const selected =
    templates.find(template => template.id === selectedId) ?? templates[0];
  const prompt = templates.find(template => template.id === promptId);
  const activate = (template: MessageTemplate): void => {
    const shown = active.filter(message => message.templateId === template.id);
    if (shown.length > 0) {
      const commands = shown.map(
        message =>
          ({
            type: 'overlay.clear',
            target: {kind: 'message', messageId: message.messageId},
          }) as const,
      );
      const first = commands[0];
      if (first !== undefined) {
        sendLive(
          commands.length === 1 ? first : {type: 'live.batch', commands},
        );
      }
    } else if (messageBlankNames(template.text).length > 0) {
      setPromptId(template.id);
    } else {
      sendTemplate(template, screens, new Map());
    }
  };
  useWindowShortcuts([
    {
      id: 'message.send',
      run: () => {
        if (selected && !prompt) activate(selected);
      },
    },
  ]);
  return (
    <>
      <MessageEditing
        selectedId={selected?.id}
        document={messages}
        screens={screens}
        onProblem={onProblem}
        onSelect={setSelectedId}
        beforeList={
          <>
            <StageMessageSection onProblem={onProblem} />
            <ActiveMessages
              templateIds={templates.map(template => template.id)}
            />
          </>
        }
      >
        {(openMenu: (target: EventTarget, anchor: MenuAnchor) => boolean) => (
          <ListBox
            label="메시지"
            workspace="show"
            selected={selected?.id}
            onSelect={setSelectedId}
          >
            {messages !== null && templates.length === 0 ? (
              <EmptyState compact text="메시지 없음" />
            ) : null}
            {templates.map(template => {
              const tabIndex = template.id === selected?.id ? 0 : -1;
              const shown = active.find(
                message => message.templateId === template.id,
              );
              const hasTokens = messageBlankNames(template.text).length > 0;
              const reason = hasTokens
                ? undefined
                : messageDraft(template, screens, new Map()).reason;
              return (
                <ListRow
                  key={template.id}
                  value={template.id}
                  accessibleName={template.name}
                  title={shown?.text ?? template.text}
                  live={shown !== undefined}
                  className={styles.row}
                  end={
                    <>
                      <IconButton
                        className={styles.menu}
                        icon="more"
                        label="메시지 메뉴"
                        tabIndex={tabIndex}
                        menu
                        onClick={event => {
                          openMenu(event.currentTarget, {
                            kind: 'element',
                            element: event.currentTarget,
                            target:
                              event.currentTarget.closest<HTMLElement>(
                                '[role="option"]',
                              ) ?? undefined,
                          });
                        }}
                      />
                      <Button
                        tabIndex={tabIndex}
                        disabled={shown === undefined && reason !== undefined}
                        title={shown === undefined ? reason : undefined}
                        onClick={() => activate(template)}
                      >
                        {shown ? '지우기' : hasTokens ? '보내기…' : '보내기'}
                      </Button>
                    </>
                  }
                />
              );
            })}
          </ListBox>
        )}
      </MessageEditing>
      {prompt ? (
        <TokenPrompt
          key={JSON.stringify(prompt)}
          template={prompt}
          screens={screens}
          onClose={() => setPromptId(null)}
        />
      ) : null}
    </>
  );
}
