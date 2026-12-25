import {useRef, useState, type JSX} from 'react';
import type {YoutubeBroadcastChoice} from '@core/schema/youtube/youtubeIpc';
import {youtubePrivacyLabel} from '@renderer/features/preferences/pages/YoutubePrivacy';
import {logFailure} from '@renderer/platform/logFailure';
import {SelectMenu} from '@renderer/ui/choices/SelectMenu';
import {PropertyControl, PropertyRow} from '@renderer/ui/panels/PropertyRow';
import styles from './YoutubeTab.module.css';

const CREATE_CHOICE = {value: ':new', label: '새 방송 만들기'};
const CAPTURE = localStorage.getItem('llpSelectCapture') === 'true';
const CAPTURE_CHOICES = [
  {value: 'sample-1', label: '방송 1', meta: '공개 예정'},
  {value: 'sample-2', label: '방송 2'},
];
const LIST_FAILED = '방송 목록을 불러오지 못했습니다.';
const broadcastTime = new Intl.DateTimeFormat('ko-KR', {
  month: 'long',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

export function broadcastTimeLabel(time: string): string {
  return broadcastTime.format(new Date(time));
}

function broadcastOption(choice: YoutubeBroadcastChoice) {
  return {
    value: choice.id,
    label: choice.title || choice.id,
    meta: [
      choice.scheduledStart ? broadcastTimeLabel(choice.scheduledStart) : '',
      youtubePrivacyLabel(choice.privacy),
      choice.status === 'active' ? '라이브' : '예정',
    ]
      .filter(Boolean)
      .join('  '),
  };
}

export function BroadcastPicker({
  broadcastId,
  title,
  disabled,
  onSelect,
}: {
  readonly broadcastId: string | undefined;
  readonly title: string | undefined;
  readonly disabled: boolean;
  readonly onSelect: (broadcastId: string | undefined) => void;
}): JSX.Element {
  const [choices, setChoices] = useState<readonly YoutubeBroadcastChoice[]>([]);
  const [error, setError] = useState<string>();
  const latestRead = useRef(0);
  const selectedTitle = title === '' ? broadcastId : (title ?? broadcastId);

  function open(): void {
    if (CAPTURE) return;
    const api = window.llp;
    if (!api) return;
    const read = ++latestRead.current;
    setChoices([]);
    setError(undefined);
    void api.youtube
      .command({kind: 'listBroadcasts'})
      .then(reply => {
        if (read !== latestRead.current) return;
        if (reply.ok) setChoices(reply.broadcasts ?? []);
        else setError(reply.reason ?? LIST_FAILED);
      })
      .catch((error: unknown) => {
        logFailure(api, 'Could not list YouTube broadcasts', error);
        if (read === latestRead.current) setError(LIST_FAILED);
      });
  }

  return (
    <>
      <PropertyRow label="방송">
        {({controlId, labelId}) => (
          <SelectMenu
            id={controlId}
            aria-labelledby={labelId}
            menuLabel="방송"
            size="sm"
            block
            disabled={disabled}
            options={
              CAPTURE
                ? CAPTURE_CHOICES
                : [CREATE_CHOICE, ...choices.map(broadcastOption)]
            }
            actions={
              CAPTURE
                ? [
                    {
                      id: 'create',
                      label: CREATE_CHOICE.label,
                      onSelect: () => onSelect(undefined),
                    },
                  ]
                : undefined
            }
            value={CAPTURE ? 'sample-1' : (broadcastId ?? CREATE_CHOICE.value)}
            valueText={
              CAPTURE
                ? '방송 1'
                : broadcastId === undefined
                  ? CREATE_CHOICE.label
                  : selectedTitle
            }
            onOpen={open}
            onChange={value =>
              onSelect(value === CREATE_CHOICE.value ? undefined : value)
            }
          />
        )}
      </PropertyRow>
      {error ? (
        <PropertyControl>
          <span role="alert" className={styles.error}>
            {error}
          </span>
        </PropertyControl>
      ) : null}
    </>
  );
}
