import {useState, type ReactNode} from 'react';
import {cleanup, fireEvent, render, screen} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {themes} from '@fixtures/core/themeOutput';
import {useThemes} from '@renderer/platform/documents/themes';
import {ToolbarTabs} from '@renderer/ui/buttons/ToolbarTabs';
import {PrepPalette} from '@renderer/features/service/items/PrepPalette';
import {
  ELEMENT_DRAG_MIME,
  ownTitleKey,
} from '@renderer/features/service/items/newItems';

function Palette({library}: {readonly library: ReactNode}) {
  const [tab, setTab] = useState<'elements' | 'songs'>('elements');
  return (
    <PrepPalette
      library={library}
      tab={tab}
      onTabChange={setTab}
      report={() => undefined}
    />
  );
}

const insert = vi.hoisted(() => vi.fn());
vi.mock('@renderer/features/service/items/usePaletteInsert', () => ({
  usePaletteInsert: () => ({insert, disabled: false, dialog: null}),
}));
beforeEach(() => useThemes.setState({themes: themes()}));
afterEach(() => {
  cleanup();
  useThemes.setState({themes: null});
  insert.mockReset();
});
describe('preparation palette', () => {
  it('shows the cleaned groups and retains the song library tab', () => {
    render(<Palette library={<div>song library content</div>} />);
    expect(screen.getAllByRole('tab')[0]?.getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(screen.getByText('순서')).toBeTruthy();
    expect(screen.getAllByText('타이틀')).toHaveLength(1);
    expect(screen.getAllByRole('button', {name: '사도신경'})).toHaveLength(1);
    expect(screen.getAllByRole('button', {name: '광고'})).toHaveLength(1);
    expect(
      screen
        .getByRole('button', {name: '타이틀…'})
        .hasAttribute('aria-disabled'),
    ).toBe(false);
    expect(screen.queryByRole('button', {name: '묵상기도'})).toBeNull();
    expect(screen.queryByRole('tab', {name: '미디어'})).not.toBeTruthy();
    // NOTE(0913vision): The songs tab is 라이브러리, as the toolbar tab of the
    // same songs.
    fireEvent.click(screen.getByRole('tab', {name: '준비 라이브러리'}));
    expect(screen.getByText('song library content')).toBeTruthy();
  });
  it('distinguishes the workspace tab from the preparation palette tab', () => {
    const onChange = vi.fn();
    render(
      <>
        <ToolbarTabs
          label="Workspace"
          tabs={[
            {value: 'prep', icon: 'edit', label: '준비'},
            {value: 'library', icon: 'song', label: '라이브러리'},
          ]}
          value="prep"
          onChange={onChange}
        />
        <Palette library={null} />
      </>,
    );
    const workspace = screen.getByRole('tab', {name: /^라이브러리$/});
    fireEvent.click(workspace);
    expect(onChange).toHaveBeenCalledExactlyOnceWith('library');
    expect(screen.getByRole('tab', {name: '준비 라이브러리'}).textContent).toBe(
      '라이브러리',
    );
  });
  it('keeps one Tab stop per group and moves focus without inserting', () => {
    useThemes.setState({
      themes: {
        ...themes(),
        titles: [
          {id: 'one', name: 'First title', english: ''},
          {id: 'two', name: 'Second title', english: ''},
        ],
      },
    });
    render(<Palette library={null} />);
    const buttons = screen.getAllByRole('button');
    const first = screen.getByRole('button', {name: 'First title'});
    const second = screen.getByRole('button', {name: 'Second title'});
    const elements = buttons.slice(0, buttons.indexOf(first));
    const stops = () => elements.filter(button => button.tabIndex === 0);
    expect(stops()).toEqual([elements[0]]);
    expect([first.tabIndex, second.tabIndex]).toEqual([0, -1]);
    const start = screen.getByRole('button', {name: '예배 준비'});
    fireEvent.keyDown(start, {key: 'ArrowDown'});
    expect(document.activeElement).toBe(elements[1]);
    expect(stops()).toEqual([elements[1]]);
    fireEvent.keyDown(first, {key: 'ArrowRight'});
    expect(document.activeElement).toBe(second);
    expect([first.tabIndex, second.tabIndex]).toEqual([-1, 0]);
    fireEvent.keyDown(second, {key: 'ArrowLeft', ctrlKey: true});
    expect(document.activeElement).toBe(second);
    expect(insert).not.toHaveBeenCalled();
  });
  it('offers new and old translations and adds with Enter', () => {
    render(<Palette library={null} />);
    const creed = screen.getByRole('button', {name: '사도신경'});
    fireEvent.keyDown(creed, {key: 'Enter'});
    expect(insert).toHaveBeenCalledWith('creed');
    fireEvent.contextMenu(creed);
    fireEvent.click(screen.getByRole('menuitem', {name: '옛 번역'}));
    expect(insert).toHaveBeenCalledWith('creed', {translation: 'old'});
  });
  it('offers saved title cards in order, including names shared by order elements', () => {
    const custom = {
      id: '00000000-0000-4000-8000-000000000701',
      name: '타이틀 예시',
      english: '',
    };
    useThemes.setState({
      themes: {
        ...themes(),
        titles: [
          custom,
          {...custom, id: '00000000-0000-4000-8000-000000000702', name: '광고'},
        ],
      },
    });
    render(<Palette library={null} />);
    const card = screen.getByRole('button', {name: custom.name});
    expect(card.parentElement?.textContent).toBe('타이틀 예시광고타이틀…');
    expect(screen.queryByRole('button', {name: '묵상기도'})).toBeNull();
    fireEvent.doubleClick(card);
    expect(insert).toHaveBeenCalledWith(ownTitleKey(custom.id));
  });
  it('starts a native element drag', () => {
    render(<Palette library={null} />);
    const setData = vi.fn();
    const dataTransfer = {setData, effectAllowed: ''};
    fireEvent.dragStart(screen.getByRole('button', {name: '성경 구절…'}), {
      dataTransfer,
    });
    expect(setData).toHaveBeenCalledWith(ELEMENT_DRAG_MIME, 'bible');
    expect(dataTransfer.effectAllowed).toBe('copy');
  });
  it('offers the standby screen as the last order element for keyboard, double click and drag', () => {
    render(<Palette library={null} />);
    const standby = screen.getByRole('button', {name: '대기 화면'});
    fireEvent.keyDown(standby, {key: 'Enter'});
    fireEvent.doubleClick(standby);
    expect(insert).toHaveBeenCalledTimes(2);
    expect(insert).toHaveBeenCalledWith('waiting-screen');
    const setData = vi.fn();
    fireEvent.dragStart(standby, {dataTransfer: {setData, effectAllowed: ''}});
    expect(setData).toHaveBeenCalledWith(ELEMENT_DRAG_MIME, 'waiting-screen');
  });
});
