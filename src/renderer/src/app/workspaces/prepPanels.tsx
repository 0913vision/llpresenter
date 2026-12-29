import {orderFocusTarget} from '@renderer/ui/lists/orderEntry';
import {EmptyState} from '@renderer/ui/lists/EmptyState';
import {Panel, PanelBody} from '@renderer/ui/panels/Panel';
import {SlideSidePanel} from '@renderer/features/slides/SlideSidePanel';
import type {ListSelection} from '@core/common/undoHistory';
import {songSlidesOf} from '@core/schema/songs/song';
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type {LlpApi} from '@contracts/ipc/api';
import {parseServiceItemId, type SongId} from '@core/schema/common/ids';
import {
  DetailsPanel,
  type DetailsTarget,
} from '@renderer/features/service/details/DetailsPanel';
import {useItemEditor} from '@renderer/features/service/editor/useItemEditor';
import {PrepPalette} from '@renderer/features/service/items/PrepPalette';
import {
  openDeckAt,
  restoreDeckSelection,
} from '@renderer/features/slides/deckSelection';
import {LibraryPanel} from '@renderer/features/songs/library/LibraryPanel';
import {useSongEditor} from '@renderer/features/songs/SongEditor';
import {
  closeSongDraft,
  openSongDraft,
  requestLeaveSong,
  useSongDraft,
} from '@renderer/features/songs/draft';
import {
  closePrepEditor,
  openInLibrary,
  openInPrep,
  type PrepTarget,
} from '@renderer/session/prepTarget';
import {openItem} from '@renderer/session/show/show';
import {
  isLibrarySource,
  openLibrarySong,
} from '@renderer/session/show/showLibrary';
import {serviceItem} from '@renderer/session/service/openService';
import {SearchResultsPanel} from '@renderer/app/shell/toolbar/SearchResultsPanel';
import {useShownSearch} from '@renderer/app/shell/toolbar/searchResults';
import type {Notice} from '@renderer/ui/popups/notices';
import {
  logPanelProblem,
  type PanelParts,
  type WorkspacePanels,
} from '../shell/workspace/WorkspacePanel';
import {SERVICE_ORDER, serviceOrderParts} from './serviceOrderPanel';
import {useShow} from '@renderer/session/show/showStore';
import {usePrepLibraryChoice} from '@renderer/session/prepLibraryChoice';
import {readLibrarySong} from '@renderer/features/songs/library/readLibrarySong';
import {
  PrepNotesLayout,
  type NotesPaneSettings,
} from '../slideNotes/PrepNotesLayout';
import {editorTask} from '@renderer/platform/editorTask';
import styles from './prepPanels.module.css';

const COLUMNS = [['라이브러리'], [SERVICE_ORDER], ['세부정보']] as const;
const ITEM_COLUMNS = [[SERVICE_ORDER], ['편집'], ['슬라이드 속성']] as const;
const SONG_COLUMNS = [['라이브러리'], ['편집'], ['슬라이드 속성']] as const;

/** What 준비 works on. */
export interface PrepBinding {
  readonly api: LlpApi;
  readonly onNewSong: () => void;
  readonly onImportScore?: (() => void) | undefined;
  readonly onNewHymn: () => void;
  readonly openSong: (songId: SongId, position?: number) => void;
}

/** Opens an item in the editor of 준비, at a slide. */
export function editItemInPrep(
  itemId: string,
  position?: number,
  selection?: ListSelection,
): void {
  openInPrep({kind: 'item', itemId}, () => {
    const item = serviceItem(itemId);
    if (selection !== undefined) {
      restoreDeckSelection(
        itemId,
        selection,
        item && 'slides' in item ? item.slides : undefined,
      );
    } else if (item !== undefined && 'slides' in item) {
      openDeckAt(
        item.id,
        position === undefined ? undefined : item.slides[position]?.id,
      );
    }
    openItem(itemId);
  });
}

