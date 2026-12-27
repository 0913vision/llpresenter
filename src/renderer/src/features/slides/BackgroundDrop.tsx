import {useEffect, useRef, type DragEvent, type ReactNode} from 'react';
import {changeSlides, withBackground} from '@core/slides';
import {
  canDropBackground,
  hasMediaDrag,
  isAudioDrag,
  readMediaDrag,
  readMediaSelection,
  visualDragCount,
} from '@renderer/features/media/mediaDrag';
import {
  AUDIO_BACKGROUND_REASON,
  visualMedia,
} from '@renderer/features/media/addMediaSelection';
import {slideMaking} from '@renderer/platform/documents/themes';
import {addReason, addSlides} from './deckCommands';
import {emptySlideGap, markSlideGap} from './gridInsertionPosition';
import {mediaSlide, takesPictureSlides} from './mediaSlide';
import {NEWER_FILE_REASON} from '@renderer/platform/problemReasons';
import {warningNotice} from '@renderer/ui/popups/notices';
import {selectionOf} from './deckSelection';
import type {SlideDeck} from './slideDeck';
import type {Report} from '@renderer/session/service/serviceEdit';
import styles from './SlideEditor.module.css';

const TARGET = '[data-song-slide], [data-background-picture]';

/** A gap inside a slide row takes priority over the row itself. */
function destination(event: DragEvent, deck: SlideDeck) {
  if (!(event.target instanceof Element)) return;
  const gap = event.target.closest<HTMLElement>('[data-slide-gap]');
  const element = event.target.closest<HTMLElement>(TARGET);
  if (element && !gap) return {kind: 'background' as const, element};
  if (!takesPictureSlides(deck.source.kind)) return;
  const viewport = event.target.closest<HTMLElement>(
    '[data-view][data-slide-deck]',
  );
  if (
    viewport?.dataset['slideDeck'] !== deck.id ||
    viewport.closest('[inert]')
  ) {
    return;
  }
  if (!gap && event.target.closest('button, input, textarea, select')) return;
  const index = gap
    ? Number(gap.dataset['slideGap'])
    : emptySlideGap(viewport, {
        x: event.clientX,
        y: event.clientY,
        count: deck.slides.length,
      });
  return {kind: 'gap' as const, viewport, index};
}

/** A media file dropped on a slide is what is behind its texts. */
export function BackgroundDrop({
  deck,
  report,
  children,
}: {
  readonly deck: SlideDeck;
  readonly report: Report;
  readonly children: ReactNode;
}): ReactNode {
  const marked = useRef<HTMLElement | null>(null);
  const clear = (): void => {
    marked.current?.removeAttribute('data-background-drop');
    marked.current?.removeAttribute('data-slide-drop');
    marked.current = null;
  };
  useEffect(() => {
    document.addEventListener('dragend', clear);
    return () => {
      document.removeEventListener('dragend', clear);
      clear();
    };
  }, []);
  const problem = (title: string): void =>
    report(warningNotice('slides:background-drop', title));
  const drop = (event: DragEvent<HTMLDivElement>): void => {
    if (!hasMediaDrag(event.dataTransfer)) return;
    const target = destination(event, deck);
    clear();
    if (!target) return;
    event.preventDefault();
    event.stopPropagation();
    if (deck.readOnly) {
      problem(NEWER_FILE_REASON);
      return;
    }
    if (target.kind === 'gap') {
      const files = visualMedia(readMediaSelection(event.dataTransfer), report);
      if (!files.length) return;
      const reason = addReason(deck, files.length);
      if (reason) {
        problem(reason);
        return;
      }
      const making = slideMaking();
      addSlides(
        deck,
        files.map(file => mediaSlide(making, file.id, file.kind)),
        target.index,
      );
      return;
    }
    const element = target.element;
    const id = readMediaDrag(event.dataTransfer);
    if (!id || visualMedia([id], report).length === 0) return;
    const {ids} = selectionOf(deck);
    const own = deck.slides.find(
      slide => slide.id === element.dataset['songSlide'],
    );
    deck.edit(slides =>
      changeSlides(
        slides,
        own === undefined || ids.has(own.id) ? ids : new Set([own.id]),
        slide => withBackground(slide, {kind: 'media', media: id}),
      ),
    );
  };
  return (
    <div
      className={styles.drop}
      onDragEnter={event => {
        if (!isAudioDrag(event.dataTransfer) || deck.readOnly) return;
        const target = destination(event, deck);
        if (
          target?.kind === 'background' ||
          (target?.kind === 'gap' && visualDragCount(event.dataTransfer) === 0)
        ) {
          problem(AUDIO_BACKGROUND_REASON);
        }
      }}
      onDragOver={event => {
        if (!hasMediaDrag(event.dataTransfer)) return;
        const target = destination(event, deck);
        clear();
        if (!target || deck.readOnly) {
          event.dataTransfer.dropEffect = 'none';
          return;
        }
        if (target.kind === 'gap') {
          const count = visualDragCount(event.dataTransfer);
          if (count < 1 || addReason(deck, count)) {
            event.dataTransfer.dropEffect = 'none';
            return;
          }
          marked.current = markSlideGap(target.viewport, target.index);
        } else {
          if (!canDropBackground(event.dataTransfer)) {
            event.dataTransfer.dropEffect = 'none';
            return;
          }
          target.element.setAttribute('data-background-drop', '');
          marked.current = target.element;
        }
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = 'copy';
      }}
      onDragLeave={event => {
        if (
          !(event.relatedTarget instanceof Node) ||
          !marked.current?.contains(event.relatedTarget)
        ) {
          clear();
        }
      }}
      onDrop={drop}
    >
      {children}
    </div>
  );
}
