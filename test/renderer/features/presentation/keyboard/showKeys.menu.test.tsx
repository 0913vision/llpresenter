import {fireEvent, render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {useState, type JSX} from 'react';
import {describe, expect, it, vi} from 'vitest';
import {useShowKeys} from '@renderer/features/presentation/keyboard/showKeys';
import {Menu} from '@renderer/ui/menus/Menu';
import {PopoverFocus} from '@renderer/ui/popups/Popover';
import {restoreShowFocus} from '@renderer/platform/restoreWorkspaceFocus';
import {
  openMenuFromKey,
  pointerMenuAnchor,
} from '@renderer/ui/menus/contextMenu';
import type {MenuAnchor} from '@renderer/ui/menus/menuModel';
import {installMenuTestHooks} from '@fixtures/renderer/ui/menuTesting';

installMenuTestHooks();

function Tools({select}: {readonly select: () => void}): JSX.Element {
  useShowKeys();
  const [anchor, setAnchor] = useState<MenuAnchor>();
  return (
    <main data-workspace-layout="show">
      <div data-show-slide-grid>
        <div role="listbox" aria-label="슬라이드" tabIndex={0} />
      </div>
      <section aria-label="진행 도구" data-resize-panel="show.tools">
        <PopoverFocus value={restoreShowFocus}>
          <button
            role="option"
            onContextMenu={event => {
              event.preventDefault();
              setAnchor(pointerMenuAnchor(event));
            }}
            onKeyDown={event => openMenuFromKey(event, setAnchor)}
          >
            Macro
          </button>
          {anchor && (
            <Menu
              label="Tools"
              anchor={anchor}
              entries={[
                {kind: 'item', id: 'copy', label: 'Copy', onSelect: select},
              ]}
              onClose={() => setAnchor(undefined)}
            />
          )}
        </PopoverFocus>
      </section>
    </main>
  );
}

describe('Show tool menu focus', () => {
  it.each(['Escape', 'outside', 'item'])(
    'restores the slides after a pointer menu closes by %s',
    async reason => {
      const select = vi.fn();
      render(<Tools select={select} />);
      const grid = screen.getByRole('listbox');
      const tile = screen.getByRole('option');
      grid.focus();
      fireEvent.mouseDown(tile, {button: 2});
      tile.focus();
      expect(document.activeElement).toBe(grid);
      fireEvent.contextMenu(tile, {button: 2});
      expect(document.activeElement).toBe(screen.getByRole('menu'));
      if (reason === 'Escape') await userEvent.keyboard('{Escape}');
      if (reason === 'outside') {
        const catcher = screen.getByRole('menu').previousElementSibling;
        if (!catcher) throw new Error('Missing menu catcher');
        await userEvent.click(catcher);
      }
      if (reason === 'item') {
        await userEvent.click(screen.getByRole('menuitem', {name: 'Copy'}));
        expect(select).toHaveBeenCalledOnce();
      }
      expect(screen.queryByRole('menu')).toBeNull();
      expect(document.activeElement).toBe(grid);
    },
  );

  it.each(['ContextMenu', 'F10'])(
    'returns to the tab stop after opening with %s',
    async key => {
      render(<Tools select={vi.fn()} />);
      const tile = screen.getByRole('option');
      screen.getByRole('listbox').focus();
      await userEvent.tab();
      expect(document.activeElement).toBe(tile);
      fireEvent.keyDown(tile, {key, shiftKey: key === 'F10'});
      expect(document.activeElement).toBe(screen.getByRole('menu'));
      await userEvent.keyboard('{Escape}');
      expect(document.activeElement).toBe(tile);
    },
  );

  it('uses the workspace fallback when the previous slide disappears', async () => {
    render(<Tools select={vi.fn()} />);
    const grid = screen.getByRole('listbox');
    const slide = grid.appendChild(document.createElement('button'));
    slide.focus();
    fireEvent.contextMenu(screen.getByRole('option'), {button: 2});
    slide.remove();
    await userEvent.keyboard('{Escape}');
    expect(document.activeElement).toBe(grid);
  });
});
