import {usePaletteFocus} from './usePaletteFocus';
import {useState, type ReactNode} from 'react';
import type {Report} from '@renderer/session/service/serviceEdit';
import {
  Panel,
  PanelHeader,
  PanelTabs,
  PanelBody,
} from '@renderer/ui/panels/Panel';
import {Icon} from '@renderer/ui/Icon';
import {Menu} from '@renderer/ui/menus/Menu';
import {
  contextMenuAnchor,
  openMenuFromKey,
} from '@renderer/ui/menus/contextMenu';
import {
  ELEMENT_DRAG_MIME,
  PREP_PALETTE_LABEL,
  ORDER_ELEMENTS,
} from './newItems';
import {usePaletteInsert} from './usePaletteInsert';
import {
  PanelActionScope,
  PanelActionTarget,
} from '@renderer/ui/panels/PanelActionSlot';
import {OwnTitles} from './OwnTitles';
import {classNames} from '@renderer/ui/classNames';
import {ROW_POINTER_CLASS} from '@renderer/ui/lists/rowPointer';
import rows from '@renderer/ui/lists/PaletteRows.module.css';
import styles from './PrepPalette.module.css';
import {type MenuAnchor} from '@renderer/ui/menus/menuModel';

/**
 * The palette of 예배 요소 and, in the other tab, the song `library`, from which
 * items are put into the order.
 */
export function PrepPalette({
  library,
  tab,
  onTabChange,
  navigating = false,
  report,
}: {
  readonly report: Report;
  readonly library: ReactNode;
  readonly tab: 'elements' | 'songs';
  readonly onTabChange: (tab: 'elements' | 'songs') => void;
  readonly navigating?: boolean;
}) {
  const [menu, setMenu] = useState<{id: string; anchor: MenuAnchor} | null>(
    null,
  );
  const palette = usePaletteInsert(report);
  const focus = usePaletteFocus(ORDER_ELEMENTS);
  const [actions, setActions] = useState<HTMLElement | null>(null);
  const button = (
    {id, label, icon}: (typeof ORDER_ELEMENTS)[number],
    index: number,
  ) => (
    <button
      type="button"
      key={id}
      {...focus(index)}
      className={classNames(rows.row, ROW_POINTER_CLASS)}
      title={label}
      disabled={palette.disabled}
      draggable={!palette.disabled}
      onDragStart={event => {
        event.dataTransfer.setData(ELEMENT_DRAG_MIME, id);
        event.dataTransfer.effectAllowed = 'copy';
      }}
      onDoubleClick={() => palette.insert(id)}
      onContextMenu={event => {
        if (id !== 'creed' && id !== 'prayer') return;
        event.preventDefault();
        setMenu({id, anchor: contextMenuAnchor(event)});
      }}
      onKeyDown={event => {
        focus(index).onKeyDown(event);
        if (
          (id === 'creed' || id === 'prayer') &&
          openMenuFromKey(event, anchor => setMenu({id, anchor}))
        ) {
          return;
        }
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          palette.insert(id);
        }
      }}
    >
      <Icon name={icon} size={16} />
      <span>{label}</span>
    </button>
  );
  return (
    <Panel
      label={PREP_PALETTE_LABEL}
      dataPanel="prep-palette"
      className={styles.panel}
    >
      {!navigating ? (
        <PanelHeader>
          <PanelTabs
            tabs={[
              {value: 'elements', label: '예배 요소'},
              {
                value: 'songs',
                label: '라이브러리',
                accessibleName: '준비 라이브러리',
              },
            ]}
            value={tab}
            onChange={onTabChange}
          />
          {tab === 'songs' ? <PanelActionTarget onPlace={setActions} /> : null}
        </PanelHeader>
      ) : null}
      {!navigating && tab === 'elements' ? (
        <PanelBody tab="elements" variant="flush" className={styles.body}>
          <div className={rows.group}>순서</div>
          {ORDER_ELEMENTS.map(button)}
          <div className={rows.group}>타이틀</div>
          <div className={styles.chips}>
            <OwnTitles disabled={palette.disabled} insert={palette.insert} />
          </div>
        </PanelBody>
      ) : null}
      <div
        className={styles.libraryHost}
        hidden={!navigating && tab !== 'songs'}
      >
        <PanelBody
          tab={navigating ? undefined : 'songs'}
          variant="fixed"
          className={styles.library}
        >
          <PanelActionScope place={actions}>{library}</PanelActionScope>
        </PanelBody>
      </div>
      {menu ? (
        <Menu
          context
          label="번역 선택"
          anchor={menu.anchor}
          onClose={() => setMenu(null)}
          entries={['새 번역', '옛 번역'].map((label, index) => ({
            kind: 'item',
            id: `translation:${index}`,
            label,
            onSelect: () => {
              palette.insert(menu.id, {
                translation: index === 0 ? 'new' : 'old',
              });
              setMenu(null);
            },
          }))}
        />
      ) : null}
      {palette.dialog}
    </Panel>
  );
}
