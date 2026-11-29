/** Starts a remote server only after launch readiness, unless stopped first. */
export function afterLaunchReady(
  ready: Promise<boolean>,
  start: () => void,
  onError: (error: unknown) => void,
): () => void {
  let stopped = false;
  ready
    .then(isReady => {
      if (isReady && !stopped) start();
    })
    .catch(onError);
  return () => {
    stopped = true;
  };
}
