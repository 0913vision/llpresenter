import {
  fixtureSong,
  libraryFixture,
} from '@fixtures/renderer/features/songs/library/libraryFixture';
import {fireEvent, screen, waitFor} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';
import {setup} from '@fixtures/renderer/features/songs/library/libraryPanelFixtures';

describe('library panel menu rows', () => {
  it('renames a song by the title rule of 곡 편집 and refuses a title another song has', async () => {
    const {fixture, user} = await setup();
    const edit = vi.spyOn(fixture.api.content, 'edit');
    fireEvent.contextMenu(screen.getByRole('option', {name: '찬송 10'}));
    await user.click(screen.getByRole('menuitem', {name: '이름 바꾸기'}));
    const field = await screen.findByRole('textbox', {name: '찬송 10 이름'});
    const other = fixture.list().find(song => song.title !== '찬송 10');
    if (other === undefined) throw new Error('Missing second song');
    fireEvent.change(field, {target: {value: other.title}});
    fireEvent.keyDown(field, {key: 'Enter'});
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(edit).not.toHaveBeenCalled();

    fireEvent.change(field, {target: {value: '  새 제목  '}});
    fireEvent.keyDown(field, {key: 'Enter', isComposing: true});
    expect(edit).not.toHaveBeenCalled();
    fireEvent.keyDown(field, {key: 'Enter'});
    await waitFor(() => expect(edit).toHaveBeenCalledOnce());
    const [sent] = edit.mock.calls[0] ?? [];
    if (sent?.type !== 'song.update') throw new Error('Expected a song update');
    expect(sent.song.title).toBe('새 제목');
    await waitFor(() =>
      expect(screen.queryByRole('textbox', {name: '찬송 10 이름'})).toBeNull(),
    );
    expect(fixture.list().some(song => song.title === '새 제목')).toBe(true);
    await user.keyboard('{Control>}z{/Control}');
    expect(await screen.findByRole('option', {name: '찬송 10'})).toBeTruthy();
    await user.keyboard('{Control>}y{/Control}');
    expect(await screen.findByRole('option', {name: '새 제목'})).toBeTruthy();
  });

  it('returns to the focused song on cancel and saves inline on Enter', async () => {
    const {fixture, onOpenSong} = await setup();
    const row = screen.getByRole('option', {name: '찬송 10'});
    row.focus();
    fireEvent.keyDown(row, {key: 'Enter'});
    const field = screen.getByRole('textbox', {name: '찬송 10 이름'});
    fireEvent.change(field, {target: {value: '취소'}});
    fireEvent.keyDown(field, {key: 'Escape'});
    expect(document.activeElement).toBe(row);
    fireEvent.keyDown(row, {key: 'Enter'});
    const next = screen.getByRole('textbox', {name: '찬송 10 이름'});
    fireEvent.change(next, {target: {value: '새 곡'}});
    fireEvent.keyDown(next, {key: 'Enter'});
    await screen.findByRole('option', {name: '새 곡'});
    expect(fixture.list().some(song => song.title === '새 곡')).toBe(true);
    expect(onOpenSong).not.toHaveBeenCalled();
  });

  it('leaves a read-only song closed on Enter', async () => {
    const fixture = libraryFixture([
      {...fixtureSong(1, '읽기 전용'), access: 'readOnly'},
    ]);
    const {onOpenSong} = await setup(fixture);
    const row = screen.getByRole('option', {name: '읽기 전용'});
    fireEvent.keyDown(row, {key: 'Enter'});
    expect(screen.queryByRole('textbox', {name: '읽기 전용 이름'})).toBeNull();
    expect(onOpenSong).not.toHaveBeenCalled();
  });

  it('shows the song file by id only', async () => {
    const {fixture, user} = await setup();
    const reveal = vi.spyOn(fixture.api.library, 'revealSong');
    fireEvent.contextMenu(screen.getByRole('option', {name: '찬송 10'}));
    await user.click(screen.getByRole('menuitem', {name: '파일 위치 열기'}));
    const song = fixture.list().find(value => value.title === '찬송 10');
    expect(reveal).toHaveBeenCalledExactlyOnceWith(song?.id);
  });
});
