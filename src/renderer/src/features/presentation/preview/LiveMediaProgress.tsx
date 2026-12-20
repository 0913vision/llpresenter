import {followLatest} from '@core/common/followLatest';
import {useEffect, useState, type JSX} from 'react';
import type {MediaProgress} from '@core/schema/media/mediaProgress';
import {useLive} from '@renderer/session/live';
import {durationText} from '@renderer/features/media/mediaEntries';
import {IconButton} from '@renderer/ui/buttons/IconButton';
import {Slider} from '@renderer/ui/choices/Slider';
import styles from './LiveMediaProgress.module.css';

function sameShownSecond(
  a: MediaProgress | null,
  b: MediaProgress | null,
): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.mediaId === b.mediaId &&
    a.startedAt === b.startedAt &&
    Math.floor(a.positionSeconds) === Math.floor(b.positionSeconds) &&
    remainingSecond(a) === remainingSecond(b)
  );
}

function remainingSecond(reading: MediaProgress): number | null {
  return reading.durationSeconds === null
    ? null
    : Math.ceil(Math.max(0, reading.durationSeconds - reading.positionSeconds));
}

/** Displays main's samples; this view never advances playback time itself. */
export function LiveMediaProgress(): JSX.Element | null {
  const media = useLive(view => view.state?.layers.media);
  const mediaId = media?.mediaId;
  const startedAt = media?.startedAt;
  const [drag, setDrag] = useState<{
    mediaId: string;
    startedAt: number;
    seconds: number;
  } | null>(null);
  const [reading, setReading] = useState<MediaProgress | null>(null);
  useEffect(() => {
    const api = window.llp?.live;
    if (api === undefined || mediaId === undefined) return;
    return followLatest<MediaProgress | null>(
      {read: api.mediaProgress, subscribe: api.subscribeMediaProgress},
      {
        apply: value =>
          setReading(current =>
            sameShownSecond(current, value) ? current : value,
          ),
      },
    );
  }, [mediaId, startedAt]);
  if (
    reading === null ||
    reading.mediaId !== mediaId ||
    reading.startedAt !== startedAt
  ) {
    return null;
  }
  const start = media?.properties?.in ?? 0;
  const end = Math.min(
    media?.properties?.out ?? Infinity,
    reading.durationSeconds ?? Infinity,
  );
  const shown =
    drag?.mediaId === reading.mediaId && drag.startedAt === reading.startedAt
      ? drag.seconds
      : reading.positionSeconds;
  const paused =
    media?.paused === true ||
    (media?.loop === false && reading.positionSeconds >= end);
  const position = durationText(Math.max(0, shown - start));
  const remaining = !Number.isFinite(end)
    ? undefined
    : `-${durationText(Math.ceil(Math.max(0, end - shown)))}`;
  return (
    <div className={styles.progress}>
      <IconButton
        icon={paused ? 'playf' : 'pausef'}
        label={paused ? '재생' : '일시 정지'}
        onClick={() =>
          window.llp?.live.send({type: paused ? 'media.play' : 'media.pause'})
        }
      />
      <IconButton
        icon="prev"
        label="처음으로"
        onClick={() => window.llp?.live.send({type: 'media.restart'})}
      />
      <span>{position}</span>
      <Slider
        className={styles.slider}
        label="배경 영상 재생 위치"
        workspace="show"
        width="block"
        min={start}
        max={Number.isFinite(end) ? end : start + 1}
        step="any"
        value={shown}
        valueText={position}
        disabled={!Number.isFinite(end)}
        onChange={seconds =>
          setDrag({
            mediaId: reading.mediaId,
            startedAt: reading.startedAt,
            seconds,
          })
        }
        onCommit={seconds => {
          setDrag(null);
          window.llp?.live.send({type: 'media.seek', seconds});
        }}
      />
      <span>{remaining}</span>
    </div>
  );
}
