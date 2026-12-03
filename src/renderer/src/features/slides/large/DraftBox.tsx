import {
  useLayoutEffect,
  useRef,
  useState,
  type JSX,
  type PointerEvent,
  type RefObject,
} from 'react';
import {DraftFormatting} from './DraftFormatting';
import {useDraftBox} from './draftBoxState';
import {pictureBoxNode} from './pictureBoxes';
import styles from './DraftBox.module.css';

interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
}
interface Gesture {
  x: number;
  y: number;
  frame: Frame;
  handle: string;
}

export function DraftBox({
  host,
  id,
  variant,
  initial,
  onEdit,
}: {
  readonly host: RefObject<HTMLDivElement | null>;
  readonly id: string;
  readonly variant: string;
  readonly initial: Frame;
  readonly onEdit: () => void;
}): JSX.Element | null {
  const [frame, setFrame] = useState<Frame>(initial);
  const {bold, color, size, align} = useDraftBox();
  const original = useRef<Frame>(initial);
  const gesture = useRef<Gesture | null>(null);
  useLayoutEffect(() => {
    const ground = host.current;
    const node = ground === null ? undefined : pictureBoxNode(ground, id);
    if (ground === null || node === undefined) return;
    const prior = node.getAttribute('style');
    return () => {
      if (prior === null) node.removeAttribute('style');
      else node.setAttribute('style', prior);
    };
  }, [host, id]);
  useLayoutEffect(() => {
    const ground = host.current;
    const initial = original.current;
    const node = ground === null ? undefined : pictureBoxNode(ground, id);
    if (node === undefined) return;
    const scale =
      (node.parentElement?.getBoundingClientRect().width ?? 0) / 1920 || 1;
    node.style.translate = `${(frame.x - initial.x) / scale}px ${(frame.y - initial.y) / scale}px`;
    node.style.width = `${frame.width / scale}px`;
    node.style.height = `${frame.height / scale}px`;
    node.style.fontWeight = bold ? 'bold' : '';
    node.style.color = color;
    node.style.textAlign = align;
    node.style.fontSize = `${size}px`;
  }, [host, id, frame, bold, color, align, size]);
  function start(event: PointerEvent<HTMLDivElement>, handle: string): void {
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = {x: event.clientX, y: event.clientY, frame, handle};
  }
  function move(event: PointerEvent<HTMLDivElement>): void {
    const drag = gesture.current;
    if (drag === null) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (drag.handle === 'move') {
      setFrame({...drag.frame, x: drag.frame.x + dx, y: drag.frame.y + dy});
      return;
    }
    const west = drag.handle.includes('w');
    const north = drag.handle.includes('n');
    const width = Math.max(
      40,
      drag.frame.width + (west ? -dx : drag.handle.includes('e') ? dx : 0),
    );
    const height = Math.max(
      24,
      drag.frame.height + (north ? -dy : drag.handle.includes('s') ? dy : 0),
    );
    setFrame({
      x: drag.frame.x + (west ? drag.frame.width - width : 0),
      y: drag.frame.y + (north ? drag.frame.height - height : 0),
      width,
      height,
    });
  }
  return (
    <>
      <div
        className={styles.selection}
        style={{
          left: frame.x,
          top: frame.y,
          width: frame.width,
          height: frame.height,
        }}
        onClick={event => event.stopPropagation()}
        onDoubleClick={event => {
          event.stopPropagation();
          onEdit();
        }}
        onPointerDown={event => start(event, 'move')}
        onPointerMove={move}
        onPointerUp={() => {
          gesture.current = null;
        }}
      >
        {['nw', 'n', 'ne', 'w', 'e', 'sw', 's', 'se'].map(handle => (
          <div
            key={handle}
            className={`${styles.handle} ${styles[handle]}`}
            onPointerDown={event => start(event, handle)}
            onPointerMove={move}
            onPointerUp={event => {
              event.stopPropagation();
              gesture.current = null;
            }}
          />
        ))}
        {variant !== 'panel' ? (
          <div
            className={styles.floating}
            onPointerDown={event => event.stopPropagation()}
            onClick={event => event.stopPropagation()}
          >
            <DraftFormatting scope="이 슬라이드만" />
          </div>
        ) : null}
      </div>
    </>
  );
}
