import {describe, expect, it} from 'vitest';
import {
  parseUpdateAction,
  parseUpdateSnapshot,
  parseUpdateVersion,
  parseUpdateRestart,
} from '@core/schema/app/update';
import {LIVE_STATE_LIMITS} from '@core/schema/live/liveLimits';

const snapshot = {revision: 1, visible: true, outputsOn: false, busy: false};

describe('update payloads', () => {
  it.each([
    {kind: 'idle'},
    {kind: 'unsupported'},
    {kind: 'checking'},
    {kind: 'available', version: '1.2.3'},
    {kind: 'downloading', version: '1.2.3', percent: 50},
    {kind: 'downloaded', version: '1.2.3'},
    {kind: 'installing', version: '1.2.3'},
    {kind: 'restarting', version: '1.2.3'},
    {kind: 'error', stage: 'download', version: '1.2.3', reason: 'Offline'},
    {kind: 'latest', version: '1.2.3'},
    {kind: 'error', reason: 'Offline'},
  ])('accepts a bounded %j result', status => {
    expect(parseUpdateSnapshot({...snapshot, status}).ok).toBe(true);
  });
  it('preserves a known reason kind without accepting a raw message as a kind', () => {
    const status = {kind: 'error', reason: 'Offline', reasonKind: 'network'};
    expect(parseUpdateSnapshot({...snapshot, status})).toEqual({
      ok: true,
      value: {...snapshot, status},
    });
    expect(
      parseUpdateSnapshot({
        ...snapshot,
        status: {...status, reasonKind: 'net::ERR_INTERNET_DISCONNECTED'},
      }).ok,
    ).toBe(false);
  });
  it.each([
    null,
    [],
    {...snapshot, status: {kind: 'unknown'}},
    {...snapshot, revision: -1, status: {kind: 'idle'}},
    {...snapshot, visible: 'yes', status: {kind: 'idle'}},
    {...snapshot, notice: 'yes', status: {kind: 'idle'}},
    {...snapshot, status: {kind: 'downloaded', version: 'x'.repeat(65)}},
    {...snapshot, status: {kind: 'error', reason: 'x'.repeat(241)}},
    ...[-1, 101, NaN, Infinity, 1.5].map(percent => ({
      ...snapshot,
      status: {kind: 'downloading', version: '1.2.3', percent},
    })),
  ])('rejects malformed or oversized %j', value => {
    expect(parseUpdateSnapshot(value).ok).toBe(false);
  });
  it.each(['download', 'install', 'later', 'dismiss', 'retry'])(
    'accepts the %s action',
    action => {
      expect(parseUpdateAction({action, revision: 1, ignored: true})).toEqual({
        ok: true,
        value: {action, revision: 1},
      });
    },
  );
  it.each([
    null,
    [],
    {action: 'quit', revision: 1},
    {action: 'install'},
    {action: 'install', revision: 1.2},
  ])('rejects invalid actions %j', value => {
    expect(parseUpdateAction(value).ok).toBe(false);
  });
  it('rejects version strings containing paths or markup', () => {
    expect(parseUpdateVersion('../1.2.3').ok).toBe(false);
    expect(parseUpdateVersion('<b>1.2.3</b>').ok).toBe(false);
  });
  it('validates restart screen identifiers and their count', () => {
    const id = '00000000-0000-4000-8000-000000000001';
    expect(parseUpdateRestart({version: '1.2.3', screens: [id]}).ok).toBe(true);
    expect(
      parseUpdateRestart({version: '1.2.3', screens: ['invalid']}).ok,
    ).toBe(false);
    expect(
      parseUpdateRestart({
        version: '1.2.3',
        screens: Array(LIVE_STATE_LIMITS.outputs + 1).fill(id),
      }).ok,
    ).toBe(false);
  });
});
