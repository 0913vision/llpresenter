import type {JSX} from 'react';
import {
  THEME_FILE_LIMITS,
  type ThemeTextElement,
} from '@core/schema/screens/theme';
import type {Slide, SlideBoxOverride} from '@core/schema/slides/slide';
import {BOLD_BOX_WEIGHT, boxOverrideOf, canAddBoxOverride} from '@core/slides';
import {NEWER_FILE_REASON} from '@renderer/platform/problemReasons';
import {Button} from '@renderer/ui/buttons/Button';
import {ToolbarButton} from '@renderer/ui/buttons/ToolbarButton';
import {SegmentedControl} from '@renderer/ui/choices/SegmentedControl';
import {NumberField} from '@renderer/ui/fields/NumberField';
import {ColorProperty} from '@renderer/ui/panels/ColorProperty';
import {
  PropertyControl,
  PropertyGroup,
  PropertyRow,
} from '@renderer/ui/panels/PropertyRow';
import {editSlideBox} from '../large/slideBoxSelection';
import {focusSlides} from '../deckSelection';
import type {SlideDeck} from '../slideDeck';
import {FitWarning} from './FitWarning';

/** The formatting for one box on the open slide. */
export function BoxLook({
  deck,
  slide,
  name,
  element,
  frameKey,
  fitSize,
}: {
  readonly deck: SlideDeck;
  readonly slide: Slide;
  readonly name: string;
  readonly element: ThemeTextElement;
  readonly frameKey: string | undefined;
  readonly fitSize: number | undefined;
}): JSX.Element {
  const reason = deck.readOnly
    ? NEWER_FILE_REASON
    : !canAddBoxOverride(slide, name)
      ? '이 슬라이드에서 수정할 수 있는 글상자 수에 도달했습니다.'
      : undefined;
  const disabled = reason !== undefined;
  const {style} = element;
  const hasOverride =
    boxOverrideOf(slide, name) !== undefined ||
    (frameKey !== undefined && slide.elementFrames?.[frameKey] !== undefined);
  const change = (value: SlideBoxOverride | null): void =>
    editSlideBox(deck, {slideId: slide.id, name, frameKey}, value);
  return (
    <PropertyGroup title={name}>
      <PropertyRow label="굵게">
        {({controlId}) => (
          <ToolbarButton
            id={controlId}
            compact
            icon="textaa"
            label="굵게"
            pressed={style.weight >= BOLD_BOX_WEIGHT}
            disabled={disabled}
            title={reason}
            onPressedChange={bold => change({bold})}
          />
        )}
      </PropertyRow>
      <ColorProperty
        label="글꼴 색"
        value={style.color}
        reason={reason}
        returnFocus={focusSlides}
        commit={color => change({color})}
      />
      <PropertyRow label="크기">
        {({controlId}) => (
          <NumberField
            id={controlId}
            value={style.size}
            {...THEME_FILE_LIMITS.fontSize}
            updateOn="commit"
            onEscape={focusSlides}
            readOnly={disabled}
            title={reason}
            onChange={size => change({size})}
          />
        )}
      </PropertyRow>
      {fitSize === undefined ? null : <FitWarning size={fitSize} />}
      <PropertyRow label="맞춤">
        {({controlId, labelId}) => (
          <SegmentedControl
            id={controlId}
            labelledBy={labelId}
            fill
            value={style.align}
            disabled={disabled}
            title={reason}
            options={[
              {value: 'left', label: '왼쪽 맞춤', icon: 'aleft'},
              {value: 'center', label: '가운데 맞춤', icon: 'acenter'},
              {value: 'right', label: '오른쪽 맞춤', icon: 'aright'},
            ]}
            onChange={align => change({align})}
          />
        )}
      </PropertyRow>
      <PropertyControl>
        <Button
          variant="secondary"
          disabled={deck.readOnly || !hasOverride}
          onClick={() => change(null)}
        >
          테마대로 되돌리기
        </Button>
      </PropertyControl>
    </PropertyGroup>
  );
}
