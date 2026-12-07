import {describe, expect, it, vi} from 'vitest';
import {pushYoutubeState} from '@main/youtube/register';

vi.mock('electron', () => ({}));

describe('broadcast state push', () => {
  it('does not fail before the window exists or send to a destroyed window', () => {
    const log = {warn: vi.fn(), error: vi.fn()};
    const state = {signedIn: false, streams: [], health: 'noData' as const};
    const send = vi.fn();
    expect(() =>
      pushYoutubeState(
        () => {
          throw new Error('No window');
        },
        state,
        log,
      ),
    ).not.toThrow();
    log.warn.mockClear();
    pushYoutubeState(() => null, state, log);
    expect(log.warn).not.toHaveBeenCalled();
    pushYoutubeState(() => ({isDestroyed: () => true, send}), state, log);
    expect(send).not.toHaveBeenCalled();
    pushYoutubeState(() => ({isDestroyed: () => false, send}), state, log);
    expect(send).toHaveBeenCalledWith('youtube:changed', state);
  });
});
