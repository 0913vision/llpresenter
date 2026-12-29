import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import {useState, type JSX} from 'react';
import {afterEach, expect, it, vi} from 'vitest';
import {libraryFixture} from '@fixtures/renderer/features/songs/library/libraryFixture';
import {LibraryPanel} from '@renderer/features/songs/library/LibraryPanel';
import {
  PanelActionScope,
  PanelActionTarget,
} from '@renderer/ui/panels/PanelActionSlot';

afterEach(cleanup);

function Palette({
  api,
  onImportScore,
}: {
  readonly api: ReturnType<typeof libraryFixture>['api'];
  readonly onImportScore?: () => void;
}): JSX.Element {
  const [place, setPlace] = useState<HTMLElement | null>(null);
  return (
    <>
      <header aria-label="팔레트 제목 줄">
        <PanelActionTarget onPlace={setPlace} />
      </header>
      <PanelActionScope place={place}>
        <LibraryPanel
          api={api}
          embedded
          onImportScore={onImportScore}
          onOpenSong={vi.fn()}
          onProblem={vi.fn()}
        />
      </PanelActionScope>
    </>
  );
}

it('keeps the score import in the palette header when switching tabs', async () => {
  const onImportScore = vi.fn();
  render(
    <Palette api={libraryFixture([]).api} onImportScore={onImportScore} />,
  );
  const header = within(screen.getByRole('banner', {name: '팔레트 제목 줄'}));
  fireEvent.click(screen.getByRole('tab', {name: '악보'}));
  await screen.findByText('악보 없음');
  fireEvent.click(header.getByRole('button', {name: '악보 가져오기…'}));
  expect(onImportScore).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('tab', {name: '곡'}));
  expect(header.getByRole('button', {name: '추가'})).toBeTruthy();
});

it('has no 라이브러리 title row of its own inside 준비, and puts 새 곡 in the palette row', () => {
  const fixture = libraryFixture([]);
  render(<Palette api={fixture.api} />);
  expect(screen.queryByRole('tab', {name: '라이브러리'})).toBeNull();
  expect(
    within(screen.getByRole('banner', {name: '팔레트 제목 줄'})).getByRole(
      'button',
      {name: '추가'},
    ),
  ).toBeTruthy();
});
