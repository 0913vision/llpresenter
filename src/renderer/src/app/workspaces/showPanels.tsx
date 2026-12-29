import {useState, type ReactNode} from 'react';
import {useShownItemId} from '@renderer/session/show/shownItem';
import type {SongId} from '@core/schema/common/ids';
import {BiblePanel} from '@renderer/features/presentation/BiblePanel';
import {SearchResultsPanel} from '@renderer/app/shell/toolbar/SearchResultsPanel';
import {
  useShownSearch,
  type ShownSearch,
} from '@renderer/app/shell/toolbar/searchResults';
import {ClearRow} from '@renderer/features/presentation/ClearRow';
import {PreviewPanel} from '@renderer/features/presentation/preview/PreviewPanel';
import {
  SlidePanelBody,
  SlidePanelMeta,
  SlidePanelFooter,
} from '@renderer/features/presentation/grid/SlidePanel';
import {
  useShowCommandHandlers,
  useShowKeys,
} from '@renderer/features/presentation/keyboard/showKeys';
import {useLibrarySongSync} from '@renderer/features/presentation/useLibrarySongSync';
import {useVerseSplit} from '@renderer/features/bible/split/useVerseSplit';
import {useItemDeck} from '@renderer/features/slides/slideDeck';
import {QuickPanel} from '@renderer/features/quick/QuickPanel';
import {ShowToolsPanel} from '@renderer/features/tools/ShowToolsPanel';
import {restoreShowFocus} from '@renderer/platform/restoreWorkspaceFocus';
import {PopoverFocus} from '@renderer/ui/popups/Popover';
import {useSettingsDocument} from '@renderer/platform/documents/useSettingsDocument';
import {isBibleSource, tilesForView} from '@renderer/session/show/showLibrary';
import type {Notice} from '@renderer/ui/popups/notices';
import {
  logPanelProblem,
  type PanelParts,
  type WorkspacePanels,
} from '../shell/workspace/WorkspacePanel';
import {SERVICE_ORDER, serviceOrderParts} from './serviceOrderPanel';
import {useShow} from '@renderer/session/show/showStore';
import {type NamedDocument} from '@core/schema/app/settingsDocuments';
import type {SizeClass} from '@core/schema/app/appConfig';
import {NotesDockTarget} from '../slideNotes/NotesDockTarget';
import {useDockedNotesTitleDrag} from '../slideNotes/notesTitleDrag';
import notesStyles from '../slideNotes/slideNotes.module.css';
import {SlideNotesPanel} from '../slideNotes/SlideNotesPanel';
import {useNotesDetached} from '../slideNotes/useNotesDetached';
import {createPortal} from 'react-dom';
import {SlideNotesWindow} from '../slideNotes/SlideNotesWindow';

const DOCKED_RIGHT_COLUMN = ['미리보기', '지우기', '노트', '진행 도구'];
const DETACHED_RIGHT_COLUMN = ['미리보기', '지우기', '진행 도구'];
const SHOW_COLUMNS = [
  [SERVICE_ORDER, '빠른 실행'],
  ['슬라이드'],
  DOCKED_RIGHT_COLUMN,
] as const;
const DETACHED_COLUMNS = [
  SHOW_COLUMNS[0],
  SHOW_COLUMNS[1],
  DETACHED_RIGHT_COLUMN,
] as const;

/** Keeps 진행 commands registered while another workspace is visible. */
export function HiddenShowCommands(): null {
  useShowCommandHandlers();
  return null;
}

/** The 진행 keys and the 라이브러리 song sync, while 진행 is open. */
export function ShowShortcuts({
  onProblem,
}: {
  readonly onProblem: (notice: Notice) => void;
}): ReactNode {
  useShowKeys();
  useLibrarySongSync(onProblem);
  const itemId = useShownItemId();
  const slideId = useShow(view =>
    itemId === null
      ? undefined
      : tilesForView(view, itemId)[view.selectedTile]?.slide.id,
  );
  const deck = useItemDeck(itemId, onProblem);
  const split = useVerseSplit(deck, onProblem, slideId);
  return split.dialog;
}

