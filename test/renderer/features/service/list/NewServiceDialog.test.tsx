import {act, render, screen, waitFor, within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import type {LiveCommand} from '@core/schema/live/liveCommand';
import type {TemplateDocument} from '@core/schema/services/contentDocuments';
import type {ContentEdit, EditResult} from '@core/schema/services/contentEdit';
import type {
  ServiceOpenRequest,
  ServiceOpenResult,
} from '@core/schema/services/serviceOpen';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {applyService} from '@renderer/session/show/show';
import {useLive} from '@renderer/session/live';
import {emptyLiveState} from '@core/schema/live/live';
import {sampleService} from '@fixtures/renderer/session/sampleService';
import {
  hoverForTooltip,
  resetTooltips,
} from '@fixtures/renderer/ui/tooltipTesting';
import {NewServiceDialog} from '@renderer/features/service/list/NewServiceDialog';
import {
  ids,
  librarySongs,
  pastDocument,
  serviceEntries,
  templateDocument,
  templateEntries,
  titles,
} from '@fixtures/core/serviceList';
import {useShow} from '@renderer/session/show/showStore';

const REFUSED: EditResult = {
  ok: false,
  error: {reason: 'invalid', message: 'Refused in the test'},
};

function accepted(edit: ContentEdit): EditResult {
  return {
    ok: true,
    value: {
      id: ids.created,
      revision: edit.type === 'service.delete' ? null : 1,
    },
  };
}

function setup(
  answer: (edit: ContentEdit) => EditResult | Error = accepted,
  sourceTemplate: TemplateDocument = templateDocument,
  past: typeof pastDocument = pastDocument,
) {
  const edits: ContentEdit[] = [];
  const sent: LiveCommand[] = [];
  const open = vi.fn(
    ({serviceId}: ServiceOpenRequest): Promise<ServiceOpenResult> =>
      Promise.resolve({
        ok: true,
        value: {...sampleService, id: serviceId, name: '새로 만든 예배'},
      }),
  );
  window.llp = mockLlpApi({
    templates: {
      list: () =>
        Promise.resolve(
          templateEntries.map(entry => ({
            ...entry,
            savedAt: Date.parse('2025-11-23T12:00:00+09:00'),
          })),
        ),
      get: () => Promise.resolve(sourceTemplate),
    },
    services: {
      list: () =>
        Promise.resolve(
          serviceEntries.map(entry => ({
            ...entry,
            name: past.service.name,
            itemCount: 3,
            savedAt: Date.parse('2026-10-25T12:00:00+09:00'),
          })),
        ),
      get: () => Promise.resolve(past),
    },
    songs: {list: () => Promise.resolve(librarySongs)},
    content: {
      edit: edit => {
        edits.push(edit);
        const result = answer(edit);
        return result instanceof Error
          ? Promise.reject(result)
          : Promise.resolve(result);
      },
    },
    service: {open},
    live: {send: command => sent.push(command)},
  });
  const onClose = vi.fn();
  const onProblem = vi.fn();
  const onSave = vi.fn();
  render(
    <NewServiceDialog
      onClose={onClose}
      onProblem={onProblem}
      saveTemplate={{disabled: false, onSave}}
    />,
  );
  return {edits, sent, open, onClose, onProblem, onSave};
}

function row(name: string): HTMLElement {
  return screen.getByRole('treeitem', {name});
}

function createButton(): HTMLElement {
  return screen.getByRole('button', {name: '만들기'});
}

beforeAll(() => {
  Element.prototype.scrollIntoView = () => undefined;
});

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn();
      disconnect = vi.fn();
    },
  );
  vi.useFakeTimers({toFake: ['Date'], now: new Date(2026, 9, 26, 8, 40)});
  applyService(null);
  useLive.setState({state: null});
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetTooltips();
  vi.useRealTimers();
  delete window.llp;
});

