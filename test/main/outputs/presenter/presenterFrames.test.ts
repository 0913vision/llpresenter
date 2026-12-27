import {afterEach, describe, expect, it, vi} from 'vitest';
import {
  PRESENTER_STALL_MS,
  PresenterFrames,
  type FrameMessage,
} from '@main/outputs/presenter/presenterFrames';

afterEach(() => {
  vi.useRealTimers();
});

function texture(handleBytes = 8) {
  const handle = Buffer.alloc(handleBytes);
  if (handleBytes === 8) handle.writeBigUInt64LE(0xabcn);
  const release = vi.fn();
  return {value: {textureInfo: {handle: {ntHandle: handle}}, release}, release};
}

function setup() {
  const posted: FrameMessage[] = [];
  const stalled = vi.fn();
  const failed = vi.fn();
  const frames = new PresenterFrames({
    post: message => posted.push(message),
    stalled,
    failed,
  });
  return {frames, posted, stalled, failed};
}

describe('PresenterFrames', () => {
  it.each([1, 4])(
    'hands over each paint at one paint every %i ticks with a two-tick copy',
    interval => {
      const {frames, posted} = setup();
      const paintTicks = 120;
      const paints = Array.from({length: paintTicks / interval}, () =>
        texture(),
      );
      for (let tick = 0; tick <= paintTicks; tick += 1) {
        if (tick < paintTicks && tick % interval === 0) {
          const index = tick / interval;
          const paint = paints[index];
          if (!paint) throw new Error('Missing paint');
          frames.take(paint.value, true);
          expect(posted.at(-1)?.id).toBe(index + 1);
        }
        if (tick > 0 && (tick - 1) % interval === 0) {
          frames.copied((tick - 1) / interval + 1);
        }
      }
      expect(posted).toHaveLength(paints.length);
      expect(frames.idle).toBe(true);
      for (const paint of paints) expect(paint.release).toHaveBeenCalledOnce();
    },
  );

  it('keeps two sent frames and only the newest waiting paint', () => {
    const {frames, posted} = setup();
    const paints = Array.from({length: 12}, () => texture());
    for (const paint of paints) frames.take(paint.value, true);
    expect(posted).toEqual([
      {type: 'frame', pid: process.pid, handle: 'abc', id: 1},
      {type: 'frame', pid: process.pid, handle: 'abc', id: 2},
    ]);
    expect(
      paints.filter(paint => paint.release.mock.calls.length === 0),
    ).toEqual([paints[0], paints[1], paints[11]]);
    expect(frames.copied(7)).toBe(false);
    expect(frames.copied(2)).toBe(true);
    expect(frames.copied(2)).toBe(false);
    expect(posted.at(-1)?.id).toBe(3);
    expect(paints[11]?.release).not.toHaveBeenCalled();
    frames.close();
    frames.close();
    for (const paint of paints) expect(paint.release).toHaveBeenCalledOnce();
  });

  it('frees both slots and the waiting paint when the oldest copy stalls', () => {
    vi.useFakeTimers();
    const {frames, stalled} = setup();
    const paints = [texture(), texture(), texture()];
    for (const paint of paints) frames.take(paint.value, true);
    vi.advanceTimersByTime(PRESENTER_STALL_MS);
    expect(stalled).toHaveBeenCalledOnce();
    expect(frames.copied(1)).toBe(false);
    frames.close();
    for (const paint of paints) expect(paint.release).toHaveBeenCalledOnce();
  });

  it('holds frames while the presenter cannot take them and sends the newest once it can', () => {
    const {frames, posted} = setup();
    frames.take(texture().value, false);
    expect(frames.idle).toBe(false);
    expect(posted).toHaveLength(0);

    expect(frames.sendWaiting()).toBe(true);
    expect(posted).toHaveLength(1);
    frames.copied(1);
    expect(frames.idle).toBe(true);
    expect(frames.sendWaiting()).toBe(false);
  });

  it('tells a presenter that took no frame for the stall time, and not one that did', () => {
    vi.useFakeTimers();
    const {frames, stalled} = setup();
    frames.take(texture().value, true);
    vi.advanceTimersByTime(PRESENTER_STALL_MS - 1);
    frames.copied(1);
    frames.take(texture().value, true);
    vi.advanceTimersByTime(PRESENTER_STALL_MS - 1);
    expect(stalled).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);

    expect(stalled).toHaveBeenCalledOnce();
  });

  it('refuses a frame it cannot hand over, and frees everything on close', () => {
    const {frames, failed} = setup();
    const odd = texture(4);
    frames.take(odd.value, true);
    expect(odd.release).toHaveBeenCalledOnce();
    expect(failed).toHaveBeenCalledWith('unsupported texture handle');

    const sent = texture();
    const waiting = texture();
    frames.take(sent.value, true);
    frames.take(waiting.value, true);
    frames.close();
    expect(sent.release).toHaveBeenCalledOnce();
    expect(waiting.release).toHaveBeenCalledOnce();
    expect(frames.idle).toBe(true);
  });
});
