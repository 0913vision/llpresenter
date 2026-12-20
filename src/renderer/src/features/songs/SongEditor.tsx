import {
  useLayoutEffect,
  useMemo,
  useRef,
  type JSX,
  type ReactNode,
} from 'react';
import type {UiApi} from '@contracts/ipc/ui';
import {lineBreaksAsSpaces} from '@core/common/singleLineName';
import {makeSlide} from '@core/slides';
import {useLabelColors} from '@renderer/features/labels/labels';
import {NEWER_FILE_REASON} from '@renderer/platform/problemReasons';
import {slideMaking} from '@renderer/platform/documents/themes';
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
import {SlideEditor} from '../slides/SlideEditor';
import {viewModeLabel} from '@renderer/ui/choices/ViewModeSwitch';
import type {SlideSurfaceMode} from '../slides/rows/useSlideRowWindow';
import styles from '../slides/SlideEditorHeader.module.css';
import {SlideInspector} from '../slides/inspector/SlideInspector';
import {SelectedSlideNotes} from '../slides/notes/SlideNotesField';
import {useDeckTiles, type SlideDeck} from '../slides/slideDeck';
import {songUsage} from './library/songUsage';
import {ask, editSong, editSongTitle, requestSave, useSongDraft} from './draft';
import {isUnsaved, songTitleProblem} from './songDraftModel';

/** The slides of the library song that is open. */
export function useSongDeck(report: Report): SlideDeck | null {
  const draft = useSongDraft(view => view.draft);
  const steps = useUndoTimeline();
  return useMemo(() => {
    if (draft === null) return null;
    return {
      id: draft.song.id,
      item: undefined,
      source: {kind: 'song', title: draft.song.title},
      slides: draft.song.slides,
      readOnly: draft.document?.access === 'readOnly',
      canUndo: steps.undo > 0 && !steps.busy,
      canRedo: steps.redo > 0 && !steps.busy,
      edit: (change, key) =>
        editSong(song => {
          const slides = change(song.slides);
          return slides === song.slides ? song : {...song, slides};
        }, key),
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

/**
 * The head of the song editor: navigation, title and save controls.
 */
function SongHeader({
  back,
  returnTo,
  onAttachScore,
}: {
  readonly back: () => void;
  readonly returnTo: SlideSurfaceMode | undefined;
  readonly onAttachScore?: (() => void) | undefined;
}): JSX.Element | null {
  const {draft, library, libraryStatus, pictures, saving, titleFocus} =
    useSongDraft();
  const frame = useRef<HTMLDivElement>(null);
  const focused = useRef(0);
  useLayoutEffect(() => {
    if (titleFocus === focused.current) return;
    focused.current = titleFocus;
    const input = frame.current?.querySelector('input');
    input?.focus();
    input?.select();
  }, [titleFocus]);
  if (draft === null) return null;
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
      <div ref={frame} className={styles.title}>
        <TextField
          aria-label="곡 제목"
          variant="title"
          block
          value={lineBreaksAsSpaces(draft.song.title)}
          onChange={editSongTitle}
          readOnly={readOnly || saving}
          title={readOnly ? NEWER_FILE_REASON : undefined}
          invalid={titleReason !== undefined}
          invalidReason={titleReason}
          onKeyDown={event => {
            if (isComposing(event)) return;
            if (event.key === 'Escape' && !hasModifier(event)) {
              event.preventDefault();
              event.stopPropagation();
              event.currentTarget.blur();
              return;
            }
            if (event.key !== 'Enter') return;
            event.preventDefault();
            event.currentTarget
              .closest('section')
              ?.querySelector<HTMLTextAreaElement>('textarea')
              ?.focus();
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
        {onAttachScore === undefined ? null : (
          <Button disabled={saving || readOnly} onClick={onAttachScore}>
            악보 붙이기…
          </Button>
        )}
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
  onAttachScore,
  ui,
}: {
  readonly report: Report;
  readonly onBack: () => void;
  readonly onAttachScore?: (() => void) | undefined;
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
          header={(back, returnTo) => (
            <SongHeader
              back={back}
              returnTo={returnTo}
              onAttachScore={onAttachScore}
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