describe('NewServiceDialog', () => {
  function putOutputOnAir(): void {
    useLive.setState({
      state: {
        ...emptyLiveState(),
        outputs: {screen: true},
        stageMessage: 'Live message',
      },
    });
  }

  it.each(['빈 예배', '주일 예배', '지난 주일 예배'])(
    'asks to create from %s on Enter after a single click selects it',
    async name => {
      const {edits} = setup();
      putOutputOnAir();
      const source = await screen.findByRole('option', {name});
      await userEvent.click(source);
      await waitFor(() =>
        expect(source.getAttribute('aria-selected')).toBe('true'),
      );
      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(edits).toEqual([]);
      await userEvent.keyboard('{Enter}');
      expect(
        await screen.findByRole('alertdialog', {
          name: '모든 화면을 대기 화면으로 바꾸고 새 예배를 만드시겠습니까?',
        }),
      ).toBeDefined();
      expect(edits).toEqual([]);
    },
  );

  it('confirms a double click on the template and creates once after approval', async () => {
    const {edits, onClose} = setup();
    putOutputOnAir();
    await userEvent.dblClick(
      await screen.findByRole('option', {name: '주일 예배'}),
    );
    const question = await screen.findByRole('alertdialog', {
      name: '모든 화면을 대기 화면으로 바꾸고 새 예배를 만드시겠습니까?',
    });
    await userEvent.click(
      within(question).getByRole('button', {name: '만들기'}),
    );
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(edits.map(edit => edit.type)).toEqual([
      'service.create',
      'service.importItems',
    ]);
  });

  it('ignores Enter and double click on a source with an empty name', async () => {
    const {edits, onProblem} = setup();
    putOutputOnAir();
    await userEvent.clear(await screen.findByRole('textbox', {name: '이름'}));
    const source = screen.getByRole('option', {name: '주일 예배'});
    await userEvent.click(source);
    await userEvent.keyboard('{Enter}');
    await userEvent.dblClick(source);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(edits).toEqual([]);
    expect(onProblem).not.toHaveBeenCalled();
  });

  it.each(['click', 'Enter', 'double click'])(
    'saves the template once on %s',
    async method => {
      const {edits, onSave} = setup();
      const button = await screen.findByRole('button', {
        name: '예배를 템플릿으로 저장…',
      });
      if (method === 'Enter') {
        act(() => button.focus());
        await userEvent.keyboard('{Enter}');
      } else if (method === 'double click') await userEvent.dblClick(button);
      else await userEvent.click(button);
      expect(onSave).toHaveBeenCalledOnce();
      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(edits).toEqual([]);
    },
  );

  it('starts from the open service and distinguishes sources of the same name', async () => {
    const service = {
      ...pastDocument.service,
      name: '주일 예배',
      order: templateDocument.template.order,
    };
    applyService({...sampleService, id: service.id, name: service.name});
    setup(accepted, templateDocument, {...pastDocument, service});
    expect(
      await screen.findByRole('region', {name: '지난 예배 주일 예배'}),
    ).toBeDefined();
    expect(
      screen
        .getByRole('checkbox', {name: '지난 예배 주일 예배'})
        .getAttribute('aria-checked'),
    ).toBe('true');
    const current = screen.getByRole('option', {
      name: '주일 예배',
      selected: true,
    });
    expect(current.textContent).toContain('항목 3개, 10월 25일 저장');
    const template = screen.getByRole('option', {
      name: '주일 예배',
      selected: false,
    });
    expect(template.textContent).toContain('항목 3개, 2025년 11월 23일 저장');
    await userEvent.click(template);
    expect(
      await screen.findByRole('region', {name: '템플릿 주일 예배'}),
    ).toBeDefined();
  });

  it('starts from the first 템플릿 with every item checked and no time field', async () => {
    setup();
    expect(
      await screen.findByRole('treeitem', {name: titles.first}),
    ).toBeDefined();
    expect(
      screen
        .getByRole('checkbox', {name: '템플릿 주일 예배'})
        .getAttribute('aria-checked'),
    ).toBe('true');
    expect(row('찬양').getAttribute('aria-checked')).toBe('true');
    expect(
      within(screen.getByRole('region', {name: '템플릿 주일 예배'})).getByText(
        '항목 3개',
      ),
    ).toBeDefined();
    expect(screen.getByRole('textbox', {name: '이름'})).toHaveProperty(
      'value',
      '주일 예배',
    );
    expect(screen.queryByRole('button', {name: '시간'})).toBeNull();
    expect(screen.getByRole('option', {name: /빈 예배/})).toBeDefined();
  });

  it('draws nothing until the lists and the first source have answered, then opens full', async () => {
    setup();
    expect(screen.queryByRole('dialog')).toBeNull();
    const dialog = await screen.findByRole('dialog', {name: '새 예배'});
    expect(
      within(dialog).getByRole('treeitem', {name: titles.first}),
    ).toBeDefined();
    expect(within(dialog).getByRole('option', {name: /빈 예배/})).toBeDefined();
  });

  it('creates from the 템플릿 with the checked items and opens it without an output command', async () => {
    const {edits, sent, open, onClose, onProblem} = setup();
    await userEvent.click(
      await screen.findByRole('treeitem', {name: titles.second}),
    );
    expect(row('찬양').getAttribute('aria-checked')).toBe('mixed');
    expect(
      screen
        .getByRole('checkbox', {name: '템플릿 주일 예배'})
        .getAttribute('aria-checked'),
    ).toBe('mixed');
    await userEvent.click(createButton());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(edits).toEqual([
      {
        type: 'service.create',
        name: '주일 예배',

        templateId: null,
      },
      {
        type: 'service.importItems',
        serviceId: ids.created,
        from: {kind: 'template', id: ids.template},
        itemIds: [ids.doxology, ids.psalm, ids.offering, ids.closing],
      },
    ]);
    expect(open).toHaveBeenCalledWith({serviceId: ids.created});
    expect(useShow.getState().serviceId).toBe(ids.created);
    expect(useShow.getState().openItemId).toBe('countdown');
    expect(sent).toEqual([]);
    expect(onProblem).not.toHaveBeenCalled();
  });

  it('confirms live output before creating anything and preserves it on Escape', async () => {
    const {edits, open, onClose} = setup();
    const initial = emptyLiveState();
    const live = {
      ...initial,
      outputs: {screen: true},
      stageMessage: 'Live message',
    };
    useLive.setState({state: live});
    await screen.findByRole('treeitem', {name: titles.first});
    await userEvent.click(createButton());
    const guard = await screen.findByRole('alertdialog', {
      name: '모든 화면을 대기 화면으로 바꾸고 새 예배를 만드시겠습니까?',
    });
    expect(document.activeElement).toBe(
      within(guard).getByRole('button', {name: '취소'}),
    );
    await userEvent.keyboard('{Escape}');
    expect(edits).toEqual([]);
    expect(open).not.toHaveBeenCalled();
    expect(useLive.getState().state).toBe(live);
    await userEvent.click(createButton());
    await userEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: '만들기',
      }),
    );
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(open).toHaveBeenCalledWith({serviceId: ids.created});
  });

  it('stays open while a create is on its way, then closes', async () => {
    let answer: (result: EditResult) => void = () => undefined;
    const onClose = vi.fn();
    window.llp = mockLlpApi({
      templates: {
        list: () => Promise.resolve(templateEntries),
        get: () => Promise.resolve(templateDocument),
      },
      services: {list: () => Promise.resolve(serviceEntries)},
      songs: {list: () => Promise.resolve(librarySongs)},
      content: {
        edit: edit =>
          edit.type === 'service.create'
            ? new Promise(resolve => {
                answer = resolve;
              })
            : Promise.resolve(accepted(edit)),
      },
      service: {
        open: ({serviceId}) =>
          Promise.resolve({
            ok: true,
            value: {...sampleService, id: serviceId},
          }),
      },
    });
    render(<NewServiceDialog onClose={onClose} onProblem={() => undefined} />);
    await screen.findByRole('treeitem', {name: titles.first});
    await userEvent.click(createButton());
    await userEvent.click(screen.getByRole('button', {name: '취소'}));
    await userEvent.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => {
      answer(
        accepted({
          type: 'service.create',
          name: '',

          templateId: null,
        }),
      );
      await Promise.resolve();
    });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(useShow.getState().serviceId).toBe(ids.created);
  });

  it('keeps 만들기 unavailable while the name is empty, with the reason', async () => {
    const {edits} = setup();
    const name = await screen.findByRole('textbox', {name: '이름'});
    await screen.findByRole('treeitem', {name: titles.first});
    await userEvent.clear(name);
    await userEvent.type(name, '   ');
    expect(createButton().getAttribute('aria-disabled')).toBe('true');
    await userEvent.click(createButton());
    await userEvent.keyboard('{Enter}');
    expect(edits).toEqual([]);
    const tooltip = await hoverForTooltip(createButton());
    expect(tooltip?.textContent).toBe('예배 이름을 입력하십시오.');
  });

  it('creates an empty service from 빈 예배 without using the current hour', async () => {
    const {edits, onClose} = setup();
    await userEvent.click(await screen.findByRole('option', {name: /빈 예배/}));
    expect(screen.getByRole('textbox', {name: '이름'})).toHaveProperty(
      'value',
      '새 예배',
    );
    expect(screen.getByRole('region', {name: '빈 예배'})).toBeDefined();
    expect(screen.queryByRole('checkbox', {name: '빈 예배'})).toBeNull();
    expect(screen.queryByRole('button', {name: '시간'})).toBeNull();
    await userEvent.click(createButton());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(edits).toEqual([
      {
        type: 'service.create',
        name: '새 예배',

        templateId: null,
      },
    ]);
  });

  it('starts from a past service with its items checked without copying its time', async () => {
    const {edits, onClose} = setup();
    await userEvent.click(
      await screen.findByRole('option', {name: /지난 주일 예배/}),
    );
    expect(
      (await screen.findByRole('treeitem', {name: titles.first})).getAttribute(
        'aria-checked',
      ),
    ).toBe('true');
    expect(screen.queryByRole('button', {name: '시간'})).toBeNull();
    await userEvent.click(createButton());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(edits[0]).toMatchObject({
      type: 'service.create',
    });
    expect(edits[1]).toEqual({
      type: 'service.importItems',
      serviceId: ids.created,
      from: {kind: 'service', id: ids.past},
      itemIds: [ids.pastSong],
    });
  });

  it('keeps a typed name when the operator picks another source', async () => {
    setup();
    const name = await screen.findByRole('textbox', {name: '이름'});
    await screen.findByRole('treeitem', {name: titles.first});
    await userEvent.clear(name);
    await userEvent.type(name, '추수감사 예배');
    await userEvent.click(screen.getByRole('option', {name: /빈 예배/}));
    expect(name).toHaveProperty('value', '추수감사 예배');
  });

  it('deletes the new service again when its items can not be copied', async () => {
    const {edits, onClose, onProblem} = setup(edit =>
      edit.type === 'service.importItems' ? REFUSED : accepted(edit),
    );
    await screen.findByRole('treeitem', {name: titles.first});
    await userEvent.click(createButton());
    await waitFor(() => expect(onProblem).toHaveBeenCalled());
    expect(edits.map(edit => edit.type)).toEqual([
      'service.create',
      'service.importItems',
      'service.delete',
    ]);
    expect(onProblem.mock.calls[0]?.[0]).toMatchObject({
      title: '새 예배를 만들 수 없습니다.',
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(createButton().getAttribute('aria-disabled')).toBeNull();
  });

  it('reports a refused create and keeps the dialog', async () => {
    const {edits, open, onClose, onProblem} = setup(() => REFUSED);
    await screen.findByRole('treeitem', {name: titles.first});
    await userEvent.click(createButton());
    await waitFor(() => expect(onProblem).toHaveBeenCalled());
    expect(edits).toHaveLength(1);
    expect(open).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('goes on when the new file waits to be saved', async () => {
    const {open, onClose} = setup(() => ({
      ok: false,
      error: {
        reason: 'write-failed',
        message: 'Disk full in the test',
        applied: {id: ids.created, revision: 1},
        unchangedFiles: ['service.llservice'],
      },
    }));
    await screen.findByRole('treeitem', {name: titles.first});
    await userEvent.click(createButton());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(open).toHaveBeenCalledWith({serviceId: ids.created});
  });

  it('closes and reports when the new service can not be opened', async () => {
    const {open, onClose, onProblem} = setup();
    open.mockResolvedValueOnce({ok: false, error: {reason: 'failed'}});
    await screen.findByRole('treeitem', {name: titles.first});
    await userEvent.click(createButton());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onProblem.mock.calls[0]?.[0]).toMatchObject({
      title: '새 예배를 열 수 없습니다.',
    });
    expect(useShow.getState().serviceId).toBeNull();
  });

  it('checks every item again when the operator returns to a source', async () => {
    setup();
    await userEvent.click(
      await screen.findByRole('treeitem', {name: titles.second}),
    );
    expect(row(titles.second).getAttribute('aria-checked')).toBe('false');
    await userEvent.click(screen.getByRole('option', {name: '빈 예배'}));
    await userEvent.click(screen.getByRole('option', {name: /^주일 예배/}));
    expect(
      (await screen.findByRole('treeitem', {name: titles.second})).getAttribute(
        'aria-checked',
      ),
    ).toBe('true');
  });

  it.each(['click', 'boundary'] as const)(
    'keeps exclusions when the selected source is selected again by %s',
    async method => {
      const user = userEvent.setup();
      const {edits, onClose} = setup();
      const source = await screen.findByRole('option', {
        name: /지난 주일 예배/,
      });
      await user.click(source);
      const item = await screen.findByRole('treeitem', {name: titles.first});
      await user.click(item);
      expect(item.getAttribute('aria-checked')).toBe('false');
      if (method === 'click') await user.click(source);
      else {
        act(() => source.focus());
        await user.keyboard('{End}{ArrowDown}');
      }
      expect(item.getAttribute('aria-checked')).toBe('false');
      await user.click(createButton());
      await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
      expect(edits.some(edit => edit.type === 'service.importItems')).toBe(
        false,
      );
    },
  );

  it('deletes the new service again when copying its items is rejected', async () => {
    const {edits, open, onClose, onProblem} = setup(edit =>
      edit.type === 'service.importItems'
        ? new Error('Copy failed in the test')
        : accepted(edit),
    );
    await screen.findByRole('treeitem', {name: titles.first});
    await userEvent.click(createButton());
    await waitFor(() => expect(onProblem).toHaveBeenCalled());
    expect(edits.map(edit => edit.type)).toEqual([
      'service.create',
      'service.importItems',
      'service.delete',
    ]);
    expect(onProblem.mock.calls[0]?.[0]).toMatchObject({
      title: '새 예배를 만들 수 없습니다.',
    });
    expect(open).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('opens the empty new service and closes when it can not be deleted either', async () => {
    const {edits, open, onClose, onProblem} = setup(edit =>
      edit.type === 'service.create'
        ? accepted(edit)
        : edit.type === 'service.importItems'
          ? REFUSED
          : new Error('Delete failed in the test'),
    );
    await screen.findByRole('treeitem', {name: titles.first});
    await userEvent.click(createButton());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(edits).toHaveLength(3);
    expect(open).toHaveBeenCalledWith({serviceId: ids.created});
    expect(useShow.getState().serviceId).toBe(ids.created);
    expect(onProblem.mock.calls[0]?.[0]).toMatchObject({
      title: '항목을 가져올 수 없습니다.',
    });
  });

  it('closes, without making it twice, when opening the new service is rejected', async () => {
    const {edits, open, onClose, onProblem} = setup();
    open.mockRejectedValueOnce(new Error('Open failed in the test'));
    await screen.findByRole('treeitem', {name: titles.first});
    await userEvent.click(createButton());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(edits.map(edit => edit.type)).toEqual([
      'service.create',
      'service.importItems',
    ]);
    expect(onProblem.mock.calls[0]?.[0]).toMatchObject({
      title: '새 예배를 열 수 없습니다.',
    });
  });
});
