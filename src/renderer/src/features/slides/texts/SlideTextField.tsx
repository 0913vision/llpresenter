import {useId, type JSX} from 'react';
import {canTypeInBox, fillsItself} from '@core/slides';
import {Icon} from '@renderer/ui/Icon';
import {SlideTextArea, type SlideBox} from './SlideTextArea';
import {ScoreLyricMarks} from './ScoreLyricReview';
import styles from './SlideTextField.module.css';

/** A box of a slide with its name above its text. */
export function SlideTextField({
  alone = false,
  inList = false,
  note,
  ...place
}: SlideBox & {
  /** The only field of its slide, so its name says nothing. */
  readonly alone?: boolean;
  readonly inList?: boolean;
  /** Why the text does not show. */
  readonly note?: string | undefined;
}): JSX.Element {
  const id = useId();
  const {box, theme} = place;
  const filled = fillsItself(theme, box);
  return (
    <div
      className={styles.field}
      data-alone={(alone && inList && !filled) || undefined}
    >
      {alone && !filled ? null : (
        <span className={styles.name}>
          <label htmlFor={id}>{box}</label>
        </span>
      )}
      <ScoreLyricMarks
        deck={place.deck}
        slide={place.tile.slide}
        box={box}
        alone={alone && inList && !filled}
      >
        <SlideTextArea
          {...place}
          id={id}
          label={alone && !filled ? box : undefined}
          inList={inList}
          locked={
            !canTypeInBox(theme, box, {
              slide: place.tile.slide,
              readOnly: place.deck.readOnly,
              unlocked: !inList,
            })
          }
        />
      </ScoreLyricMarks>

      {note === undefined ? null : (
        <span className={styles.note}>
          <Icon name="warning" size={14} />
          {note}
        </span>
      )}
    </div>
  );
}