function showPanelParts({
  title,
  sizeClass,
  onProblem,
  bibleOpen,
  bibleSelection,
  onOpenPrep,
  quickDocument,
  shownSearch,
  notesDetached,
  notesPanel,
}: {
  readonly title: string;
  readonly sizeClass: SizeClass;
  readonly onProblem: ((notice: Notice) => void) | undefined;
  readonly bibleOpen: boolean;
  readonly bibleSelection: number;
  readonly onOpenPrep:
    ((itemId: string, position?: number) => void) | undefined;
  readonly quickDocument: NamedDocument<'quick'> | null;
  readonly shownSearch: ShownSearch | null;
  readonly notesDetached: boolean;
  readonly notesPanel: ReactNode;
}): PanelParts {
  switch (title) {
    case '빠른 실행':
      return {
        size: 'content',
        embedded: (
          <QuickPanel
            selectionVersion={bibleSelection}
            onProblem={onProblem ?? logPanelProblem}
            initialDocument={quickDocument}
          />
        ),
      };
    case '미리보기':
      return {
        size: 'fit',
        embedded: <PreviewPanel />,
      };
    case '진행 도구':
      return {
        size: 'rest',
        embedded: (
          <div className={notesStyles.dockHost}>
            <PopoverFocus value={restoreShowFocus}>
              <ShowToolsPanel
                sizeClass={sizeClass}
                onProblem={onProblem ?? logPanelProblem}
              />
            </PopoverFocus>
            <NotesDockTarget detached={notesDetached} />
          </div>
        ),
      };
    case '지우기':
      return {bare: <ClearRow compact={sizeClass === 'narrow'} />};
    case '노트':
      return {size: 'content', embedded: notesPanel};
    case '슬라이드':
      if (shownSearch !== null) {
        return {
          embedded: (
            <SearchResultsPanel
              shown={shownSearch}
              onProblem={onProblem ?? logPanelProblem}
            />
          ),
        };
      }
      if (bibleOpen) {
        return {
          embedded: (
            <BiblePanel
              sizeClass={sizeClass}
              onProblem={onProblem ?? logPanelProblem}
            />
          ),
        };
      }
      return {
        body: <SlidePanelBody sizeClass={sizeClass} onOpenPrep={onOpenPrep} />,
        header: <SlidePanelMeta />,
        footer: <SlidePanelFooter />,
        stableScrollbar: true,
      };
    default:
      return {};
  }
}

/** The panels of 진행. */
export function useShowPanels({
  active,
  sizeClass,
  onProblem,
  onOpenPrep,
  onShowInLibrary,
  sidebarAction,
}: {
  readonly active: boolean;
  readonly sizeClass: SizeClass;
  readonly onProblem: ((notice: Notice) => void) | undefined;
  readonly onOpenPrep:
    ((itemId: string, position?: number) => void) | undefined;
  readonly onShowInLibrary: ((songId: SongId) => void) | undefined;
  readonly sidebarAction: ReactNode;
}): WorkspacePanels {
  const {
    detached: notesDetached,
    showDockTarget,
    child,
    pinned,
  } = useNotesDetached();
  const [notesExpanded, setNotesExpanded] = useState(true);
  const notesTitleDrag = useDockedNotesTitleDrag(showDockTarget);
  const [bibleSelection, setBibleSelection] = useState(0);
  const quickDocument = useSettingsDocument('quick', '빠른 실행', onProblem);
  const shownItemId = useShownItemId();
  const bibleOpen = useShow(view => active && isBibleSource(view, shownItemId));
  const shownSearch = useShownSearch('show');
  return {
    notesPortal: child
      ? createPortal(
          <SlideNotesWindow child={child} pinned={pinned} />,
          child.document.body,
        )
      : null,
    columns: notesDetached ? DETACHED_COLUMNS : SHOW_COLUMNS,
    partsOf: title =>
      title === SERVICE_ORDER
        ? serviceOrderParts({
            workspace: 'show',
            onProblem,
            onOpenPrep,
            onShowInLibrary,
            onOpenItem: () => setBibleSelection(value => value + 1),
            actions: sidebarAction,
          })
        : showPanelParts({
            title,
            sizeClass,
            onProblem,
            bibleOpen,
            bibleSelection,
            onOpenPrep,
            quickDocument,
            shownSearch,
            notesDetached,
            notesPanel: (
              <SlideNotesPanel
                expanded={notesExpanded}
                onToggle={() => setNotesExpanded(value => !value)}
                {...notesTitleDrag}
              />
            ),
          }),
  };
}
