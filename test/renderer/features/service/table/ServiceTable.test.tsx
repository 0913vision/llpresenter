import {render, screen, within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {createSongId} from '@core/schema/common/ids';
import type {ServiceItem} from '@core/schema/services/service';
import {DetailsPanel} from '@renderer/features/service/details/DetailsPanel';
import {ServiceTableList} from '@renderer/features/service/table/ServiceTableList';
import {useThemes} from '@renderer/platform/documents/themes';
import {lyricsSlide, slideOf} from '@fixtures/core/slides';
import {themes, themeScreens} from '@fixtures/core/themeOutput';
import {
  itemId,
  openServiceFixture,
} from '@fixtures/renderer/session/openServiceFixture';

const SONG = itemId(2);
const LIBRARY_SONG = createSongId('00000000-0000-4000-8000-000000000002');

function order(song: object = {}): readonly ServiceItem[] {
  return [
    {id: itemId(1), kind: 'header', name: '찬양'},
    {
      id: SONG,
      kind: 'song',
      song: LIBRARY_SONG,
      name: '새 노래',
      slides: [
        slideOf(1, 'songTitle', {texts: {제목: '새 노래'}}),
        lyricsSlide(2, '첫 줄'),
        lyricsSlide(3, '둘째 줄'),
      ],
      ...song,
    },
    {id: itemId(3), kind: 'blank', name: '빈 슬라이드', slides: []},
  ];
}

function setup(song: object = {}, readOnly = false) {
  const service = openServiceFixture(order(song), {readOnly});
  const report = vi.fn();
  return {
    ...service,
    report,
    showTable: () => render(<ServiceTableList onProblem={report} />),
  };
}

function row(name: RegExp) {
  return screen.getByRole('option', {name});
}

beforeEach(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  useThemes.setState({themes: themes(), screens: themeScreens});
});

describe('the table of the service', () => {
  it('hides the header when the service is empty', () => {
    openServiceFixture([]);
    render(<ServiceTableList />);
    expect(screen.queryByText('이름')).toBeNull();
  });

  it('shows the name and how many slides an item has, and nothing else', () => {
    setup().showTable();
    expect(screen.queryByText('이름')).toBeNull();
    expect(screen.queryByText('슬라이드')).toBeNull();
    const song = row(/^새 노래 슬라이드 3개$/u);
    expect(row(/^빈 슬라이드 슬라이드 0개$/u)).toBeTruthy();
    expect(within(song).getByText('슬라이드 3개')).toBeTruthy();
    expect(within(row(/^찬양$/u)).queryByText(/슬라이드/u)).toBeNull();
    expect(screen.queryByText('시작할 때')).toBeNull();
    expect(screen.queryByText('메모')).toBeNull();
  });
});

describe('the details of an item', () => {
  function showDetails(id = SONG) {
    const service = setup();
    const onOpenItem = vi.fn();
    render(
      <DetailsPanel
        target={{kind: 'item', itemId: id}}
        api={service.api}
        onOpenItem={onOpenItem}
        onOpenSong={vi.fn()}
        report={service.report}
      />,
    );
    return {...service, onOpenItem};
  }

  it('shows the source and the slides at once, with no tabs', async () => {
    showDetails();
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.queryByRole('textbox', {name: '메모'})).toBeNull();
    expect(screen.queryByText('시작할 때')).toBeNull();
    expect(await screen.findByText('원본')).toBeTruthy();
    expect(screen.getAllByRole('option').length).toBeGreaterThan(0);
  });

  it('opens the editor at a slide of its grid', async () => {
    const {onOpenItem} = showDetails();
    const [, second] = screen.getAllByRole('option');
    if (second === undefined) throw new Error('Missing slide');
    await userEvent.dblClick(second);
    expect(onOpenItem).toHaveBeenCalledWith(SONG, 1);
  });

  it('offers saving from the song source without a usage row or reload button', () => {
    showDetails();
    const details = within(screen.getByRole('region', {name: '세부정보'}));
    const source = within(details.getByRole('group', {name: '원본'}));
    expect(source.getByRole('group', {name: '곡'})).toBeTruthy();
    expect(
      source.getByRole('button', {name: '라이브러리에 저장…'}),
    ).toBeTruthy();
    expect(details.queryByText('라이브러리에 저장')).toBeNull();
    expect(details.queryByText('쓰는 곳')).toBeNull();
    expect(details.queryByText('다시 불러오기')).toBeNull();
    expect(details.queryByRole('button', {name: /다시 불러오기/u})).toBeNull();
  });

  it('counts the items of a section', () => {
    showDetails(itemId(1));
    expect(screen.getByText('구역, 항목 2개')).toBeTruthy();
  });
});
