import {
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  Fragment,
  useMemo,
  type JSX,
  type ReactNode,
} from 'react';
import {
  scoreLyricMarks,
  settleScoreLyricMark,
  scoreBandRectOf,
  changeSlides,
  withOwnText,
} from '@core/slides';
import type {ScoreBandRect} from '@core/schema/songs/scoreBandRect';
import {SLIDE_LIMITS, type Slide} from '@core/schema/slides/slide';
import {mediaUrl} from '@contracts/ipc/mediaUrls';
import {Button} from '@renderer/ui/buttons/Button';
import {Dialog} from '@renderer/ui/popups/Dialog';
import field from '@renderer/ui/fields/TextField.module.css';
import {classNames} from '@renderer/ui/classNames';
import type {SlideDeck} from '../slideDeck';
import styles from './ScoreLyricReview.module.css';

function writeLyrics(
  deck: SlideDeck,
  slide: Slide,
  {text, key}: {readonly text: string; readonly key?: string},
): void {
  if (deck.readOnly || text.length > SLIDE_LIMITS.text) return;
  deck.edit(
    slides =>
      changeSlides(slides, new Set([slide.id]), entry =>
        withOwnText(entry, '가사', text),
      ),
    key,
  );
}

function checked(deck: SlideDeck, slide: Slide): void {
  if (deck.readOnly) return;
  deck.edit(slides =>
    slides.map(entry =>
      entry.id === slide.id && entry.scoreReading
        ? {...entry, scoreReading: {...entry.scoreReading, checked: true}}
        : entry,
    ),
  );
}

function MarkedText({
  slide,
  onMark,
  line,
}: {
  readonly slide: Slide;
  readonly onMark: (index: number) => void;
  readonly line?: number | undefined;
}): JSX.Element {
  const text = slide.texts['가사'] ?? '';
  const lines = text.split('\n');
  const start =
    line === undefined
      ? 0
      : lines
          .slice(0, line)
          .reduce((offset, value) => offset + value.length + 1, 0);
  const shown = line === undefined ? text : (lines[line] ?? '');
  const marks = scoreLyricMarks(slide).filter(
    mark => mark.index >= start && mark.index < start + shown.length,
  );
  const last = marks.at(-1);
  return (
    <div className={styles.marked}>
      {marks.map((mark, index) => {
        const offset = mark.index - start;
        const previous = marks[index - 1];
        const before = shown.slice(
          previous === undefined ? 0 : previous.index - start + 1,
          offset,
        );
        return (
          <Fragment key={mark.index}>
            {before}
            <span
              role="button"
              tabIndex={0}
              className={styles.mark}
              title={mark.other === '' ? '삭제' : mark.other}
              onClick={event => {
                event.stopPropagation();
                onMark(mark.index);
              }}
              onKeyDown={event => {
                if (event.key !== 'Enter' && event.key !== ' ') return;
                event.preventDefault();
                event.stopPropagation();
                onMark(mark.index);
              }}
            >
              {shown[offset]}
            </span>
          </Fragment>
        );
      })}
      {shown.slice(last === undefined ? 0 : last.index - start + 1)}
    </div>
  );
}

function syncOverlay(
  input: HTMLTextAreaElement,
  overlay: HTMLDivElement,
): void {
  const computed = getComputedStyle(input);
  overlay.style.width = `${input.clientWidth}px`;
  overlay.style.height = `${input.clientHeight}px`;
  overlay.style.padding = computed.padding;
  overlay.style.font = computed.font;
  overlay.style.letterSpacing = computed.letterSpacing;
  overlay.style.whiteSpace = computed.whiteSpace;
  overlay.style.overflowWrap = computed.overflowWrap;
  overlay.style.wordBreak = computed.wordBreak;
  overlay.style.tabSize = computed.tabSize;
  overlay.scrollTop = input.scrollTop;
  overlay.scrollLeft = input.scrollLeft;
}

