const process = require('node:process');
const {setImmediate, setTimeout} = require('node:timers');
const {performance} = require('node:perf_hooks');
const {createPresenter} = require('./d3dPresenter.cjs');

// NOTE(0913vision): One output monitor per utility process. The next tick is
// scheduled only after this frame, even while the worker waits for vblank.

const IDLE_MS = 16;
const REOPEN_LIMIT = 3;
const REOPEN_WINDOW_MS = 60_000;
let presenter = null;
let opened = null;
let reopenedAt = [];
// NOTE(0913vision): Every page frame carries the id the main process gave it,
// and every frame given in comes back as 'copied' with that id once the main
// process may free it: copied into the picture, or dropped with a window that
// went away. A frame that comes while one is copied waits; a newer one
// replaces it. So a window opened again never gets two frames at once (church,
// Nov 25: "a page frame is still being copied").
let copying = null;
let queuedFrame = null;
let openId = null;
let showId = null;
let picture = 'waiting';
let onTop = true;
let timer = null;
let waitingForFrame = false;
let mirrorEnabled = false;
let mirrorInFlight = false;
let mirrorDue = 0;
let mirrorDirty = false;
let mirrorPending = false;
// NOTE(0913vision): Counts for the log when a screen gets no new picture: the
// frames copied, the frames given back without a copy and why, and what the
// last Present returned.
let copiedFrames = 0;
let copiedAtTransition = 0;
const droppedFrames = {noWindow: 0, notShown: 0, oldShow: 0};
let presentStatus = 0;

function post(message) {
  process.parentPort.postMessage(message);
}

function fail(error) {
  post({type: 'error', message: String((error && error.stack) || error)});
}

function schedule() {
  if (timer !== null || waitingForFrame) return;
  const visible = presenter !== null && presenter.visible;
  timer = visible ? setImmediate(tick) : setTimeout(tick, IDLE_MS);
}

function applyMirror() {
  if (presenter === null) return;
  try {
    if (mirrorEnabled) presenter.startMirror();
    else presenter.stopMirror();
  } catch (error) {
    mirrorEnabled = false;
    presenter.stopMirror();
    post({type: 'mirror-error', message: String(error)});
  }
}

function captureMirror() {
  if (
    !mirrorEnabled ||
    presenter === null ||
    !presenter.visible ||
    mirrorInFlight
  ) {
    return;
  }
  try {
    const frame = mirrorPending ? presenter.takeMirror() : null;
    if (frame !== null) {
      mirrorPending = false;
      mirrorInFlight = true;
      mirrorDue = performance.now() + 100;
      post({type: 'mirror-frame', frame});
    } else if (
      !mirrorPending &&
      mirrorDirty &&
      performance.now() >= mirrorDue
    ) {
      if (presenter.requestMirror()) {
        mirrorDirty = false;
        mirrorPending = true;
      }
    }
  } catch (error) {
    mirrorEnabled = false;
    presenter.stopMirror();
    post({type: 'mirror-error', message: String(error)});
  }
}

/** Where the frames stand now, for the log. */
function frameState() {
  return {
    showId,
    picture,
    copying: copying === null ? null : copying.id,
    queued: queuedFrame === null ? null : queuedFrame.id,
    copiedFrames,
    droppedFrames: {...droppedFrames},
    presentStatus,
  };
}

/** Counts a frame given back without a copy, under the reason it was. */
function countDropped(frame) {
  if (presenter === null) droppedFrames.noWindow += 1;
  else if (showId === null) droppedFrames.notShown += 1;
  else if (frame.showId !== showId) droppedFrames.oldShow += 1;
}

/** Tells the main process it may free page frame `id`. */
function release(id) {
  post({type: 'copied', id});
}

function submitFrame(frame) {
  presenter.submit(frame.pid, frame.handle);
  copying = frame;
  mirrorDirty = true;
}

/** Copies a page frame now, or keeps it waiting while another is copied. */
function takeFrame(frame) {
  if (presenter === null || showId === null || frame.showId !== showId) {
    countDropped(frame);
    release(frame.id);
    return;
  }
  if (copying === null) {
    submitFrame(frame);
    return;
  }
  if (queuedFrame !== null) release(queuedFrame.id);
  queuedFrame = frame;
}

/** Gives back the frames a closed presenter held. */
function dropFrames() {
  if (copying !== null) release(copying.id);
  if (queuedFrame !== null) release(queuedFrame.id);
  copying = null;
  queuedFrame = null;
}

function finishCopy() {
  const frame = copying;
  copying = null;
  if (frame !== null) {
    copiedFrames += 1;
    release(frame.id);
    if (frame.showId === showId && picture === 'waiting') {
      presenter.transition({kind: 'cut'});
      if (presenter.visible || presenter.show(onTop)) picture = 'copied';
    }
  }
  const next = queuedFrame;
  queuedFrame = null;
  if (next !== null) takeFrame(next);
}

