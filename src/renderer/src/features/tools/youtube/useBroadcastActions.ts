import {useEffect, useRef, useState} from 'react';
import {logFailure} from '@renderer/platform/logFailure';

const COPY_FEEDBACK_MS = 1500;

type CopyAction = 'copyLink' | 'copyKakao';

type BroadcastAction =
  | CopyAction
  | 'create'
  | 'attach'
  | 'saveTemplate'
  | 'delete'
  | 'start'
  | 'stop'
  | 'openStudio'
  | 'signInStudio'
  | 'disableStudioChat';

interface ActionOptions {
  readonly success?: string | undefined;
  readonly failure?: string | undefined;
}

export function useBroadcastActions() {
  const [pending, setPending] = useState<BroadcastAction>();
  const [result, setResult] = useState<{text: string; failed: boolean}>();
  const [copied, setCopied] = useState<CopyAction>();
  const inFlight = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      window.clearTimeout(timer.current);
    };
  }, []);

  function perform(
    action: BroadcastAction,
    work: () => Promise<boolean | string>,
    options: ActionOptions,
  ): void {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(action);
    setResult(undefined);
    if (action === 'copyLink' || action === 'copyKakao') {
      window.clearTimeout(timer.current);
      setCopied(undefined);
    }
    function report(outcome: boolean | string): void {
      if (!mounted.current) return;
      if (typeof outcome === 'string') {
        setResult({text: outcome, failed: true});
      } else if (!outcome) {
        return;
      } else if (action === 'copyLink' || action === 'copyKakao') {
        setCopied(action);
        timer.current = window.setTimeout(
          () => setCopied(undefined),
          COPY_FEEDBACK_MS,
        );
      } else if (options.success) {
        setResult({text: options.success, failed: false});
      }
    }

    async function complete(): Promise<void> {
      try {
        report(await work());
      } catch (cause) {
        logFailure(window.llp, 'YouTube action failed', cause);
        report(options.failure ?? 'YouTube 요청을 처리하지 못했습니다.');
      } finally {
        inFlight.current = false;
        if (mounted.current) setPending(undefined);
      }
    }

    complete().catch((cause: unknown) =>
      logFailure(window.llp, 'Could not show YouTube action feedback', cause),
    );
  }

  return {pending, result, copied, perform};
}

export type BroadcastActions = ReturnType<typeof useBroadcastActions>;