function MarkOverlay({
  slide,
  line,
  onMark,
}: {
  readonly slide: Slide;
  readonly line?: number | undefined;
  readonly onMark: (index: number) => void;
}): JSX.Element {
  const overlay = useRef<HTMLDivElement>(null);
  const text = slide.texts['가사'] ?? '';
  useLayoutEffect(() => {
    const target = overlay.current;
    const input = target?.parentElement?.querySelector('textarea');
    if (!target || !input) return;
    const update = () => syncOverlay(input, target);
    const observer = new ResizeObserver(update);
    observer.observe(input);
    input.addEventListener('scroll', update);
    update();
    return () => {
      observer.disconnect();
      input.removeEventListener('scroll', update);
    };
  }, [text, line]);
  return (
    <div ref={overlay} className={styles.overlay} aria-label="확인할 글자">
      <MarkedText slide={slide} line={line} onMark={onMark} />
    </div>
  );
}

function cropScorePicture(
  image: HTMLImageElement,
  rect: ScoreBandRect,
): string | undefined {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) return undefined;
  const {naturalWidth: width, naturalHeight: height} = image;
  const margin = Math.max(2, rect.height * height * 0.2);
  const x = Math.max(0, Math.floor(rect.x * width - margin));
  const y = Math.max(0, Math.floor(rect.y * height - margin));
  const right = Math.min(
    width,
    Math.ceil((rect.x + rect.width) * width + margin),
  );
  const bottom = Math.min(
    height,
    Math.ceil((rect.y + rect.height) * height + margin),
  );
  canvas.width = right - x;
  canvas.height = bottom - y;
  if (canvas.width <= 0 || canvas.height <= 0) return undefined;
  context.drawImage(
    image,
    x,
    y,
    canvas.width,
    canvas.height,
    0,
    0,
    canvas.width,
    canvas.height,
  );
  return canvas.toDataURL();
}

function ScorePicture({
  slide,
  line,
}: {
  readonly slide: Slide;
  readonly line: number;
}): JSX.Element | null {
  const source =
    slide.background?.kind === 'media'
      ? mediaUrl(slide.background.media)
      : undefined;
  const rect = scoreBandRectOf(slide, line);
  const key = `${source}:${rect?.x}:${rect?.y}:${rect?.width}:${rect?.height}`;
  const [band, setBand] = useState<{
    readonly key: string;
    readonly url: string;
  }>();
  useEffect(() => {
    if (!source || !rect) return;
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      try {
        const url = cropScorePicture(image, rect);
        if (url !== undefined) setBand({key, url});
      } catch (error) {
        console.warn('Could not crop score lyric band', error);
      }
    };
    image.src = source;
    return () => {
      image.onload = null;
    };
  }, [source, rect, key]);
  return source ? (
    <img
      src={rect !== null && band?.key === key ? band.url : source}
      className={styles.picture}
      alt="악보"
    />
  ) : null;
}

function settle(
  deck: SlideDeck,
  slide: Slide,
  choice: {readonly index: number; readonly kind: 'keep' | 'replace'},
): void {
  if (deck.readOnly) return;
  deck.edit(slides =>
    changeSlides(slides, new Set([slide.id]), entry =>
      settleScoreLyricMark(entry, choice.index, choice.kind),
    ),
  );
}

/** Adds clickable warning underlines over the normal text editor. */
export function ScoreLyricMarks({
  deck,
  slide,
  box,
  alone,
  children,
  line,
}: {
  readonly deck: SlideDeck;
  readonly slide: Slide;
  readonly box: string;
  readonly alone: boolean;
  readonly children: ReactNode;
  readonly line?: number | undefined;
}): JSX.Element {
  const [index, setIndex] = useState<number | null>(null);
  const marks = useMemo(
    () => (box === '가사' ? scoreLyricMarks(slide) : []),
    [slide, box],
  );
  const mark = marks.find(entry => entry.index === index);
  const text = slide.texts['가사'] ?? '';
  if (box !== '가사' || slide.scoreReading === undefined) {
    return <>{children}</>;
  }
  const markLine =
    mark === undefined ? 0 : text.slice(0, mark.index).split('\n').length - 1;
  return (
    <>
      <div className={styles.field} data-alone={alone || undefined}>
        {children}
        {marks.length === 0 ? null : (
          <MarkOverlay slide={slide} line={line} onMark={setIndex} />
        )}
      </div>
      {mark === undefined ? null : (
        <Dialog
          title="가사 확인"
          size="l"
          onCancel={() => setIndex(null)}
          initialFocus="surface"
          primary={{
            label: mark.other || '삭제',
            disabled: deck.readOnly,
            onSelect: () => {
              settle(deck, slide, {index: mark.index, kind: 'replace'});
              setIndex(null);
            },
          }}
          secondary={[
            {
              label: text[mark.index] ?? '',
              disabled:
                deck.readOnly ||
                settleScoreLyricMark(slide, mark.index, 'keep') === slide,
              onSelect: () => {
                settle(deck, slide, {index: mark.index, kind: 'keep'});
                setIndex(null);
              },
            },
          ]}
        >
          <ScorePicture slide={slide} line={markLine} />
          <MarkedText slide={slide} onMark={setIndex} line={markLine} />
        </Dialog>
      )}
    </>
  );
}

