import {audioPlayCommand} from '@core/media';
import {useWindowShortcuts} from '@renderer/platform/shortcuts/windowShortcuts';
import type {JSX} from 'react';
import type {LlpApi} from '@contracts/ipc/api';
import type {AudioLayer} from '@core/schema/live/live';
import type {AudioPlaylist, MediaItem} from '@core/schema/media/mediaList';
import {audioPositionSeconds} from '@core/schema/media/audioState';
import {Button} from '@renderer/ui/buttons/Button';
import {Icon} from '@renderer/ui/Icon';
import {useElementSize} from '@renderer/ui/panels/useElementSize';
import {Slider} from '@renderer/ui/choices/Slider';
import {TruncatedText} from '@renderer/ui/text/TruncatedText';
import {durationText} from '@renderer/features/media/mediaEntries';
import {useTimerNow} from '../timers/useTimerNow';
import styles from './AudioTransport.module.css';

const PREVIOUS = '이전';
const NEXT = '다음';
const FADE_OUT = '페이드 아웃';

/**
 * The play, position and volume controls of the 오디오 tab; `playable` is
 * false when no track of the playlist can be started.
 */
export function AudioTransport({
  api,
  audio,
  items,
  selected,
  volume,
  playable = true,
}: {
  readonly api: LlpApi;
  readonly audio: AudioLayer | null;
  readonly items: readonly MediaItem[];
  readonly selected: AudioPlaylist | undefined;
  readonly volume: number;
  readonly playable?: boolean | undefined;
}): JSX.Element {
  const playback = audio?.playback;
  const running = playback !== undefined && playback.since !== null;
  const playLabel = running ? '일시 정지' : '재생';
  const [watchRow, row] = useElementSize();
  const [watchMinimum, minimum] = useElementSize();
  const compact = row && minimum && row.width < minimum.width;
  const now = useTimerNow(api, running);
  const item = items.find(item => item.id === audio?.mediaId);
  const name = item?.name ?? '';
  const duration = item?.duration;
  const position = playback ? audioPositionSeconds(playback, now.timer) : 0;
  const shown =
    duration === undefined ? position : Math.min(position, duration);
  const play = (): void => {
    api.live.send(audioPlayCommand({selected, playable}));
  };

  useWindowShortcuts([
    {id: 'audio.playPause', run: play},
    ...(['next', 'previous', 'fadeOut'] as const).map(action => ({
      id: `audio.${action}`,
      run: () => {
        if (playback) api.live.send({type: `audio.${action}`});
      },
    })),
  ]);
  return (
    <div className={styles.root}>
      <div className={styles.reading}>
        <TruncatedText
          className={styles.name}
          text={name.length === 0 ? '재생 중인 오디오 없음' : name}
        />
        <span>
          {durationText(shown) ?? '0:00'} / {durationText(duration) ?? '—'}
        </span>
      </div>
      <progress
        aria-label="재생 위치"
        max={duration && duration > 0 ? duration : 1}
        value={duration && duration > 0 ? shown : 0}
      />
      <div ref={watchRow} className={styles.controls} data-compact={compact}>
        <div
          ref={watchMinimum}
          className={styles.minimum}
          aria-hidden="true"
          inert
        >
          {[PREVIOUS, playLabel, NEXT, FADE_OUT].map(label => (
            <span key={label}>{label}</span>
          ))}
        </div>
        <Button
          className={styles.transportButton}
          title={compact ? PREVIOUS : undefined}
          aria-label={PREVIOUS}
          disabled={!playback}
          onClick={() => api.live.send({type: 'audio.previous'})}
        >
          {compact ? <Icon name="prev" /> : PREVIOUS}
        </Button>
        <Button
          className={styles.transportButton}
          title={compact ? playLabel : undefined}
          aria-label={playLabel}
          disabled={!playback && (!selected?.items.length || !playable)}
          onClick={play}
        >
          {compact ? <Icon name={running ? 'pausef' : 'playf'} /> : playLabel}
        </Button>
        <Button
          className={styles.transportButton}
          title={compact ? NEXT : undefined}
          aria-label={NEXT}
          disabled={!playback}
          onClick={() => api.live.send({type: 'audio.next'})}
        >
          {compact ? <Icon name="next" /> : NEXT}
        </Button>
        <Button
          disabled={!playback}
          onClick={() => api.live.send({type: 'audio.fadeOut'})}
        >
          {FADE_OUT}
        </Button>
        <Slider
          label="음량"
          icon="audio"
          workspace="show"
          width="block"
          className={styles.volume}
          min={0}
          max={100}
          value={volume}
          onChange={value =>
            api.live.send({type: 'audio.volume.set', volume: value})
          }
        />
      </div>
    </div>
  );
}
