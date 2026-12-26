import {useEffect, useMemo, useRef, type JSX, type ReactNode} from 'react';
import type {UiApi} from '@contracts/ipc/ui';
import {lineBreaksAsSpaces} from '@core/common/singleLineName';
import {makeSlide, canTypeInBox, ownText} from '@core/slides';
import {songTitleIndex, isTitleSlide} from '@core/schema/songs/songTitle';
import type {SlideId} from '@core/schema/common/ids';
import {themeOfSlide} from '@core/theme';
import {
  focusText,
  selectAdded,
  focusedSlide,
  selectionOf,
} from '../slides/deckSelection';
import {slideRow} from '../slides/surface/slideKeys';
import {useSlideSurfaceMode} from '../slides/rows/SlideSurfaceView';
import {shownColumns, useSlideColumns} from '../slides/rows/slideColumns';
import {useLabelColors} from '@renderer/features/labels/labels';
import {NEWER_FILE_REASON} from '@renderer/platform/problemReasons';
import {slideMaking, useThemes} from '@renderer/platform/documents/themes';
import {useWindowShortcuts} from '@renderer/platform/shortcuts/windowShortcuts';
import {
  undoTimeline,
  useUndoTimeline,
} from '@renderer/platform/undo/undoTimeline';
import type {Report} from '@renderer/session/service/serviceEdit';
import {Button} from '@renderer/ui/buttons/Button';
import {Icon} from '@renderer/ui/Icon';
import {isComposing} from '@renderer/ui/fields/ime';
import {hasModifier} from '@renderer/ui/keys/modifierKeys';
import {menuAvailability} from '@renderer/ui/menus/menuModel';
import {Progress} from '@renderer/ui/tiles/StatusMarks';
import {TextField} from '@renderer/ui/fields/TextField';
import {Tooltip} from '@renderer/ui/popups/Tooltip';
import {BackgroundDrop} from '../slides/BackgroundDrop';
import {addReason, addSlides} from '../slides/deckCommands';
import {ScoreReviewButton} from '../slides/texts/ScoreLyricReview';
import {SlideEditor} from '../slides/SlideEditor';
import {viewModeLabel} from '@renderer/ui/choices/ViewModeSwitch';
import type {SlideSurfaceMode} from '../slides/rows/useSlideRowWindow';
import styles from '../slides/SlideEditorHeader.module.css';
import {SlideInspector} from '../slides/inspector/SlideInspector';
import {SelectedSlideNotes} from '../slides/notes/SlideNotesField';
import {useDeckTiles, type SlideDeck} from '../slides/slideDeck';
import {songUsage} from './library/songUsage';
import {ask, editSong, editSongTitle, requestSave, useSongDraft} from './draft';
import {useFieldHistory} from '../slides/texts/useFieldHistory';
import {replayFromFields} from '../slides/texts/useSlideText';
import {isUnsaved, songTitleProblem} from './songDraftModel';

/** The slides of the library song that is open. */
export function useSongDeck(report: Report): SlideDeck | null {
  const draft = useSongDraft(view => view.draft);
  const steps = useUndoTimeline();
  return useMemo(() => {
    if (draft === null) return null;
    return {
      id: draft.editorId,
      item: undefined,
      source: {kind: 'song', title: draft.song.title},
      slides: draft.song.slides,
      readOnly: draft.document?.access === 'readOnly',
      canUndo: steps.undo > 0 && !steps.busy,
      canRedo: steps.redo > 0 && !steps.busy,
      edit: (change, key, selection) =>
        editSong(
          song => {
            const slides = change(song.slides);
            return slides === song.slides ? song : {...song, slides};
          },
          key,
          selection,
        ),
      // NOTE(0913vision): Through the 라이브러리 tab's 실행 취소, which holds
      // the song's steps and the library list's, the same as the menu, the
      // title bar button and the keys.
      replay: kind => {
        undoTimeline.replay(kind, report).catch((error: unknown) => {
          console.error('Could not undo', error);
        });
      },
    };
  }, [draft, report, steps]);
}

const PICTURES_REASON = '배경을 가져오는 중입니다.';

