import {
  useRef,
  useState,
  useEffect,
  type CSSProperties,
  type JSX,
  type MouseEvent,
  type ReactNode,
} from 'react';
import type {ShowTile} from '@core/schema/services/showService';
import {SLIDE_LIMITS} from '@core/schema/slides/slide';
import {
  changeSlides,
  ownText,
  takesManyRows,
  withTypedText,
} from '@core/slides';
import {themeOfSlide} from '@core/theme';
import {useThemes} from '@renderer/platform/documents/themes';
import {
  tileDrawing,
  type TileDrawingOptions,
} from '@renderer/pictures/slideDrawing';
import type {SlideDeck} from './slideDeck';
import {draftBox} from './draftBox';

declare const LLP_DRAFT_EDIT: string;
export const draftEdit =
  typeof LLP_DRAFT_EDIT === 'undefined' ? '' : LLP_DRAFT_EDIT;

interface EditBox {
  readonly name: string;
  readonly style: CSSProperties;
  readonly node: HTMLElement;
}

function setVisibility(node: HTMLElement, visible: boolean): void {
  node.style.visibility = visible ? '' : 'hidden';
}

export function DraftPicture({
  deck,
  tile,
  tiles,
  children,
  ...options
}: TileDrawingOptions & {
  readonly deck: SlideDeck;
  readonly tile: ShowTile;
  readonly tiles: readonly ShowTile[];
  readonly children: ReactNode;
}): JSX.Element {
  const host = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<EditBox | null>(null);
  useEffect(() => {
    if (box === null) return undefined;
    setVisibility(box.node, false);
    return () => {
      setVisibility(box.node, true);
    };
  }, [box]);
  const themes = useThemes(view => view.themes);
  const screens = useThemes(view => view.screens);
  const theme = themeOfSlide(themes, tile.slide);
  const drawing = tileDrawing(
    tile,
    {themes, screens},
    {...options, tiles},
  ).drawing;
  function open(event: MouseEvent<HTMLDivElement>): void {
    if (deck.readOnly || host.current === null || drawing === null) return;
    const root = host.current.getBoundingClientRect();
    for (const element of drawing.screen.elements) {
      if (element.kind !== 'text') continue;
      const name = draftBox(element, theme);
      if (name === undefined) continue;
      const node = [
        ...host.current.querySelectorAll<HTMLElement>('[data-theme-element]'),
      ].find(entry => entry.dataset['themeElement'] === element.id);
      if (node === undefined || node.hidden) continue;
      const rect = node.getBoundingClientRect();
      if (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      ) {
        continue;
      }
      const computed = getComputedStyle(node);
      const scale = rect.width / node.offsetWidth;
      setBox({
        name,
        node,
        style: {
          position: 'absolute',
          left: rect.left - root.left,
          top: rect.top - root.top,
          width: rect.width,
          height: Math.max(rect.height, 28),
          fontFamily: computed.fontFamily,
          fontWeight: computed.fontWeight,
          fontSize: parseFloat(computed.fontSize) * scale,
          lineHeight:
            computed.lineHeight === 'normal'
              ? 'normal'
              : `${parseFloat(computed.lineHeight) * scale}px`,
          letterSpacing:
            computed.letterSpacing === 'normal'
              ? 'normal'
              : `${parseFloat(computed.letterSpacing) * scale}px`,
          textAlign: element.style.align,
          color: computed.color,
          textShadow: computed.textShadow,
          background: 'transparent',
          padding: 0,
          border: 0,
          outline: '2px solid #3d8bf0',
          resize: 'none',
          overflow: 'hidden',
        },
      });
      return;
    }
  }
  return (
    <div
      ref={host}
      style={{position: 'relative', width: '100%', height: '100%'}}
      onDoubleClick={open}
    >
      {children}
      {box === null ? null : (
        <textarea
          autoFocus
          aria-label={box.name}
          spellCheck={false}
          maxLength={SLIDE_LIMITS.text}
          value={ownText(tile.slide, box.name)}
          style={box.style}
          onBlur={() => setBox(null)}
          onKeyDown={event => {
            if (event.key === 'Escape') {
              event.stopPropagation();
              event.preventDefault();
              setBox(null);
            }
            if (event.key === 'Enter' && !takesManyRows(theme, box.name)) {
              event.preventDefault();
            }
          }}
          onChange={event => {
            const text = event.currentTarget.value;
            deck.edit(
              slides =>
                changeSlides(slides, new Set([tile.slide.id]), slide =>
                  withTypedText(theme, slide, {box: box.name, text}),
                ),
              `text:${tile.slide.id}:${box.name}`,
            );
          }}
        />
      )}
    </div>
  );
}
