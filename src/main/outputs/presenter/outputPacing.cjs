const {setTimeout, clearTimeout} = require('node:timers');

const RETRY_MS = 1000;
const MAX_WAIT_FRAMES = 4;
const DEFAULT_HZ = 60;

// NOTE(0913vision): A utility process can reopen its window while the old
// output is still in use by a worker. Only that worker's return frees its slot.
let outstanding = null;

function startWait(output, deadline, finish) {
  const job = {output, retired: false, finish};
  outstanding = job;
  const timer = setTimeout(() => {
    const done = job.finish;
    job.finish = null;
    done('WaitForVBlank timed out');
  }, deadline);

  function returned(error, status) {
    clearTimeout(timer);
    outstanding = null;
    if (job.retired) output.release();
    if (job.finish === null) return;
    const failure =
      error ?? (status === 0 ? null : `WaitForVBlank HRESULT ${status}`);
    job.finish(failure);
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
  let reason = null;

  function release() {
    if (output === null) return;
    if (outstanding?.output === output) outstanding.retired = true;
    else output.release();
    output = null;
  }

  function fallback(error) {
    release();
    retryAt = now() + RETRY_MS;
    if (reason !== null) return;
    reason = String(error);
    report({fallback: true, reason});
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
    const start = now();
    startWait(current, Math.ceil(maxWait), error => {
      if (current !== output) return done(1);
      const elapsed = now() - start;
      if (error !== null || elapsed > maxWait) {
        fallback(error ?? `WaitForVBlank took ${elapsed.toFixed(1)} ms`);
        return done(1);
      }
      if (reason !== null) {
        report({fallback: false, reason});
        reason = null;
      }
      done(0);
    });
  }

  refresh();
  return {refresh, waitForFrame, close: release};
}

module.exports = {createOutputPacing};
