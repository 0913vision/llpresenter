import {lyricsSlide} from '@fixtures/core/slides';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {ShowService} from '@core/schema/services/showService';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {
  applyService,
  openItem,
  openServiceOrder,
  startServiceSync,
} from '@renderer/session/show/show';
import {useShow} from '@renderer/session/show/showStore';

function serviceOf(overrides: Partial<ShowService> = {}): ShowService {
  return {
    revision: 1,
    id: 'sunday',
    name: '주일 예배',
    readOnly: false,
    rows: [
      {kind: 'header', id: 'praise', title: '찬양'},
      {kind: 'song', id: 'a', title: 'A'},
      {kind: 'song', id: 'b', title: 'B', problem: 'missing-song'},
    ],
    tiles: {
      a: [
        {
          slide: lyricsSlide(5, ['one']),
          auto: {},
          caption: '1절',
          labelColor: '#5FB8C2',
        },
        {
          slide: lyricsSlide(6, ['two']),
          auto: {},
          caption: '후렴',
          labelColor: '#D68F5F',
        },
        {
          slide: lyricsSlide(7, ['three']),
          auto: {},
          caption: '2절',
          labelColor: '#5FB8C2',
        },
      ],
    },
    ...overrides,
  };
}

beforeEach(() => {
  applyService(null);
});

afterEach(() => {
  delete window.llp;
});

describe('applyService', () => {
  it('opens the first item even when it has no slides', () => {
    applyService(serviceOf({tiles: {}}));
    expect(useShow.getState()).toMatchObject({
      openItemId: 'a',
      selectedTile: 0,
    });
  });

  it('keeps a choice made between the push and the open reply', () => {
    applyService(serviceOf());
    openItem('b');
    openServiceOrder(serviceOf());
    expect(useShow.getState().openItemId).toBe('b');
  });

  it('shows the rows, tiles, name, and read-only flag', () => {
    applyService(serviceOf({readOnly: true}));
    expect(useShow.getState()).toMatchObject({
      revision: 1,
      serviceId: 'sunday',
      serviceName: '주일 예배',
      readOnly: true,
    });
    expect(useShow.getState().rows).toHaveLength(3);
    expect(useShow.getState().tiles['a']).toHaveLength(3);
  });

  it('drops a revision older than the one shown for the same service', () => {
    applyService(serviceOf({revision: 5, name: 'new'}));
    applyService(serviceOf({revision: 4, name: 'old'}));
    expect(useShow.getState()).toMatchObject({revision: 5, serviceName: 'new'});
  });

  it('takes the same revision and a newer one', () => {
    applyService(serviceOf({revision: 5}));
    applyService(serviceOf({revision: 5, name: 'same'}));
    applyService(serviceOf({revision: 6, name: 'next'}));
    expect(useShow.getState().serviceName).toBe('next');
  });

  it('takes another service even with a lower revision', () => {
    applyService(serviceOf({revision: 9}));
    applyService(serviceOf({revision: 1, id: 'other', name: 'other'}));
    expect(useShow.getState()).toMatchObject({
      serviceId: 'other',
      serviceName: 'other',
    });
  });

  it('keeps the open item and the selected tile when they are still there', () => {
    applyService(serviceOf());
    openItem('a');
    useShow.setState({selectedTile: 1});
    applyService(serviceOf({revision: 2}));
    expect(useShow.getState()).toMatchObject({
      openItemId: 'a',
      selectedTile: 1,
    });
  });

  it('closes the open item when it is gone', () => {
    applyService(serviceOf());
    openItem('a');
    applyService(
      serviceOf({revision: 2, rows: [{kind: 'song', id: 'b', title: 'B'}]}),
    );
    expect(useShow.getState()).toMatchObject({
      openItemId: null,
      selectedTile: 0,
    });
  });

  it('keeps the insertion target when its row becomes a section', () => {
    applyService(serviceOf());
    openItem('a');
    applyService(
      serviceOf({
        revision: 2,
        rows: [
          {kind: 'header', id: 'a', title: 'A'},
          {kind: 'song', id: 'b', title: 'B'},
        ],
      }),
    );
    expect(useShow.getState()).toMatchObject({
      openItemId: 'a',
      selectedTile: 0,
    });
  });

  it('empties everything when no service is open', () => {
    applyService(serviceOf());
    openItem('a');
    applyService(null);
    expect(useShow.getState()).toMatchObject({
      revision: null,
      serviceId: null,
      serviceName: '',
      readOnly: false,
      rows: [],
      tiles: {},
      openItemId: null,
    });
  });

  it('accepts a service again after none was open', () => {
    applyService(serviceOf({revision: 8}));
    applyService(null);
    applyService(serviceOf({revision: 1}));
    expect(useShow.getState().revision).toBe(1);
  });
});

