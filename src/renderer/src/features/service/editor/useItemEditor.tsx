import type {SongId} from '@core/schema/common/ids';
import type {JSX, ReactNode} from 'react';
import type {UiApi} from '@contracts/ipc/ui';
import type {SlidesItem} from '@core/schema/services/service';
import {useLabelColors} from '@renderer/features/labels/labels';
import {BackgroundDrop} from '@renderer/features/slides/BackgroundDrop';
import {SlideEditor} from '@renderer/features/slides/SlideEditor';
import styles from '@renderer/features/slides/SlideEditorHeader.module.css';
import {viewModeLabel} from '@renderer/ui/choices/ViewModeSwitch';
import type {SlideSurfaceMode} from '@renderer/features/slides/rows/useSlideRowWindow';
import {singleLineName} from '@core/common/singleLineName';
import {SelectedSlideNotes} from '@renderer/features/slides/notes/SlideNotesField';
import {SlideInspector} from '@renderer/features/slides/inspector/SlideInspector';
import {
  useDeckTiles,
  useItemDeck,
  type SlideDeck,
} from '@renderer/features/slides/slideDeck';
import {runEdit, type Report} from '@renderer/session/service/serviceEdit';
import {renameItem} from '@renderer/session/service/serviceOrderEdits';
import {Button} from '@renderer/ui/buttons/Button';
import {isComposing} from '@renderer/ui/fields/ime';
import {RenameText} from '@renderer/ui/fields/RenameText';
import {OverlayClips} from '../overlays/OverlayClip';
import {useItemOverlays} from '../overlays/useItemOverlays';
import {useOverlayControl} from '../overlays/useOverlayControl';
import {ItemAdders} from './ItemAdders';
import {ItemTools} from './ItemTools';
import {useShow} from '@renderer/session/show/showStore';

const EMPTY = {slides: [], source: {kind: 'blank', title: ''}} as const;

/** Kinds whose name is the operator's own; others have one from their slides. */
const NAMED: ReadonlySet<SlidesItem['kind']> = new Set([
  'blank',
  'notice',
  'media',
]);

function ItemHeader({
  paging,
  deck,
  report,
  onBack,
  onShowInLibrary,
  returnTo,
}: {
  readonly deck: SlideDeck;
  readonly report: Report;
  readonly onBack: () => void;
  readonly paging: ReactNode;
  readonly returnTo: SlideSurfaceMode | undefined;
  readonly onShowInLibrary: ((songId: SongId) => void) | undefined;
}): JSX.Element {
  const serviceName = useShow(view => view.serviceName);
  const {item} = deck;
  return (
    <header className={styles.header}>
      <Button onClick={onBack}>
        ‹{' '}
        {returnTo === undefined
          ? singleLineName(serviceName) || '예배 순서'
          : viewModeLabel(returnTo)}
      </Button>
      {paging}
      <div className={styles.title}>
        <RenameText
          key={deck.id}
          label="이름"
          value={deck.source.title}
          readOnly={
            deck.readOnly || item === undefined || !NAMED.has(item.kind)
          }
          onCommit={name => {
            if (item !== undefined) runEdit(renameItem(item.id, name), report);
          }}
          onKeyDown={event => {
            if (event.key === 'Enter' && !isComposing(event)) {
              event.currentTarget.blur();
            }
          }}
        />
      </div>
      <div className={styles.commands}>
        <ItemTools
          deck={deck}
          report={report}
          onShowInLibrary={onShowInLibrary}
        />
      </div>
    </header>
  );
}

/** The editor of an item of the open service, and the panel beside it. */
export function useItemEditor({
  itemId,
  report,
  onBack,
  onShowInLibrary,
  ui,
}: {
  readonly itemId: string | null;
  readonly report: Report;
  readonly onBack: () => void;
  /** Opens a library song in 라이브러리, for a song item's own song. */
  readonly onShowInLibrary?: ((songId: SongId) => void) | undefined;
  readonly ui?: Pick<UiApi, 'setLayout'> | undefined;
}): {
  readonly editor: ReactNode;
  readonly inspector: ReactNode;
  readonly notes: ReactNode;
} | null {
  const deck = useItemDeck(itemId, report);
  const colors = useLabelColors();
  const tiles = useDeckTiles(deck ?? EMPTY, colors);
  const overlays = useItemOverlays(deck?.item, deck?.readOnly ?? true);
  const control = useOverlayControl(overlays);
  if (deck?.item === undefined) return null;
  return {
    editor: (
      <BackgroundDrop deck={deck} report={report}>
        <SlideEditor
          deck={deck}
          tiles={tiles}
          header={(back, returnTo, {paging}) => (
            <ItemHeader
              deck={deck}
              report={report}
              onBack={back}
              paging={paging}
              returnTo={returnTo}
              onShowInLibrary={onShowInLibrary}
            />
          )}
          add={<ItemAdders deck={deck} item={deck.item} report={report} />}
          extraMenu={(index, onSlide) => control.entries(index + 1, onSlide)}
          decoration={revision => (
            <OverlayClips control={control} revision={revision} />
          )}
          onBack={onBack}
          ui={ui}
        />
        {control.dialog}
      </BackgroundDrop>
    ),
    notes: <SelectedSlideNotes deck={deck} />,
    inspector: (
      <BackgroundDrop deck={deck} report={report}>
        <SlideInspector deck={deck} tiles={tiles} />
      </BackgroundDrop>
    ),
  };
}