function save(): void {
  requestSave().catch((error: unknown) =>
    console.error('Could not save the song', error),
  );
}

function firstLyric(
  deck: SlideDeck,
  mode: SlideSurfaceMode,
  columns: ReturnType<typeof useSlideColumns>,
) {
  const {themes} = useThemes.getState();
  const start = songTitleIndex(deck.slides, deck.source.title) + 1;
  for (const slide of deck.slides.slice(start)) {
    const theme = themeOfSlide(themes, slide);
    if (theme.purpose === 'title' || isTitleSlide(slide)) continue;
    const boxes =
      mode === 'list'
        ? shownColumns(theme, columns)
        : theme.boxes.map(box => box.name);
    const editable = boxes.filter(name =>
      canTypeInBox(theme, name, {
        slide,
        readOnly: deck.readOnly,
        unlocked: false,
      }),
    );
    const box = editable.find(name => name === '가사') ?? editable[0];
    if (box !== undefined) {
      return {id: slide.id, box, at: ownText(slide, box).length};
    }
  }
  return undefined;
}

/** The head of the song editor: navigation, title and save controls. */
function SongHeader({
  paging,
  back,
  returnTo,
  deck,
  startTyping,
}: {
  readonly back: () => void;
  readonly deck: SlideDeck;
  readonly paging: ReactNode;
  readonly returnTo: SlideSurfaceMode | undefined;
  readonly startTyping: (id: SlideId) => void;
}): JSX.Element | null {
  const {
    draft,
    library,
    libraryStatus,
    pictures,
    saving,
    titleFocus,
    question,
  } = useSongDraft();
  const mode = useSlideSurfaceMode();
  const columns = useSlideColumns();
  const input = useRef<HTMLInputElement>(null);
  const history = useFieldHistory(input, deck.id, {
    surface: 'title',
    box: '',
    id: undefined,
  });
  useEffect(() => {
    if (
      !titleFocus ||
      question !== null ||
      !useSongDraft.getState().titleFocus
    ) {
      return;
    }
    useSongDraft.setState({titleFocus: false});
    input.current?.focus();
    input.current?.select();
  }, [titleFocus, question]);
  if (draft === null) return null;
  function focusChosen(): void {
    if (returnTo !== undefined) {
      back();
      return;
    }
    const surface =
      input.current
        ?.closest('section')
        ?.querySelector<HTMLElement>('[data-slide-surface]') ?? null;
    const selected = focusedSlide(deck, selectionOf(deck));
    (slideRow(surface, selected?.id) ?? surface)?.focus({preventScroll: true});
  }
  function enterSlides(): void {
    const target = firstLyric(deck, mode, columns);
    if (target === undefined) {
      focusChosen();
      return;
    }
    if (mode === 'list' && returnTo === undefined) {
      focusText(deck.id, target);
      return;
    }
    selectAdded(deck.id, [target.id]);
    if (
      deck.slides.some(
        slide =>
          !isTitleSlide(slide) &&
          Object.values(slide.texts).some(text => text.trim() !== ''),
      )
    ) {
      focusChosen();
    } else {
      startTyping(target.id);
    }
  }
  const unsaved = isUnsaved(draft);
  const readOnly = draft.document?.access === 'readOnly';
  const busy = pictures !== null && saving;
  const titleReason = songTitleProblem(draft, library);
  const reason = titleReason ?? (busy ? PICTURES_REASON : undefined);
  const usage = songUsage(library, libraryStatus, draft.song.id);
  return (
    <header className={styles.header}>
      {returnTo === undefined ? (
        <Button disabled={saving} onClick={back}>
          닫기
        </Button>
      ) : (
        <Button onClick={back}>‹ {viewModeLabel(returnTo)}</Button>
      )}
      {paging}
      {unsaved ? (
        <Tooltip text="저장하지 않은 변경">
          <span
            className={styles.unsaved}
            role="img"
            aria-label="저장하지 않은 변경"
          />
        </Tooltip>
      ) : (
        <span className={styles.unsaved} data-empty aria-hidden="true" />
      )}
      {draft.song.score ? <span>악보</span> : null}
      <div className={styles.title}>
        <TextField
          ref={input}
          aria-label={draft.song.score ? '악보 제목' : '곡 제목'}
          variant="title"
          block
          value={lineBreaksAsSpaces(draft.song.title)}
          {...history.attributes}
          onChange={value => editSongTitle(value, history.positions())}
          readOnly={readOnly || saving}
          title={readOnly ? NEWER_FILE_REASON : undefined}
          invalid={titleReason !== undefined}
          invalidReason={titleReason}
          onKeyDown={event => {
            replayFromFields(deck, event);
            if (isComposing(event) || hasModifier(event)) return;
            if (
              event.key !== 'Escape' &&
              event.key !== 'Enter' &&
              event.key !== 'Tab'
            ) {
              return;
            }
            event.preventDefault();
            event.stopPropagation();
            if (event.key === 'Escape') focusChosen();
            else enterSlides();
          }}
        />
      </div>
      {busy ? <Progress value={null} label="배경 가져오는 중" /> : null}
      {draft.document === null ? null : (
        <Tooltip text={usage.tooltip}>
          <span
            tabIndex={0}
            className={styles.used}
            data-unavailable={usage.unavailable || undefined}
          >
            <Icon name={usage.unavailable ? 'warning' : 'link'} size={14} />
            {usage.text}
          </span>
        </Tooltip>
      )}
      <div className={styles.commands}>
        {draft.song.score ? <ScoreReviewButton deck={deck} /> : null}
        {draft.document === null ? null : (
          <Button
            disabled={saving || readOnly}
            onClick={() => ask({kind: 'saveAs'})}
          >
            다른 이름으로 저장…
          </Button>
        )}
        <Button
          variant={draft.document === null ? 'primary' : undefined}
          disabled={saving || readOnly || !unsaved || reason !== undefined}
          title={reason ?? (unsaved ? undefined : '변경 없음')}
          onClick={save}
        >
          저장
        </Button>
      </div>
    </header>
  );
}

