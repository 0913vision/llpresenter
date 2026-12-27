const {setTimeout, clearTimeout} = require('node:timers');

const RETRY_MS = 1000;
const MAX_WAIT_FRAMES = 4;
const DEFAULT_HZ = 60;
// NOTE(0913vision): Opening a display can cost two slow waits in a row.
const FAILURE_LIMIT = 3;

// NOTE(0913vision): A utility process can reopen its window while the old
// output is still in use by a worker. Only that worker's return frees its slot.
let outstanding = null;

function startWait(output, now, maxWait, finish) {
  const job = {output, retired: false, finish};
  outstanding = job;
  const deadline = Math.ceil(maxWait);
  const start = now();
  const grace = maxWait / MAX_WAIT_FRAMES / 2;
  // NOTE(0913vision): A callback can run before an overdue timer. In either
  // order, a late deadline cannot distinguish a slow wait from a busy loop.
  const timer = setTimeout(() => {
    const done = job.finish;
    job.finish = null;
    const late = now() - start > deadline + grace;
    done(late ? null : 'WaitForVBlank timed out', false);
  }, deadline);

  function returned(error, status) {
    clearTimeout(timer);
    outstanding = null;
    if (job.retired) output.release();
    if (job.finish === null) return;
    const elapsed = now() - start;
    if (error != null) return job.finish(error, true);
    if (status !== 0) {
      return job.finish(`WaitForVBlank HRESULT ${status}`, true);
    }
    const slow = elapsed > maxWait && elapsed <= deadline + grace;
    job.finish(
      slow ? `WaitForVBlank took ${elapsed.toFixed(1)} ms` : null,
      true,
    );
  }

  try {
    output.wait(returned);
  } catch (error) {
    returned(error);
  }
}

function createOutputPacing({hz, now, acquire, report}) {
  const maxWait = (MAX_WAIT_FRAMES * 1000) / (hz > 0 ? hz : DEFAULT_HZ);
  let output = null;
  let retryAt = 0;
  let fallbackSince = null;
  let failures = 0;

  function release() {
    failures = 0;
    if (output === null) return;
    if (outstanding?.output === output) outstanding.retired = true;
    else output.release();
    output = null;
  }

  function fallback(error) {
    release();
    retryAt = now() + RETRY_MS;
    if (fallbackSince !== null) return;
    fallbackSince = now();
    report({fallback: true, reason: String(error)});
  }

  function refresh() {
    release();
    try {
      output = acquire();
    } catch (error) {
      fallback(error);
    }
  }

  function waitForFrame(done) {
    if (outstanding !== null) return done(1);
    if (output === null && now() >= retryAt) refresh();
    if (output === null) return done(1);
    const current = output;
    startWait(current, now, maxWait, (error, returned) => {
      if (current !== output) return done(1);
      if (!returned && error === null) {
        return done(fallbackSince === null ? 0 : 1);
      }
      if (error !== null) {
        failures += 1;
        if (failures < FAILURE_LIMIT && fallbackSince === null) return done(0);
        fallback(error);
        return done(1);
      }
      failures = 0;
      if (fallbackSince !== null) {
        report({
          fallback: false,
          durationMs: Math.round(now() - fallbackSince),
        });
        fallbackSince = null;
      }
      done(0);
    });
  }

  refresh();
  return {refresh, waitForFrame, close: release};
}

module.exports = {createOutputPacing};
