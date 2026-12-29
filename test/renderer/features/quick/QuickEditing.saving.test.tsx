import * as v from 'valibot';
import {lastLiveCommand} from '@fixtures/renderer/session/liveCommands';
import {
  act,
  fireEvent,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';
import type {EditResult} from '@core/schema/services/contentEdit';
import {parseServiceDocument} from '@core/schema/services/contentDocuments';
import {macroIdSchema, createQuickItemId} from '@core/schema/common/ids';
import {isKnownQuickItem, MAX_QUICK_ITEMS} from '@core/schema/tools/quick';
import {useLive} from '@renderer/session/live';
import {openLibrarySong} from '@renderer/session/show/showLibrary';
import {pendingWritesOf} from '@renderer/platform/documents/pendingWrites';
import {openBiblePassage} from '@renderer/features/bible/passageActions';
import {panelPassage} from '@fixtures/contracts/ipc/bibleApi';
import {newQuickItem, saveQuickEdit} from '@renderer/features/quick/quickEdits';
import {useQuickEditing} from '@renderer/features/quick/useQuickEditing';
import {quickRunner} from '@renderer/features/quick/quickActions';
import {
  deferred,
  quickDocument,
  quickId,
  quickItem,
} from '@fixtures/renderer/features/tools/quickTesting';
import {
  setup,
  failPersistedEdit,
  openAddMenu,
} from '@fixtures/renderer/features/quick/quickEditingFixtures';
import {useShow} from '@renderer/session/show/showStore';

describe('quick editing', () => {
  it('retains an applied rename draft and its disk warning until saving succeeds', async () => {
    const fixture = setup();
    failPersistedEdit(fixture.edit);
    fixture.mount();
    fireEvent.contextMenu(
      await screen.findByRole('button', {name: '저장된 곡'}),
    );
    fireEvent.click(await screen.findByRole('menuitem', {name: '이름 바꾸기'}));
    fireEvent.change(screen.getByRole('textbox', {name: '빠른 실행 이름'}), {
      target: {value: '적용된 이름'},
    });
    fireEvent.keyDown(screen.getByRole('textbox', {name: '빠른 실행 이름'}), {
      key: 'Enter',
    });
    await waitFor(() =>
      expect(
        screen
          .getByRole('textbox', {name: '빠른 실행 이름'})
          .getAttribute('aria-invalid'),
      ).toBe('true'),
    );
    expect(screen.getByDisplayValue('적용된 이름')).toBeDefined();
    expect(fixture.current().value.items[0]?.name).toBe('적용된 이름');
    expect(fixture.problem).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        kind: 'warning',
        title: '빠른 실행을 저장할 수 없습니다.',
      }),
    );
    expect(fixture.edit).toHaveBeenCalledOnce();
  });
  it('accepts an applied addition without retrying and lets close proceed', async () => {
    const fixture = setup();
    failPersistedEdit(fixture.edit);
    const {result} = renderHook(() =>
      useQuickEditing(fixture.api, fixture.problem),
    );
    let accepted = false;
    await act(async () => {
      const adding = result.current.run({
        kind: 'add',
        item: newQuickItem({
          kind: 'macro',
          name: 'Test',
          ref: v.parse(macroIdSchema, quickId(105)),
        }),
      });
      const flushing = pendingWritesOf(fixture.api).flush();
      accepted = await adding;
      expect(await flushing).toBe(true);
    });
    expect(accepted).toBe(true);
    expect(fixture.current().value.items).toHaveLength(7);
    expect(fixture.edit).toHaveBeenCalledOnce();
    expect(fixture.problem).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        kind: 'warning',
        title: '빠른 실행을 저장할 수 없습니다.',
      }),
    );
  });
  it.each(['song', 'bible'] as const)(
    'copies the current service %s reference',
    async kind => {
      const fixture = setup();
      const bible = quickItem('bible');
      if (bible.kind !== 'bible') throw new Error('Missing Bible fixture');
      const parsed = parseServiceDocument({
        revision: 1,
        access: 'editable',
        service: {
          format: 'llservice',
          schemaVersion: 1,
          id: quickId(900),
          name: '테스트 예배',

          order: [
            kind === 'song'
              ? {
                  id: quickId(901),
                  kind: 'song',
                  name: '곡',
                  song: fixture.song.songId,
                  slides: [],
                }
              : {
                  id: quickId(901),
                  kind: 'bible',
                  name: bible.ref.ref,
                  slides: [],
                  passage: {
                    translation: bible.ref.translation,
                    ref: bible.ref.ref,
                    verseNumbers: bible.ref.verseNumbers,
                    translationName: bible.ref.translationName,
                  },
                },
          ],
        },
      });
      if (!parsed.ok || parsed.value === null) {
        throw new Error('Invalid service fixture');
      }
      vi.spyOn(fixture.api.services, 'get').mockResolvedValue(parsed.value);
      useShow.setState({
        serviceId: quickId(900),
        openItemId: quickId(901),
        rows: [{id: quickId(901), kind, title: '예배 항목'}],
      });
      fixture.mount();
      await openAddMenu();
      const current = await screen.findByRole('menuitem', {
        name: /현재 항목 추가/,
      });
      await waitFor(() =>
        expect(current.getAttribute('aria-disabled')).not.toBe('true'),
      );
      fireEvent.click(current);
      await waitFor(() =>
        expect(fixture.current().value.items.at(-1)).toMatchObject({
          kind,
          ref: kind === 'song' ? fixture.song.songId : {ref: bible.ref.ref},
        }),
      );
      expect(fixture.send).not.toHaveBeenCalled();
    },
  );
  it.each([true, false])(
    'copies and replays the open Bible preview with numbering %s',
    async verseNumbers => {
      const fixture = setup();
      openBiblePassage(panelPassage(), {verseNumbers});
      fixture.mount();
      await openAddMenu();
      const current = await screen.findByRole('menuitem', {
        name: /현재 항목 추가/,
      });
      await waitFor(() =>
        expect(current.getAttribute('aria-disabled')).not.toBe('true'),
      );
      fireEvent.click(current);
      await waitFor(() =>
        expect(fixture.current().value.items.at(-1)).toMatchObject({
          kind: 'bible',
          ref: {
            ref: panelPassage().ref,
            verseNumbers,
          },
        }),
      );
      expect(fixture.send).not.toHaveBeenCalled();
      expect(fixture.document().value.recents).toEqual([]);
      const stored = fixture.current().value.items.at(-1);
      if (!stored || !isKnownQuickItem(stored) || stored.kind !== 'bible') {
        throw new Error('Missing saved Bible item');
      }
      act(() => {
        openBiblePassage(panelPassage(), {verseNumbers: !verseNumbers});
      });
      await act(async () => {
        await quickRunner(fixture.api, fixture.problem).run(stored);
      });
      expect(
        lastLiveCommand(fixture.send.mock.calls.at(-1)?.[0]),
      ).toMatchObject({
        type: 'slide.show',
        slide: {
          position: 0,
          texts: {
            본문: `${verseNumbers ? '16 ' : ''}Invented book 43, chapter 3, verse 16`,
          },
        },
      });
      expect(fixture.problem).not.toHaveBeenCalled();
    },
  );
  it('adds the open library song and keeps its background out of the saved target', async () => {
    const fixture = setup();
    openLibrarySong(fixture.song);
    fixture.mount();
    await openAddMenu();
    const current = await screen.findByRole('menuitem', {
      name: /현재 항목 추가/,
    });
    await waitFor(() =>
      expect(current.getAttribute('aria-disabled')).not.toBe('true'),
    );
    fireEvent.click(current);
    await waitFor(() =>
      expect(fixture.current().value.items.at(-1)).toEqual({
        id: '00000000-0000-4000-8000-000000000999',
        kind: 'song',
        ref: fixture.song.songId,
        name: fixture.song.title,
      }),
    );
    expect(fixture.send).not.toHaveBeenCalled();
  });
  it('renames and deletes an unknown row without changing live output or its extra fields', async () => {
    const fixture = setup();
    fixture.mount();
    const live = useLive.getState().state;
    fireEvent.contextMenu(
      await screen.findByRole('button', {name: '새 버전 항목'}),
    );
    fireEvent.click(await screen.findByRole('menuitem', {name: '이름 바꾸기'}));
    const name = screen.getByRole('textbox', {name: '빠른 실행 이름'});
    fireEvent.change(name, {target: {value: '  '}});
    expect(name.getAttribute('aria-invalid')).toBe('true');
    fireEvent.change(name, {target: {value: '  새 이름  '}});
    fireEvent.keyDown(screen.getByRole('textbox', {name: '빠른 실행 이름'}), {
      key: 'Enter',
    });
    const row = await screen.findByRole('button', {name: '새 이름'});
    expect(fixture.current().value.items.at(-1)).toMatchObject({
      name: '새 이름',
      extension: true,
    });
    fireEvent.contextMenu(row);
    fireEvent.click(await screen.findByRole('menuitem', {name: '삭제'}));
    await waitFor(() =>
      expect(screen.queryByRole('button', {name: '새 이름'})).toBeNull(),
    );
    expect(screen.queryByRole('alertdialog')).toBeNull();
    const list = screen.getByRole('group', {name: '빠른 실행 항목'});
    fireEvent.keyDown(list, {key: 'z', code: 'KeyZ', ctrlKey: true});
    await screen.findByRole('button', {name: '새 이름'});
    expect(fixture.current().value.items.at(-1)).toMatchObject({
      name: '새 이름',
      extension: true,
    });
    fireEvent.keyDown(list, {key: 'y', code: 'KeyY', ctrlKey: true});
    await waitFor(() =>
      expect(screen.queryByRole('button', {name: '새 이름'})).toBeNull(),
    );
    expect(useLive.getState().state).toBe(live);
    expect(fixture.send).not.toHaveBeenCalled();
  });
  it('retries once on a fresh revision and preserves concurrent changes', async () => {
    const fixture = setup();
    fixture.edit.mockImplementationOnce(() => {
      const fresh = quickDocument(2);
      fixture.push({
        ...fresh,
        value: {
          ...fresh.value,
          items: [
            ...fresh.value.items,
            {
              ...quickItem('macro'),
              id: createQuickItemId(quickId(88)),
              name: '다른 변경',
            },
          ],
        },
      });
      return Promise.resolve({
        ok: false,
        error: {reason: 'stale', message: 'Invented stale edit'},
      });
    });
    await saveQuickEdit(fixture.api, {
      kind: 'rename',
      id: quickItem('song').id,
      name: '새 곡 이름',
    });
    expect(fixture.edit).toHaveBeenCalledTimes(2);
    expect(fixture.current().value.items.at(-1)?.name).toBe('다른 변경');
    expect(fixture.edit.mock.calls[1]?.[0]).toMatchObject({baseRevision: 2});
  });
  it('refuses read-only edits and additions at the list cap', async () => {
    const fixture = setup();
    fixture.get.mockResolvedValueOnce({...quickDocument(), access: 'readOnly'});
    await expect(
      saveQuickEdit(fixture.api, {kind: 'delete', id: quickItem('song').id}),
    ).rejects.toThrow();
    const full = quickDocument();
    fixture.push({
      ...full,
      value: {
        ...full.value,
        items: Array.from({length: MAX_QUICK_ITEMS}, (_, index) => ({
          ...quickItem('macro'),
          id: createQuickItemId(quickId(index + 1)),
        })),
      },
    });
    await expect(
      saveQuickEdit(fixture.api, {
        kind: 'add',
        item: newQuickItem({
          kind: 'macro',
          name: 'Test',
          ref: v.parse(macroIdSchema, quickId(105)),
        }),
      }),
    ).rejects.toThrow();
    expect(fixture.edit).not.toHaveBeenCalled();
  });
  it('locks duplicate saves and leaves a failed rename open for correction', async () => {
    const fixture = setup();
    fixture.mount();
    const result = deferred<EditResult>();
    fixture.edit.mockReturnValueOnce(result.promise);
    fireEvent.contextMenu(
      await screen.findByRole('button', {name: '저장된 곡'}),
    );
    fireEvent.click(await screen.findByRole('menuitem', {name: '이름 바꾸기'}));
    fireEvent.change(screen.getByRole('textbox', {name: '빠른 실행 이름'}), {
      target: {value: '새 이름'},
    });
    const save = screen.getByRole('textbox', {name: '빠른 실행 이름'});
    act(() => {
      fireEvent.keyDown(save, {key: 'Enter'});
      fireEvent.keyDown(save, {key: 'Enter'});
    });
    await waitFor(() => expect(fixture.edit).toHaveBeenCalledOnce());
    await act(async () =>
      result.resolve({
        ok: false,
        error: {reason: 'saves-full', message: 'Invented save refusal'},
      }),
    );
    expect(fixture.problem).toHaveBeenCalledOnce();
    expect(screen.getByRole('textbox', {name: '빠른 실행 이름'})).toBeTruthy();
  });
});