/** The editor of the library song that is open, and the panel beside it. */
export function useSongEditor({
  report,
  onBack,
  ui,
}: {
  readonly report: Report;
  readonly onBack: () => void;
  readonly ui?: Pick<UiApi, 'setLayout'> | undefined;
}): {
  readonly editor: ReactNode;
  readonly inspector: ReactNode;
  readonly notes: ReactNode;
} | null {
  const deck = useSongDeck(report);
  const colors = useLabelColors();
  const tiles = useDeckTiles(
    deck ?? {slides: [], source: {kind: 'song', title: ''}},
    colors,
  );
  const open = deck !== null;
  useWindowShortcuts([
    {
      id: 'songWindow.save',
      context: 'song',
      when: () => open,
      run: save,
    },
    {
      id: 'songWindow.saveAs',
      context: 'song',
      when: () => useSongDraft.getState().draft?.document != null,
      run: () => ask({kind: 'saveAs'}),
    },
    {
      id: 'import.save',
      context: 'import',
      when: () => {
        const {draft} = useSongDraft.getState();
        return draft !== null && draft.document === null;
      },
      run: save,
    },
  ]);
  if (deck === null) return null;
  const leave = (): void => {
    if (!useSongDraft.getState().saving) onBack();
  };
  const addTitle = (): void =>
    addSlides(deck, [
      makeSlide(slideMaking(), 'songTitle', {
        texts: {제목: deck.source.title},
      }),
    ]);
  return {
    editor: (
      <BackgroundDrop deck={deck} report={report}>
        <SlideEditor
          deck={deck}
          tiles={tiles}
          escapeFromSlideSurface
          header={(back, returnTo, {startTyping, paging}) => (
            <SongHeader
              back={back}
              paging={paging}
              returnTo={returnTo}
              deck={deck}
              startTyping={startTyping}
            />
          )}
          extraMenu={() => [
            {
              kind: 'item',
              id: 'song-title',
              label: '제목 슬라이드 추가',
              ...menuAvailability(addReason(deck)),
              onSelect: addTitle,
            },
          ]}
          onBack={leave}
          ui={ui}
        />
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
