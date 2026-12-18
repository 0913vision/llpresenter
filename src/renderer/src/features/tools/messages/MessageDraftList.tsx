import {type JSX} from 'react';
import {currentMessageTargets, liveMessages} from '@core/overlays';
import type {Screen} from '@core/schema/screens/screens';
import type {MessageTemplate} from '@core/schema/tools/messages';
import {sendLive, useLive} from '@renderer/session/live';
import {Button} from '@renderer/ui/buttons/Button';
import {IconButton} from '@renderer/ui/buttons/IconButton';
import {ListBox} from '@renderer/ui/lists/ListBox';
import {ListRow} from '@renderer/ui/lists/ListRow';
import {dismissMessage} from './messageDismiss';
import styles from './MessageDraftList.module.css';

function messageText(template: MessageTemplate): string {
  return template.text
    .replace(/\{([^{}]+)\}/gu, '$1')
    .replace(/\s+/gu, ' ')
    .trim();
}

function DraftRow({
  template,
  screens,
  variant,
}: {
  readonly template: MessageTemplate;
  readonly screens: readonly Screen[];
  readonly variant: string;
}): JSX.Element {
  const layer = useLive(view => view.state?.layers.message);
  const text = messageText(template);
  const active = liveMessages(layer, 0).find(item => item.text === text);
  const targets = currentMessageTargets(template.targets ?? 'all', screens);
  const disabled =
    !text || (targets === 'all' ? screens.length === 0 : targets.length === 0);
  return (
    <ListRow
      value={template.id}
      title={text}
      className={styles.row}
      end={
        <>
          <span className={styles.edit}>
            <IconButton
              icon={variant === 'a' ? 'edit' : 'more'}
              label={variant === 'a' ? '수정' : '메뉴'}
              data-message-action={variant === 'a' ? 'edit' : 'menu'}
            />
          </span>
          <Button
            aria-pressed={active !== undefined}
            disabled={disabled && active === undefined}
            onClick={() => {
              if (active) dismissMessage(active.messageId);
              else {
                sendLive({
                  type: 'message.send',
                  text,
                  targets,
                  duration: template.duration ?? null,
                });
              }
            }}
          >
            {active ? '지우기' : '보내기'}
          </Button>
        </>
      }
    />
  );
}

/** Temporary message list alternatives for visual review. */
export function MessageDraftList({
  templates,
  screens,
  variant,
  selected,
  onSelect,
}: {
  readonly templates: readonly MessageTemplate[];
  readonly screens: readonly Screen[];
  readonly variant: string;
  readonly selected: string | undefined;
  readonly onSelect: (id: string) => void;
}): JSX.Element {
  return (
    <ListBox
      label="메시지"
      workspace="show"
      selected={selected}
      onSelect={onSelect}
    >
      {templates.map(template => (
        <DraftRow
          key={template.id}
          template={template}
          screens={screens}
          variant={variant}
        />
      ))}
    </ListBox>
  );
}
