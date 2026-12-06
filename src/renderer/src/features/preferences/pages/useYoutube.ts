import {useEffect, useRef, useState} from 'react';
import {followLatest} from '@core/common/followLatest';
import type {
  YoutubeCommand,
  YoutubeState,
} from '@core/schema/youtube/youtubeIpc';
import type {PreparedYoutubePage} from './prepareYoutubePage';
import {logFailure} from '@renderer/platform/logFailure';

const COMMAND_FAILED = 'YouTube 요청을 처리하지 못했습니다.';

export function useYoutube(prepared?: PreparedYoutubePage) {
  const api = window.llp?.youtube;
  const [state, setState] = useState<YoutubeState | undefined>(prepared?.state);
  const [reason, setReason] = useState(prepared?.reason);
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

  async function request(command: YoutubeCommand): Promise<boolean> {
    if (!api || inFlight.current) return false;
    inFlight.current = true;
    setBusy(true);
    setReason(undefined);
    const before = pushCount.current;
    try {
      const reply = await api.command(command);
      if (pushCount.current === before) setState(reply.state);
      if (!reply.ok) setReason(reply.reason ?? COMMAND_FAILED);
      return reply.ok;
    } catch (error) {
      logFailure(window.llp, 'YouTube command failed', error);
      setReason(COMMAND_FAILED);
      return false;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function run(command: YoutubeCommand, onSaved?: () => void): void {
    request(command)
      .then(ok => {
        if (ok) onSaved?.();
      })
      .catch((error: unknown) =>
        logFailure(window.llp, 'YouTube command callback failed', error),
      );
  }

  return {state, reason: reason ?? state?.reason, busy, request, run};
}
