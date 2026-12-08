import {useEffect, useRef, useState} from 'react';
import {followLatest} from '@core/common/followLatest';
import type {
  YoutubeCommand,
  YoutubeReply,
  YoutubeState,
} from '@core/schema/youtube/youtubeIpc';
import type {PreparedYoutubePage} from './prepareYoutubePage';
import {logFailure} from '@renderer/platform/logFailure';

const COMMAND_FAILED = 'YouTube 요청을 처리하지 못했습니다.';

export function useYoutube(prepared?: PreparedYoutubePage) {
  const api = window.llp?.youtube;
  const [state, setState] = useState<YoutubeState | undefined>(prepared?.state);
  const [reason, setReason] = useState(prepared?.reason);
  const [handledReason, setHandledReason] = useState<string>();
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const pushCount = useRef(0);

  useEffect(() => {
    if (!api || localStorage.getItem('progress-draft')) return undefined;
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

  async function execute(
    command: YoutubeCommand,
    feedback: 'global' | 'form',
  ): Promise<Omit<YoutubeReply, 'state'> & {readonly state?: YoutubeState}> {
    if (!api || inFlight.current || localStorage.getItem('progress-draft')) {
      return {ok: false, reason: COMMAND_FAILED};
    }
    inFlight.current = true;
    setBusy(true);
    setReason(undefined);
    setHandledReason(undefined);
    const before = pushCount.current;
    try {
      const reply = await api.command(command);
      if (pushCount.current === before) setState(reply.state);
      if (reply.ok) return reply;
      const reason = reply.reason ?? COMMAND_FAILED;
      if (feedback === 'form') setHandledReason(reason);
      else setReason(reason);
      return {...reply, reason};
    } catch (error) {
      logFailure(window.llp, 'YouTube command failed', error);
      if (feedback === 'global') setReason(COMMAND_FAILED);
      return {ok: false, reason: COMMAND_FAILED};
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function request(command: YoutubeCommand): Promise<boolean> {
    return (await execute(command, 'global')).ok;
  }

  function requestWithFeedback(command: YoutubeCommand) {
    return execute(command, 'form');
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

  const currentReason = reason ?? state?.reason;
  return {
    state,
    reason: currentReason === handledReason ? undefined : currentReason,
    busy,
    request,
    requestWithFeedback,
    run,
  };
}
