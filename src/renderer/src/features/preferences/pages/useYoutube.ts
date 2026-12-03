import {useEffect, useRef, useState} from 'react';
import {followLatest} from '@core/common/followLatest';
import type {
  YoutubeCommand,
  YoutubeState,
} from '@core/schema/youtube/youtubeIpc';
import {logFailure} from '@renderer/platform/logFailure';

export function useYoutube() {
  const api = window.llp?.youtube;
  const [state, setState] = useState<YoutubeState>();
  const [reason, setReason] = useState<string>();
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const pushCount = useRef(0);

  useEffect(() => {
    if (!api) return undefined;
    return followLatest(
      {read: api.state, subscribe: api.subscribe},
      {
        apply: value => {
          pushCount.current += 1;
          setState(value);
        },
        failed: (error, pushed) => {
          logFailure(window.llp, 'Could not load YouTube state', error);
          if (!pushed) setReason('유튜브 상태를 불러오지 못했습니다.');
        },
      },
    );
  }, [api]);

  function run(command: YoutubeCommand, onSaved?: () => void): void {
    if (!api || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setReason(undefined);
    const before = pushCount.current;
    const finish = (): void => {
      inFlight.current = false;
      setBusy(false);
    };
    api.command(command).then(
      reply => {
        finish();
        if (pushCount.current === before) setState(reply.state);
        if (reply.ok) onSaved?.();
        else setReason(reply.reason ?? 'YouTube 요청을 처리하지 못했습니다.');
      },
      (error: unknown) => {
        finish();
        logFailure(window.llp, 'YouTube command failed', error);
        setReason('YouTube 요청을 처리하지 못했습니다.');
      },
    );
  }

  return {state, reason: reason ?? state?.reason, busy, run};
}
