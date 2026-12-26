import {useWindowShortcuts} from '@renderer/platform/shortcuts/windowShortcuts';
import {useRef, useState, type JSX} from 'react';
import {restoreWorkspaceFocus} from '@renderer/platform/restoreWorkspaceFocus';
import {LIVE_STATE_LIMITS} from '@core/schema/live/liveLimits';
import {EMPTY_MESSAGE_REASON, LONG_MESSAGE_REASON} from '@core/overlays';
import {sendLive, useLive} from '@renderer/session/live';
import {Button} from '@renderer/ui/buttons/Button';
import {LiveBadge} from '@renderer/ui/tiles/StatusMarks';
import {PropertyGroup} from '@renderer/ui/panels/PropertyRow';
import {TextField} from '@renderer/ui/fields/TextField';
import {isComposing} from '@renderer/ui/fields/ime';
import {hideStageMessage} from '../toolCommands';
import styles from './StageTab.module.css';

function messageReason(text: string, available: boolean): string | undefined {
  if (!available) return '무대 화면이 없습니다.';
  if (text.trim() === '') return EMPTY_MESSAGE_REASON;
  if (text.length > LIVE_STATE_LIMITS.textCharacters) {
    return LONG_MESSAGE_REASON;
  }
  return undefined;
}

/**
 * The field that sends a text to the 무대 screens; `available` is whether a 무대
 * screen exists.
 */
export function StageMessage({
  available,
}: {
  readonly available: boolean;
}): JSX.Element {
  const [text, setText] = useState('');
  const previousFocus = useRef<HTMLElement | null>(null);
  const live = useLive(view => view.state?.stageMessage);
  const reason = messageReason(text, available);
  // NOTE(0913vision): The 메시지 tab has its own 보내기 too; the buttons'
  // names tell the two apart to a screen reader.
  const send = (value: string): void => {
    if (messageReason(value, available) === undefined) {
      sendLive({type: 'stage.message.set', text: value.trim()});
    }
  };
  useWindowShortcuts([{id: 'stage.sendMessage', run: () => send(text)}]);
  return (
    <PropertyGroup
      title="무대 메시지"
      action={live ? <LiveBadge /> : undefined}
    >
      <div className={styles.compose}>
        <TextField
          aria-label="무대 메시지"
          block
          className={styles.text}
          value={text}
          onChange={setText}
          maxLength={LIVE_STATE_LIMITS.textCharacters}
          onFocus={event => {
            const prior = event.relatedTarget;
            previousFocus.current = prior instanceof HTMLElement ? prior : null;
          }}
          onKeyDown={event => {
            if (
              (event.code !== 'Enter' && event.key !== 'Escape') ||
              event.ctrlKey ||
              event.altKey ||
              event.shiftKey ||
              event.metaKey ||
              isComposing(event)
            ) {
              return;
            }
            event.preventDefault();
            event.stopPropagation();
            if (event.repeat) return;
            if (event.code === 'Enter') send(text);
            restoreWorkspaceFocus({
              tab: 'show',
              previousFocus: previousFocus.current,
            });
          }}
        />
        <Button
          aria-label="무대 메시지 지우기"
          disabled={!live}
          title={!live ? '지울 무대 메시지가 없습니다.' : undefined}
          onClick={hideStageMessage}
        >
          지우기
        </Button>
        <Button
          aria-label="무대 메시지 보내기"
          disabled={reason !== undefined}
          title={reason}
          onClick={() => send(text)}
        >
          보내기
        </Button>
      </div>
    </PropertyGroup>
  );
}