describe('startServiceSync', () => {
  it('does nothing outside Electron', () => {
    expect(() => startServiceSync()()).not.toThrow();
  });

  it('shows the service it reads and the ones that are pushed', async () => {
    let push: (service: ShowService | null) => void = () => undefined;
    window.llp = mockLlpApi({
      service: {
        get: () => Promise.resolve(serviceOf({revision: 1})),
        subscribe: listener => {
          push = listener;
          return () => undefined;
        },
      },
    });
    startServiceSync();
    await vi.waitFor(() => expect(useShow.getState().revision).toBe(1));
    expect(useShow.getState().openItemId).toBe('a');
    push(serviceOf({revision: 2, name: 'pushed'}));
    expect(useShow.getState().serviceName).toBe('pushed');
  });

  describe('a read that is slower than a push', () => {
    interface Channel {
      push: (service: ShowService | null) => void;
      answer: (service: ShowService | null) => void;
      fail: (error: Error) => void;
    }

    function installSlowRead(): Channel {
      const channel: Channel = {
        push: () => undefined,
        answer: () => undefined,
        fail: () => undefined,
      };
      window.llp = mockLlpApi({
        service: {
          get: () =>
            new Promise((resolve, reject) => {
              channel.answer = resolve;
              channel.fail = reject;
            }),
          subscribe: listener => {
            channel.push = listener;
            return () => undefined;
          },
        },
      });
      return channel;
    }

    async function settle(): Promise<void> {
      await Promise.resolve();
      await Promise.resolve();
    }

    it('drops a read of another service after a push', async () => {
      const channel = installSlowRead();
      startServiceSync();
      channel.push(serviceOf({id: 'new', revision: 1, name: 'pushed'}));
      channel.answer(serviceOf({id: 'old', revision: 9, name: 'read'}));
      await settle();
      expect(useShow.getState()).toMatchObject({
        serviceId: 'new',
        serviceName: 'pushed',
      });
    });

    it('drops a read that has a service after a push of none', async () => {
      const channel = installSlowRead();
      startServiceSync();
      channel.push(null);
      channel.answer(serviceOf());
      await settle();
      expect(useShow.getState().serviceId).toBeNull();
    });

    it('drops a read of none after a push of a service', async () => {
      const channel = installSlowRead();
      startServiceSync();
      channel.push(serviceOf({name: 'pushed'}));
      channel.answer(null);
      await settle();
      expect(useShow.getState().serviceName).toBe('pushed');
    });
  });

  describe('after the sync was stopped', () => {
    it('ignores a read that resolves later', async () => {
      let answer: (service: ShowService | null) => void = () => undefined;
      window.llp = mockLlpApi({
        service: {
          get: () =>
            new Promise(resolve => {
              answer = resolve;
            }),
        },
      });
      startServiceSync()();
      answer(serviceOf({name: 'late'}));
      await Promise.resolve();
      await Promise.resolve();
      expect(useShow.getState().serviceId).toBeNull();
    });

    it('ignores a push that is still delivered', () => {
      let push: (service: ShowService | null) => void = () => undefined;
      window.llp = mockLlpApi({
        service: {
          subscribe: listener => {
            push = listener;
            return () => undefined;
          },
        },
      });
      startServiceSync()();
      push(serviceOf());
      expect(useShow.getState().serviceId).toBeNull();
    });
  });

  it('stops listening when the returned function is called', () => {
    const unsubscribe = vi.fn();
    window.llp = mockLlpApi({service: {subscribe: () => unsubscribe}});
    startServiceSync()();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('keeps what is shown when the read fails', async () => {
    window.llp = mockLlpApi({
      service: {get: () => Promise.reject(new Error('no service'))},
    });
    applyService(serviceOf());
    startServiceSync();
    await Promise.resolve();
    await Promise.resolve();
    expect(useShow.getState().serviceName).toBe('주일 예배');
  });
});