function tick() {
  timer = null;
  if (presenter === null) return;
  if (!presenter.visible) return drawFrame(1);
  const current = presenter;
  waitingForFrame = true;
  current.waitForFrame(interval => {
    waitingForFrame = false;
    if (presenter !== current) return schedule();
    drawFrame(interval);
  });
}

function drawFrame(interval) {
  try {
    // NOTE(0913vision): Present can flush the copy just before the last poll.
    // Check again before drawing so the queued frame can appear this tick.
    if (presenter.copied()) finishCopy();
    const wasBusy = presenter.busy;
    if (
      presenter.visible &&
      presenter.frame(interval) &&
      picture === 'copied'
    ) {
      picture = 'shown';
      post({type: 'shown', showId});
    }
    if (presenter.lastPresent !== presentStatus) {
      post({
        type: 'present-status',
        code: presenter.lastPresent,
        was: presentStatus,
      });
      presentStatus = presenter.lastPresent;
    }
    if (presenter.takeFrameless()) post({type: 'frameless', ...frameState()});
    if (wasBusy || presenter.busy) mirrorDirty = true;
    captureMirror();
    // NOTE(0913vision): A copy that finished during the draw can free its
    // texture now and give the next copy a head start before the next tick.
    if (presenter.copied()) finishCopy();
    const ended = presenter.takeEnded();
    if (ended !== null) {
      post({
        type: 'transitioned',
        ...ended,
        ...frameState(),
        pageFrames: copiedFrames - copiedAtTransition,
      });
    }
    const placed = presenter.keepPlaced(performance.now());
    if (placed?.lost === true) {
      // NOTE(0913vision): The window went away under the presenter (the 무대
      // window at the hourly 회중 TV dropout, church Nov 25). A new one opens
      // at the same place, and the main process paints the page for it.
      showId = null;
      picture = 'waiting';
      reopen();
      post({type: 'reopened', openId});
    } else if (placed !== null) {
      post({type: 'replaced', was: placed.was});
    }
  } catch (error) {
    fail(error);
    return;
  }
  schedule();
}

/** Opens the presenter window at `bounds`, the one before closed first. */
function open(bounds) {
  close();
  mirrorInFlight = false;
  mirrorPending = false;
  mirrorDue = 0;
  mirrorDirty = mirrorEnabled;
  opened = bounds;
  presenter = createPresenter({
    ...bounds,
    topmost: onTop,
    reportPacing: event => post({type: 'output-pacing', ...event}),
  });
  if (mirrorEnabled) applyMirror();
}

/**
 * Moves the open window to `bounds` when only its place changed, as when
 * Windows shifts a monitor while another one comes and goes, so the screen
 * keeps its picture instead of blinking (church, November 26 17:10); false
 * when there is no window, or the size or refresh changed and it must open
 * anew.
 */
function moved(bounds) {
  if (presenter === null || opened === null || opened.hz !== bounds.hz) {
    return false;
  }
  if (!presenter.moveTo(bounds)) return false;
  opened = bounds;
  return true;
}

/**
 * Opens the window again where it was. A window that keeps going away
 * (REOPEN_LIMIT times a minute) is an error, and
 * the main process shows the screen in its output window instead.
 */
function reopen() {
  const now = performance.now();
  reopenedAt = [...reopenedAt.filter(at => now - at < REOPEN_WINDOW_MS), now];
  if (reopenedAt.length > REOPEN_LIMIT) {
    throw Error('the presenter window keeps going away');
  }
  if (opened !== null) open(opened);
}

function close() {
  if (presenter === null) return;
  presenter.close();
  dropFrames();
  presenter = null;
}

process.parentPort.on('message', event => {
  const message = event.data;
  try {
    switch (message.type) {
      case 'open': {
        onTop = message.topmost !== false;
        openId = message.openId;
        showId = null;
        picture = 'waiting';
        const bounds = {...message.bounds, hz: message.hz};
        if (!moved(bounds)) open(bounds);
        post({type: 'ready', openId});
        schedule();
        break;
      }
      case 'frame':
        takeFrame(message);
        break;
      case 'show':
        onTop = message.topmost !== false;
        showId = message.showId;
        picture = 'waiting';
        if (presenter?.visible) presenter.setOnTop(onTop);
        mirrorDirty = true;
        break;
      case 'top':
        onTop = message.topmost !== false;
        presenter?.setOnTop(onTop);
        break;
      case 'hide':
        showId = null;
        picture = 'waiting';
        presenter?.hide();
        break;
      case 'transition':
        copiedAtTransition = copiedFrames;
        presenter?.transition(message);
        mirrorDirty = true;
        break;
      case 'mirror':
        mirrorEnabled = message.enabled === true;
        mirrorInFlight = false;
        mirrorPending = false;
        mirrorDue = 0;
        mirrorDirty = mirrorEnabled;
        applyMirror();
        break;
      case 'mirror-ack':
        mirrorInFlight = false;
        break;
      case 'stop':
        close();
        process.exit(0);
        break;
      default:
        break;
    }
  } catch (error) {
    fail(error);
    if (message.type === 'frame' && copying?.id !== message.id) {
      release(message.id);
    }
  }
});
