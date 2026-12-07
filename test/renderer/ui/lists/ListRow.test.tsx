import {cleanup, fireEvent, render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, describe, expect, it, onTestFinished, vi} from 'vitest';
import {CLICK_FOCUS_SELECTOR} from '@renderer/ui/lists/selection/clickFocus';
import {
  ListActionRow,
  ListDragGhost,
  ListGroup,
  ListRow,
} from '@renderer/ui/lists/ListRow';
import {
  pointAway,
  hoverForTooltip,
  resetTooltips,
} from '@fixtures/renderer/ui/tooltipTesting';
import {
  passedKeys,
  recordWindowKeys,
} from '@fixtures/renderer/ui/windowKeysTesting';
import {ServiceOrder, selectedTitle} from '@fixtures/renderer/ui/listTesting';
import {ListBox} from '@renderer/ui/lists/ListBox';

afterEach(resetTooltips);

describe('ListRow', () => {
  it('places a hymn number before or after a title without changing other rows', () => {
    render(
      <ListBox label="Songs" selected={undefined} onSelect={vi.fn()}>
        <ListRow
          value="before"
          title="Hymn"
          icon="song"
          titleAffix={{text: '91장', position: 'before'}}
        />
        <ListRow
          value="after"
          title="Other"
          icon="song"
          titleAffix={{text: '91장', position: 'after'}}
        />
        <ListRow value="plain" title="Song" icon="song" />
      </ListBox>,
    );
    expect(screen.getByRole('option', {name: '91장 Hymn'})).toBeDefined();
    expect(screen.getByRole('option', {name: 'Other 91장'})).toBeDefined();
    expect(screen.getByRole('option', {name: 'Song'})).toBeDefined();
  });
  it('names a hymn marker and keeps ordinary song names', async () => {
    render(
      <ListBox label="Songs" selected={undefined} onSelect={vi.fn()}>
        <ListRow
          value="hymn"
          title="Hymn"
          wideIcon
          iconMarker={{text: '91', label: '새찬송가 91장'}}
        />
        <ListRow value="song" title="Song" wideIcon icon="song" />
      </ListBox>,
    );
    expect(
      screen.getByRole('option', {name: '새찬송가 91장 Hymn'}),
    ).toBeDefined();
    expect(screen.getByRole('img', {name: '새찬송가 91장'}).textContent).toBe(
      '91',
    );
    expect(screen.getByRole('option', {name: 'Song'})).toBeDefined();
    const marker = screen.getByRole('img', {name: '새찬송가 91장'});
    expect((await hoverForTooltip(marker))?.textContent).toBe('새찬송가 91장');
    pointAway(marker);
  });
  it('marks a row with unsaved edits by a dot after its name', () => {
    render(
      <ListBox label="Themes" selected="a" onSelect={vi.fn()}>
        <ListRow value="a" title="Edited" modified />
        <ListRow value="b" title="Clean" />
      </ListBox>,
    );
    const marks = screen.getAllByRole('img', {name: '저장하지 않은 변경'});
    expect(marks).toHaveLength(1);
    expect(marks[0]?.closest('[role="option"]')?.textContent).toContain(
      'Edited',
    );
  });

  it('keeps group actions outside the accessible group name', async () => {
    const action = vi.fn();
    render(
      <ListBox label="Screens" selected="main" onSelect={vi.fn()}>
        <ListGroup
          label="Audience"
          actions={<button onClick={action}>Add screen</button>}
        >
          <ListRow value="main" title="Main" />
        </ListGroup>
      </ListBox>,
    );
    expect(screen.getByRole('group', {name: 'Audience'})).toBeDefined();
    await userEvent.click(screen.getByRole('button', {name: 'Add screen'}));
    expect(action).toHaveBeenCalledOnce();
  });

  it('preserves selectable group headers when actions are present', async () => {
    const select = vi.fn();
    const action = vi.fn();
    render(
      <ListBox label="Groups" selected={undefined} onSelect={select}>
        <ListGroup
          label="Audience"
          value="audience"
          actions={<button onClick={action}>Add screen</button>}
        >
          <ListRow value="main" title="Main" />
        </ListGroup>
      </ListBox>,
    );
    expect(screen.getByRole('group', {name: 'Audience'})).toBeDefined();
    await userEvent.click(screen.getByRole('option', {name: 'Audience'}));
    expect(select).toHaveBeenLastCalledWith('audience');
    await userEvent.click(screen.getByRole('button', {name: 'Add screen'}));
    expect(action).toHaveBeenCalledOnce();
    expect(select).toHaveBeenCalledOnce();
  });

  it('selects a row on click', async () => {
    const onSelect = vi.fn();
    render(<ServiceOrder onSelect={onSelect} />);
    await userEvent.click(
      screen.getByRole('option', {name: '만복의 근원 하나님'}),
    );
    expect(onSelect).toHaveBeenCalledWith('hymn1');
    expect(selectedTitle()).toBe('hymn1');
  });

  it('keeps focus on a click in 진행', () => {
    render(<ServiceOrder />);
    const row = screen.getByRole('option', {name: '만복의 근원 하나님'});
    expect(row.closest(CLICK_FOCUS_SELECTOR)).toBe(
      screen.getByRole('listbox', {name: '예배 순서'}),
    );
  });

  it('does not select a disabled row and gives the reason as a tooltip', async () => {
    const onSelect = vi.fn();
    render(<ServiceOrder onSelect={onSelect} />);
    const disabled = screen.getByRole('option', {
      name: '내 주를 가까이 하게 함은',
    });
    expect(disabled.getAttribute('aria-disabled')).toBe('true');
    await userEvent.click(disabled);
    expect(onSelect).not.toHaveBeenCalled();
    pointAway(disabled);
    expect((await hoverForTooltip(disabled))?.textContent).toBe(
      '라이브러리에 없는 곡입니다',
    );
  });

  it('shows LIVE instead of the extra information on a live row', () => {
    render(<ServiceOrder />);
    const live = screen.getByRole('option', {name: '만복의 근원 하나님'});
    expect(live.getAttribute('data-state')).toBe('live');
    expect(live.textContent).toBe('만복의 근원 하나님LIVE');
  });

  it('marks a past item and a problem with its reason', () => {
    render(<ServiceOrder />);
    expect(
      screen
        .getByRole('option', {name: '예배 전 카운트다운'})
        .getAttribute('data-state'),
    ).toBe('done');
    expect(screen.getByRole('img', {name: '미디어 파일 없음'})).toBeDefined();
  });

  it('keeps a click on an end control from selecting the row', async () => {
    const onSelect = vi.fn();
    const onDismiss = vi.fn();
    render(<ServiceOrder onSelect={onSelect} onDismiss={onDismiss} />);
    await userEvent.click(screen.getByRole('button', {name: '지우기'}));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('keeps row keys on an end control from moving or selecting the row', async () => {
    const onSelect = vi.fn();
    render(<ServiceOrder onSelect={onSelect} />);
    screen.getByRole('button', {name: '지우기'}).focus();
    await userEvent.keyboard('{ArrowUp}{Home}{End}');
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('passes keys with a modifier on from an end control', async () => {
    const onSelect = vi.fn();
    render(<ServiceOrder initial="hymn1" onSelect={onSelect} />);
    screen.getByRole('button', {name: '지우기'}).focus();
    const keys = recordWindowKeys();
    await userEvent.keyboard('{Control>}{ArrowDown}{ArrowUp}{Home}{/Control}');
    expect(onSelect).not.toHaveBeenCalled();
    expect(passedKeys(keys)).toEqual([
      'Control',
      'ArrowDown',
      'ArrowUp',
      'Home',
    ]);
  });

  it('keeps Enter and the list keys in 진행 and passes Space and ← → on', async () => {
    const seen: Array<[string, boolean]> = [];
    const listener = (event: KeyboardEvent): void => {
      seen.push([event.key, event.defaultPrevented]);
    };
    window.addEventListener('keydown', listener);
    onTestFinished(() => window.removeEventListener('keydown', listener));
    const onSelect = vi.fn();
    render(
      <ServiceOrder workspace="show" initial="count" onSelect={onSelect} />,
    );
    await userEvent.tab();
    await userEvent.keyboard('{ArrowDown}');
    expect(selectedTitle()).toBe('hymn1');
    await userEvent.keyboard('{End}{Home}');
    expect(selectedTitle()).toBe('count');
    onSelect.mockClear();
    await userEvent.keyboard(' {ArrowRight}{ArrowLeft}{PageDown}');
    expect(onSelect).not.toHaveBeenCalled();
    expect(seen.slice(-4)).toEqual([
      [' ', false],
      ['ArrowRight', false],
      ['ArrowLeft', false],
      ['PageDown', false],
    ]);
    await userEvent.keyboard('{Enter}');
    expect(onSelect).toHaveBeenCalledWith('count');
  });

  it('lets Esc and the clear keys pass from an end control', async () => {
    const seen: string[] = [];
    const listener = (event: KeyboardEvent): void => {
      seen.push(event.key);
    };
    window.addEventListener('keydown', listener);
    onTestFinished(() => window.removeEventListener('keydown', listener));
    render(<ServiceOrder />);
    screen.getByRole('button', {name: '지우기'}).focus();
    await userEvent.keyboard('{Escape}{F1}{F7}');
    expect(seen).toEqual(['Escape', 'F1', 'F7']);
  });

  it('draws a two-line item with its second line', () => {
    render(
      <ListBox label="지난 예배" selected={undefined} onSelect={() => {}} inset>
        <ListRow
          value="last"
          icon="cal"
          title="주일 예배"
          sub={['항목 12개']}
        />
      </ListBox>,
    );
    expect(screen.getByRole('option', {name: '주일 예배'}).textContent).toBe(
      '주일 예배항목 12개',
    );
  });
});

describe('ListActionRow', () => {
  it('runs on click and reports an on item with aria-pressed', async () => {
    const onPress = vi.fn();
    render(
      <ListActionRow icon="prop" title="로고 화면" pressed onPress={onPress} />,
    );
    const row = screen.getByRole('button', {name: '로고 화면'});
    expect(row.getAttribute('aria-pressed')).toBe('true');
    await userEvent.click(row);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('ignores presses while disabled', async () => {
    const onPress = vi.fn();
    render(<ListActionRow title="요 3:16" disabled onPress={onPress} />);
    await userEvent.click(screen.getByRole('button', {name: '요 3:16'}));
    expect(onPress).not.toHaveBeenCalled();
  });
});

describe('ListDragGhost', () => {
  it('hides the drag ghost from assistive technology', () => {
    const {container} = render(
      <ListDragGhost icon="song" title="주 하나님 지으신 모든 세계" adding />,
    );
    expect(container.firstElementChild?.getAttribute('aria-hidden')).toBe(
      'true',
    );
  });
});

describe('ListGroup rename', () => {
  it('turns the name into a field that saves on Enter and leaving, and cancels on Esc', async () => {
    const onCommit = vi.fn().mockReturnValue(true);
    const onCancel = vi.fn();
    render(
      <ListGroup
        label="찬양"
        rename={{maxLength: 256, onCommit, onClose: onCancel}}
      >
        <span>rows</span>
      </ListGroup>,
    );
    const field = screen.getByRole('textbox', {name: '찬양 이름'});
    expect(document.activeElement).toBe(field);
    await userEvent.keyboard('{Control>}a{/Control}말씀{Enter}');
    expect(onCommit).toHaveBeenCalledExactlyOnceWith('말씀');
    await userEvent.tab();
    expect(onCommit).toHaveBeenCalledOnce();
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('selects the whole name when the field opens', () => {
    render(
      <ListGroup
        label="새 구역"
        rename={{
          maxLength: 256,
          onCommit: vi.fn().mockReturnValue(true),
          onClose: vi.fn(),
        }}
      >
        <span>rows</span>
      </ListGroup>,
    );
    const field = screen.getByRole('textbox', {name: '새 구역 이름'});

    expect(field).toHaveProperty('value', '새 구역');
    expect(field).toHaveProperty('selectionStart', 0);
    expect(field).toHaveProperty('selectionEnd', '새 구역'.length);
  });

  it('cancels on Esc without saving when the field loses focus afterwards', async () => {
    const onCommit = vi.fn().mockReturnValue(true);
    const onCancel = vi.fn();
    render(
      <ListGroup
        label="찬양"
        rename={{maxLength: 256, onCommit, onClose: onCancel}}
      >
        <span>rows</span>
      </ListGroup>,
    );
    await userEvent.keyboard('{Escape}');
    await userEvent.tab();
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onCommit).not.toHaveBeenCalled();
  });
});

describe('ListRow rename', () => {
  function renameRow(
    onCommit = vi.fn().mockReturnValue(true),
    onCancel = vi.fn(),
  ) {
    render(
      <ListBox label="Playlists" selected={undefined} onSelect={vi.fn()}>
        <ListRow
          value="a"
          title="Old name"
          rename={{maxLength: 256, onCommit, onClose: onCancel}}
        />
      </ListBox>,
    );
    return {
      onCommit,
      onCancel,
      field: screen.getByRole('textbox', {name: 'Old name 이름'}),
    };
  }

  it('passes modified Enter and Escape without finishing the rename', () => {
    const {onCommit, onCancel, field} = renameRow();
    const keys = vi.fn();
    window.addEventListener('keydown', keys);
    for (const modifier of ['ctrlKey', 'altKey', 'metaKey', 'shiftKey']) {
      for (const key of ['Enter', 'Escape']) {
        expect(fireEvent.keyDown(field, {key, [modifier]: true})).toBe(true);
      }
    }
    window.removeEventListener('keydown', keys);
    expect(keys).toHaveBeenCalledTimes(8);
    expect(onCommit).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
    fireEvent.keyDown(field, {key: 'Enter'});
    expect(onCommit).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('keeps the old name on Esc and saves when the field is left', () => {
    const {onCommit, onCancel, field} = renameRow();
    fireEvent.keyDown(field, {key: 'Escape'});
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onCommit).not.toHaveBeenCalled();
    cleanup();
    const left = renameRow();
    fireEvent.change(left.field, {target: {value: 'Left'}});
    fireEvent.blur(left.field);
    expect(left.onCommit).toHaveBeenCalledExactlyOnceWith('Left');
  });
});
