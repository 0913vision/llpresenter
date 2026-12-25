import {lyricsSlide} from '@fixtures/core/slides';
import {describe, expect, it, vi} from 'vitest';
import {
  parseServiceDocument,
  type ServiceDocument,
} from '@core/schema/services/contentDocuments';
import {isRecord} from '@core/common/guards';
import {
  createServiceId,
  createServiceItemId,
  createSongId,
} from '@core/schema/common/ids';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {
  ServiceItemClipboard,
  serviceItemClipboardFor,
} from '@renderer/session/service/serviceItemClipboard';

const serviceId = createServiceId('10000000-0000-4000-8000-000000000001');
const first = createServiceItemId('20000000-0000-4000-8000-000000000001');
const second = createServiceItemId('20000000-0000-4000-8000-000000000002');
const third = createServiceItemId('20000000-0000-4000-8000-000000000003');
const songId = createSongId('30000000-0000-4000-8000-000000000001');
const slides = [lyricsSlide(1, 'Original song slide', {label: 'Verse'})];

function document(order: readonly unknown[]): ServiceDocument {
  const parsed = parseServiceDocument({
    service: {
      format: 'llservice',
      schemaVersion: 1,
      id: serviceId,
      name: 'Invented service',

      order,
    },
    revision: 1,
    access: 'editable',
  });
  if (!parsed.ok || parsed.value === null) {
    throw new Error('Invalid clipboard fixture');
  }
  return parsed.value;
}

function metadata(item: unknown): unknown {
  if (!isRecord(item)) throw new Error('Missing clipboard item');
  return item.future;
}

function setup(
  order: readonly unknown[] = [
    {
      id: first,
      kind: 'song',
      name: '곡',
      song: songId,
      slides,
      future: 'First',
    },
    {id: second, kind: 'header', name: 'Second'},
    {
      id: third,
      kind: 'later',
      name: 'Third',
      futureKind: {slides: [{id: 'nested', lines: ['Third']}]},
    },
  ],
) {
  const state: {document: ServiceDocument | null} = {document: document(order)};
  const get = vi.fn(() => Promise.resolve(state.document));
  const log = vi.fn();
  const api = mockLlpApi({services: {get}, log: {write: log}});
  return {state, get, log, api, clipboard: new ServiceItemClipboard(api)};
}

describe('service item clipboard', () => {
  it('snapshots selected rows in service order and gives every paste independent complete items', async () => {
    const nested = {
      slides: [{id: 'nested', lines: ['Original']}],
      links: ['nested'],
    };
    const {clipboard, state} = setup([
      {
        id: first,
        kind: 'song',
        name: '곡',
        song: songId,
        slides,
        future: nested,
      },
      {id: second, kind: 'header', name: 'Not selected'},
      {id: third, kind: 'later', name: 'Third', futureKind: {value: 3}},
    ]);
    expect(await clipboard.copy(serviceId, new Set([third, first]))).toEqual({
      ok: true,
      value: true,
    });
    nested.slides[0]?.lines.push('Changed after copy');
    state.document = null;
    const pasted = clipboard.createItems();
    expect(pasted).toMatchObject([
      {
        song: songId,
        slides,
        future: {
          slides: [{id: 'nested', lines: ['Original']}],
          links: ['nested'],
        },
      },
      {futureKind: {value: 3}},
    ]);
    expect(pasted.map(item => item.id)).not.toContain(first);
    expect(new Set(pasted.map(item => item.id)).size).toBe(2);
    const repeated = clipboard.createItems();
    expect(repeated[0]?.id).not.toBe(pasted[0]?.id);
    expect(metadata(repeated[0])).not.toBe(metadata(pasted[0]));
    expect(metadata(repeated[0])).toEqual(metadata(pasted[0]));
  });

  it('refuses a cut snapshot from a different revision', async () => {
    const {clipboard} = setup();
    expect(await clipboard.copy(serviceId, new Set([first]), 999)).toEqual({
      ok: false,
      error: 'missing',
    });
    expect(clipboard.getCount()).toBe(0);
  });

  it('allows copying a read-only source and keeps only the latest overlapping copy request', async () => {
    const {clipboard, get} = setup();
    let finish: ((value: ServiceDocument) => void) | undefined;
    get.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = resolve;
        }),
    );
    const older = clipboard.copy(serviceId, new Set([first]));
    await clipboard.copy(serviceId, new Set([third]));
    finish?.({
      ...document([
        {id: first, kind: 'song', name: '곡', song: songId, slides},
      ]),
      access: 'readOnly',
    });
    expect(await older).toEqual({ok: true, value: false});
    expect(clipboard.createItems()).toMatchObject([
      {futureKind: {slides: [{lines: ['Third']}]}},
    ]);
    get.mockResolvedValueOnce({
      ...document([
        {id: first, kind: 'song', name: '곡', song: songId, slides},
      ]),
      access: 'readOnly',
    });
    expect(await clipboard.copy(serviceId, new Set([first]))).toEqual({
      ok: true,
      value: true,
    });
  });

  it('keeps the old clipboard when the source is gone, incomplete, empty, oversized or unreadable', async () => {
    const {clipboard, state, get, log} = setup();
    await clipboard.copy(serviceId, new Set([first]));
    expect(await clipboard.copy(serviceId, new Set())).toEqual({
      ok: false,
      error: 'empty',
    });
    expect(await clipboard.copy(serviceId, new Set([first, 'gone']))).toEqual({
      ok: false,
      error: 'missing',
    });
    state.document = document([
      {
        id: first,
        kind: 'later',
        name: 'First',
        futureKind: 'x'.repeat(16 * 1024 * 1024),
      },
    ]);
    expect(await clipboard.copy(serviceId, new Set([first]))).toEqual({
      ok: false,
      error: 'full',
    });
    state.document = null;
    expect(await clipboard.copy(serviceId, new Set([first]))).toEqual({
      ok: false,
      error: 'missing',
    });
    get.mockRejectedValueOnce(new Error('Read failed'));
    expect(await clipboard.copy(serviceId, new Set([first]))).toEqual({
      ok: false,
      error: 'failed',
    });
    expect(log).toHaveBeenCalledOnce();
    expect(clipboard.createItems()).toMatchObject([
      {song: songId, future: 'First'},
    ]);
  });

  it('shares one clipboard per API and releases subscribers', async () => {
    const {api} = setup();
    const clipboard = serviceItemClipboardFor(api);
    expect(serviceItemClipboardFor(api)).toBe(clipboard);
    const changed = vi.fn();
    const stop = clipboard.subscribe(changed);
    await clipboard.copy(serviceId, new Set([first]));
    expect(clipboard.getCount()).toBe(1);
    expect(changed).toHaveBeenCalledOnce();
    stop();
    await clipboard.copy(serviceId, new Set([first, second]));
    expect(changed).toHaveBeenCalledOnce();
    expect(serviceItemClipboardFor(setup().api).getCount()).toBe(0);
  });
});