function Library({
  prep,
  navigating,
  report,
  onScoreChange,
}: {
  readonly prep: PrepBinding;
  readonly onScoreChange?: ((score: true | undefined) => void) | undefined;
  readonly navigating: boolean;
  readonly report: (notice: Notice) => void;
}): ReactNode {
  const [tab, setTab] = useState<'elements' | 'songs'>('elements');
  const request = useRef(0);
  const library = useSongDraft(view => view.library);
  const selectSong = (songId: SongId): void => {
    const turn = ++request.current;
    const before = useShow.getState().openItemId;
    editorTask(
      readLibrarySong(prep.api, songId, {
        key: 'details:library',
        report,
        score: library.find(entry => entry.id === songId)?.score,
      }).then(song => {
        if (
          song &&
          turn === request.current &&
          before === useShow.getState().openItemId
        ) {
          openLibrarySong(song);
        }
      }),
    );
  };
  // NOTE(0913vision): 실행 취소 of a song deleted here brings this screen
  // back: the 라이브러리 tab of the palette, with the song chosen in it.
  const choice = usePrepLibraryChoice();
  const showChoice = useEffectEvent((songId: SongId): void => {
    setTab('songs');
    selectSong(songId);
  });
  useEffect(() => {
    if (navigating) return undefined;
    return usePrepLibraryChoice.subscribe((next, previous) => {
      if (next.turn !== previous.turn && next.songId !== null) {
        showChoice(next.songId);
      }
    });
  }, [navigating]);
  return (
    <PrepPalette
      tab={tab}
      onTabChange={setTab}
      navigating={navigating}
      report={report}
      library={
        <LibraryPanel
          api={prep.api}
          navigating={navigating}
          onScoreChange={onScoreChange}
          embedded={!navigating}
          chosen={navigating ? undefined : choice}
          onProblem={report}
          onNewSong={prep.onNewSong}
          onNewHymn={prep.onNewHymn}
          onImportScore={prep.onImportScore}
          onSelectSong={selectSong}
          beforeOpen={open => requestLeaveSong(open)}
          onOpenSong={({document, position, focusTitle, preview}) => {
            const apply = (): void => {
              openSongDraft(document, {focusTitle});
              openDeckAt(
                document.song.id,
                songSlidesOf(document.song)[position ?? 0]?.id,
                focusTitle || preview ? 'preview' : 'edit',
              );
            };
            if (navigating) apply();
            else openInLibrary(apply);
          }}
        />
      }
    />
  );
}

/**
 * Moves the focus back to the row an editor was opened from once it closes,
 * when the closing took the focus away with it: `openId` is what the editor
 * has open, none once it closes. A focus that is still somewhere, such as the
 * row just clicked to open another song (the one before closes first), stays.
 */
function useReturnFocus(
  workspace: 'prep' | 'library',
  openId: string | null,
): void {
  const origin = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (openId !== null) {
      origin.current = openId;
      return;
    }
    const before = origin.current;
    origin.current = null;
    const active = document.activeElement;
    if (before === null || (active !== null && active !== document.body)) {
      return;
    }
    const label = workspace === 'library' ? '라이브러리 곡' : '예배 순서';
    const list = document.querySelector<HTMLElement>(
      `[data-workspace-frame="${workspace}"] [role="listbox"][aria-label="${label}"]`,
    );
    const row =
      list?.querySelector<HTMLElement>(`[data-value="${before}"]`) ??
      list?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!row) return;
    const target = orderFocusTarget(row);
    target.focus({preventScroll: true});
    target.scrollIntoView({block: 'nearest'});
  }, [workspace, openId]);
}

/** What the panels of 준비 and 라이브러리 work with. */
interface PanelsInput {
  readonly prep: PrepBinding | undefined;
  readonly onProblem: ((notice: Notice) => void) | undefined;
  readonly onOpenPrep: ((itemId: string) => void) | undefined;
  readonly onShowInLibrary: ((songId: SongId) => void) | undefined;
  readonly notesPane: NotesPaneSettings;
}

/**
 * The panels of 준비: 예배 요소 and the library songs, the 예배 순서 table, and
 * an item's editor once one is open.
 */
