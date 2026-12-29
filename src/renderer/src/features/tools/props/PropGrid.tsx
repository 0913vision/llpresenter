import type {Timer} from '@core/schema/tools/timers';
import {TIMER_TOKEN} from '@renderer/rendering/timerTokens';
import {PropText} from './PropText';
import {useHistoryRows} from '@renderer/platform/undo/listHistory';
import {toggleProp} from '../toolCommands';
import {useWindowShortcuts} from '@renderer/platform/shortcuts/windowShortcuts';
import {useState, type JSX} from 'react';
import {mediaUrl} from '@contracts/ipc/mediaUrls';
import type {MediaItem} from '@core/schema/media/mediaList';
import type {Prop} from '@core/schema/tools/props';
import {MISSING_MEDIA_TIP} from '@renderer/platform/problemReasons';
import type {Screen} from '@core/schema/screens/screens';
import {useLive} from '@renderer/session/live';
import {MediaTile} from '@renderer/ui/tiles/MediaTile';
import {TileList, gridMoves} from '@renderer/ui/lists/TileList';
import styles from './PropGrid.module.css';
import type {MenuAnchor} from '@renderer/ui/menus/menuModel';
import {useMedia} from '@renderer/platform/documents/media';

/** The 그래픽 as tiles; `onMenu` opens the menu of one. */
export function PropGrid({
  props,
  nameEditor,
  timers = [],
  screens,
  media,
  history,
  root,
  onMenu,
}: {
  readonly history?:
    import('@renderer/platform/undo/undoTimeline').UndoOwner | null;
  readonly root?: import('react').RefObject<HTMLElement | null>;
  readonly timers?: readonly Timer[];
  readonly nameEditor?: (prop: Prop) => import('react').ReactNode;
  readonly props: readonly Prop[];
  readonly screens: readonly Screen[];
  /**
   * The media list; a 그래픽 whose image is not in it, or whose file is
   * missing, cannot be shown.
   */
  readonly media?: readonly MediaItem[] | undefined;
  readonly onMenu?:
    | ((
        prop: Prop,
        anchor: MenuAnchor,
        action: {activate: () => void; reason: string | undefined},
      ) => void)
    | undefined;
}): JSX.Element {
  const [selected, setSelected] = useState<string | null>(null);
  useHistoryRows(history ?? null, {
    rows: props,
    selected,
    select: setSelected,
    root,
  });
  const layer = useLive(view => view.state?.layers.prop);
  const isOn = (prop: Prop): boolean =>
    layer?.items
      ? layer.items.some(item => item.propId === prop.id)
      : layer?.propId === prop.id;
  const missing = useMedia(view => view.missing);
  const imageGone = (prop: Prop): boolean => {
    const {content} = prop;
    return (
      content.kind === 'image' &&
      ((media !== undefined &&
        !media.some(item => item.id === content.media)) ||
        missing?.has(content.media) === true)
    );
  };
  const toggle = (prop: Prop): void => {
    if (imageGone(prop) && !isOn(prop)) return;
    toggleProp(prop.id);
  };
  useWindowShortcuts(
    props.map(prop => ({id: `prop.${prop.id}`, run: () => toggle(prop)})),
  );
  return (
    <TileList
      label="그래픽"
      className={styles.grid}
      workspace="show"
      moves={gridMoves}
      columns="auto"
      arrowsMove="focus"
      spaceKey="press"
      selected={props.findIndex(prop => prop.id === selected)}
      onMenu={(index, anchor) => {
        const prop = props[index];
        if (prop) {
          setSelected(prop.id);
          onMenu?.(prop, anchor, {
            activate: () => toggle(prop),
            reason:
              imageGone(prop) && !isOn(prop) ? MISSING_MEDIA_TIP : undefined,
          });
        }
      }}
      onActivate={index => {
        const prop = props[index];
        if (prop) toggle(prop);
      }}
    >
      {props.map(prop => {
        const targets = prop.targets
          .map(id => screens.find(screen => screen.id === id)?.name)
          .filter((name): name is string => Boolean(name));
        const title = prop.name || '이름 없음';
        const name =
          targets.length === 0 ? title : `${title} (${targets.join(', ')})`;
        return (
          <MediaTile
            key={prop.id}
            name={name}
            nameEditor={nameEditor?.(prop)}
            picture={
              prop.content.kind === 'image' ? (
                mediaUrl(prop.content.media)
              ) : (
                <span className={styles.text}>
                  {window.llp === undefined ? (
                    prop.content.text.replace(TIMER_TOKEN, '')
                  ) : (
                    <PropText
                      text={prop.content.text}
                      timers={timers}
                      api={window.llp}
                    />
                  )}
                </span>
              )
            }
            live={isOn(prop)}
            missingReason={imageGone(prop) ? MISSING_MEDIA_TIP : undefined}
          />
        );
      })}
    </TileList>
  );
}