function reviewLines(slides: readonly Slide[]) {
  return slides.flatMap(slide => {
    const text = slide.texts['가사'] ?? '';
    return [
      ...new Set(
        scoreLyricMarks(slide).map(
          mark => text.slice(0, mark.index).split('\n').length - 1,
        ),
      ),
    ].map(line => ({id: slide.id, line}));
  });
}

/** Opens the doubtful lines in slide and line order. */
export function ScoreReviewButton({
  deck,
}: {
  readonly deck: SlideDeck;
}): JSX.Element | null {
  const [queue, setQueue] = useState<ReturnType<typeof reviewLines>>([]);
  const [position, setPosition] = useState(0);
  const active = queue[position];
  const slide = deck.slides.find(entry => entry.id === active?.id);
  const pending = useMemo(() => reviewLines(deck.slides), [deck.slides]);
  if (!deck.slides.some(slide => slide.scoreReading !== undefined)) return null;
  const close = () => setQueue([]);
  const next = () =>
    position >= queue.length - 1 ? close() : setPosition(position + 1);
  const text = slide?.texts['가사'] ?? '';
  const lines = text.split('\n');
  return (
    <>
      <Button
        disabled={pending.length === 0}
        onClick={() => {
          setQueue(pending);
          setPosition(0);
        }}
      >
        가사 확인…
      </Button>
      {slide === undefined || active === undefined ? null : (
        <Dialog
          title="가사 확인"
          size="xl"
          onCancel={close}
          subtitle={{text: `${position + 1} / ${queue.length}`}}
          initialFocus="surface"
          primary={{
            label: '확인함',
            disabled: deck.readOnly,
            onSelect: () => {
              checked(deck, slide);
              const following = queue.findIndex(
                (entry, index) => index > position && entry.id !== slide.id,
              );
              if (following < 0) close();
              else setPosition(following);
            },
          }}
          secondary={[
            {
              label: '이전',
              disabled: position === 0,
              onSelect: () => setPosition(position - 1),
            },
            {
              label: '다음',
              disabled: position >= queue.length - 1,
              onSelect: next,
            },
          ]}
        >
          <ScorePicture slide={slide} line={active.line} />
          <ScoreLyricMarks
            key={`${slide.id}:${active.line}`}
            deck={deck}
            slide={slide}
            box="가사"
            alone={false}
            line={active.line}
          >
            <textarea
              className={classNames(field.textarea, styles.edit)}
              aria-label="가사"
              readOnly={deck.readOnly}
              maxLength={
                SLIDE_LIMITS.text -
                (text.length - (lines[active.line]?.length ?? 0))
              }
              value={lines[active.line] ?? ''}
              onChange={event => {
                const updated = event.currentTarget.value.replace(
                  /\r?\n/gu,
                  ' ',
                );
                writeLyrics(deck, slide, {
                  text: lines
                    .map((line, index) =>
                      index === active.line ? updated : line,
                    )
                    .join('\n'),
                  key: `text:${slide.id}:가사`,
                });
              }}
            />
          </ScoreLyricMarks>
        </Dialog>
      )}
    </>
  );
}