export function usePrepPanels({
  prep,
  target,
  selectedItem: retainedItem,
  notesPane,
  onProblem,
  onOpenPrep,
  onShowInLibrary,
}: PanelsInput & {
  /** The item being edited; none shows the table. */
  readonly target: PrepTarget | null;
  readonly selectedItem?: string | null | undefined;
}): WorkspacePanels {
  const report = onProblem ?? logPanelProblem;
  const requestedItem = useShow(view => view.openItemId);
  const selectedItem =
    retainedItem === undefined ? requestedItem : retainedItem;
  const item = useItemEditor({
    itemId: target?.itemId ?? null,
    report,
    onBack: closePrepEditor,
    onShowInLibrary,
    ui: prep?.api.ui,
  });
  const shownSearch = useShownSearch('prep');
  const editing = item !== null && target !== null;
  useReturnFocus('prep', editing ? target.itemId : null);
  const selectedSong = useShow(view =>
    isLibrarySource(view, selectedItem) ? view.librarySong.songId : null,
  );
  const parsed = parseServiceItemId(selectedItem);
  const details: DetailsTarget | null =
    selectedSong !== null
      ? {kind: 'song', songId: selectedSong}
      : parsed.ok
        ? {kind: 'item', itemId: parsed.value}
        : null;
  const columns = editing ? ITEM_COLUMNS : COLUMNS;
  const partsOf = (title: string): PanelParts => {
    if (prep === undefined) return {};
    // NOTE(0913vision): A toolbar search's results take the center column
    // until closed, as the 성경 panel does in 진행.
    if (shownSearch !== null && title === columns[1][0]) {
      return {
        embedded: <SearchResultsPanel shown={shownSearch} onProblem={report} />,
      };
    }
    switch (title) {
      case SERVICE_ORDER:
        return serviceOrderParts({
          workspace: 'prep',
          navigator: editing,
          onProblem,
          onOpenPrep,
          onNavigate: id => editItemInPrep(id),
          onShowInLibrary,
          onOpenItem: () => undefined,
          actions: null,
          table: true,
        });
      case '라이브러리':
        return {
          embedded: <Library prep={prep} navigating={false} report={report} />,
        };
      case '편집':
        return {
          embedded:
            item === null ? undefined : (
              <PrepNotesLayout {...notesPane} notes={item.notes}>
                {item.editor}
              </PrepNotesLayout>
            ),
        };
      case '슬라이드 속성':
        return {embedded: item?.inspector};
      case '세부정보':
        return {
          embedded: (
            <DetailsPanel
              target={details}
              api={prep.api}
              onOpenItem={editItemInPrep}
              onOpenSong={prep.openSong}
              report={report}
            />
          ),
        };
      default:
        return {};
    }
  };
  return {
    shownItem: editing ? target.itemId : selectedItem,
    columns,
    partsOf,
  };
}

/**
 * The panels of 라이브러리: the library songs, the open song's editor and its
 * slide properties. The columns stay while no song is open, as after the open
 * song is deleted, so its 실행 취소 brings it back open.
 */
export function useLibraryPanels({
  prep,
  onProblem,
  notesPane,
}: Pick<PanelsInput, 'prep' | 'onProblem' | 'notesPane'>): WorkspacePanels {
  const report = onProblem ?? logPanelProblem;
  const [score, setScore] = useState<true | undefined>(undefined);
  const song = useSongEditor({
    report,
    onBack: () => requestLeaveSong(closeSongDraft),
    ui: prep?.api.ui,
  });
  const songId = useSongDraft(view => view.draft?.song.id ?? null);
  useReturnFocus('library', songId);
  const shownSearch = useShownSearch('library');
  const partsOf = (title: string): PanelParts => {
    if (prep === undefined) return {};
    if (shownSearch !== null && title === SONG_COLUMNS[1][0]) {
      return {
        embedded: <SearchResultsPanel shown={shownSearch} onProblem={report} />,
      };
    }
    switch (title) {
      case '라이브러리':
        return {
          embedded: (
            <Library
              prep={prep}
              navigating
              report={report}
              onScoreChange={setScore}
            />
          ),
        };
      case '편집':
        return {
          embedded:
            song === null ? (
              <Panel label="편집" className={styles.emptyEditor}>
                <PanelBody>
                  <EmptyState
                    text={score ? '선택한 악보 없음' : '선택한 곡 없음'}
                  />
                </PanelBody>
              </Panel>
            ) : (
              <PrepNotesLayout {...notesPane} notes={song.notes}>
                {song.editor}
              </PrepNotesLayout>
            ),
        };
      case '슬라이드 속성':
        return {
          embedded: song?.inspector ?? (
            <SlideSidePanel label="슬라이드 속성">
              <EmptyState text="선택한 슬라이드 없음" />
            </SlideSidePanel>
          ),
        };
      default:
        return {};
    }
  };
  return {columns: SONG_COLUMNS, partsOf};
}
