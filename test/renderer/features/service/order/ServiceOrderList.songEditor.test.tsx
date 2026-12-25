import {usePrepTarget} from '@renderer/session/prepTarget';
import {expectSuccess} from '@fixtures/core/schema/testHelpers';
import {parseServiceDocument} from '@core/schema/services/contentDocuments';
import {cleanup, fireEvent, render, screen} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {ShowService} from '@core/schema/services/showService';
import {mockLlpApi} from '@fixtures/contracts/ipc/mockLlpApi';
import {applyService} from '@renderer/session/show/show';
import {ServiceOrderList} from '@renderer/features/service/order/ServiceOrderList';
import {useShow} from '@renderer/session/show/showStore';

const SERVICE_ID = '30000000-0000-4000-8000-000000000001';
const SONG_ITEM = '40000000-0000-4000-8000-000000000001';
const MEDIA_ITEM = '40000000-0000-4000-8000-000000000002';

const service: ShowService = {
  revision: 1,
  id: SERVICE_ID,
  name: '주일 예배',
  readOnly: false,
  rows: [
    {kind: 'song', id: SONG_ITEM, title: '새벽을 여는 노래'},
    {kind: 'media', id: MEDIA_ITEM, title: '배경 영상'},
  ],
  tiles: {},
};

const openSongEditor = vi.hoisted(() => vi.fn());
vi.mock('@renderer/features/songs/editor/songEditorRequests', () => ({
  requestSongEditor: openSongEditor,
}));

beforeEach(() => {
  openSongEditor.mockReset();
  openSongEditor.mockResolvedValue({ok: true, value: undefined});
  window.llp = mockLlpApi({
    services: {
      get: async () =>
        expectSuccess(
          parseServiceDocument({
            access: 'editable',
            revision: 1,
            service: {
              format: 'llservice',
              schemaVersion: 1,
              id: SERVICE_ID,
              name: 'Invented',

              order: [
                {
                  id: SONG_ITEM,
                  kind: 'song',
                  name: '곡',
                  song: '50000000-0000-4000-8000-000000000001',
                  slides: [],
                },
              ],
            },
          }),
        ),
    },
  });
  applyService(null);
  applyService(service);
  useShow.setState({openItemId: null});
});

afterEach(() => {
  cleanup();
  delete window.llp;
});

describe('ServiceOrderList 곡 편집 entry points', () => {
  it('does not open it for other rows, other keys, or 진행', () => {
    const {rerender} = render(<ServiceOrderList workspace="prep" />);
    fireEvent.doubleClick(screen.getByRole('option', {name: /배경 영상/}));
    fireEvent.keyDown(screen.getByRole('option', {name: /새벽을/}), {
      key: 'Enter',
      ctrlKey: true,
    });
    rerender(<ServiceOrderList workspace="show" />);
    fireEvent.doubleClick(screen.getByRole('option', {name: /새벽을/}));

    expect(openSongEditor).not.toHaveBeenCalled();
  });
});

it('opens a song item only on Ctrl Enter or double click in preparation', () => {
  const {rerender} = render(<ServiceOrderList workspace="prep" />);
  const row = screen.getByRole('option', {name: /새벽을/});
  const request = usePrepTarget.getState().request;
  fireEvent.keyDown(row, {key: 'Enter'});
  expect(usePrepTarget.getState().request).toBe(request);
  expect(screen.queryByRole('textbox')).toBeNull();
  fireEvent.keyDown(row, {key: 'Enter', ctrlKey: true});
  expect(usePrepTarget.getState().request).toBe(request + 1);
  fireEvent.doubleClick(row);
  expect(usePrepTarget.getState().request).toBe(request + 2);
  rerender(<ServiceOrderList workspace="show" />);
  const live = screen.getByRole('option', {name: /새벽을/});
  fireEvent.keyDown(live, {key: 'Enter'});
  expect(live.getAttribute('aria-selected')).toBe('true');
  expect(usePrepTarget.getState().request).toBe(request + 2);
});

it('starts renaming a named item in preparation and ignores it in a read-only service', () => {
  const {rerender} = render(<ServiceOrderList workspace="prep" />);
  const row = screen.getByRole('option', {name: /배경 영상/});
  fireEvent.keyDown(row, {key: 'Enter'});
  const field = screen.getByRole('textbox', {name: '배경 영상 이름'});
  fireEvent.keyDown(field, {key: 'Escape'});
  expect(document.activeElement).toBe(row);
  applyService({...service, readOnly: true});
  rerender(<ServiceOrderList workspace="prep" />);
  fireEvent.keyDown(screen.getByRole('option', {name: /배경 영상/}), {
    key: 'Enter',
  });
  expect(screen.queryByRole('textbox')).toBeNull();
});

it('uses the same row layout in show and in the preparation navigator', () => {
  const {rerender} = render(<ServiceOrderList workspace="show" />);
  const row = () => screen.getByRole('option', {name: /새벽을/});
  const showClasses = row().className;
  rerender(<ServiceOrderList workspace="prep" navigator />);
  expect(row().className).toBe(showClasses);
});
