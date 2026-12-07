import type {JSX} from 'react';
import {HYMNAL_NAMES} from '@core/hymns';
import {HYMN_COUNTS, type Hymn, type Hymnal} from '@core/schema/songs/hymn';
import {withTitleHymn} from '@core/slides';
import {NumberField} from '@renderer/ui/fields/NumberField';
import {PropertyGroup, PropertyRow} from '@renderer/ui/panels/PropertyRow';
import {SegmentedControl} from '@renderer/ui/choices/SegmentedControl';
import {focusSlides} from '../deckSelection';
import {changeSelected, type ChosenSlides} from './changeSelected';

const HYMNALS: ReadonlyArray<{
  readonly value: Hymnal | 'none';
  readonly label: string;
}> = [
  {value: 'none', label: '없음'},
  {value: 'new', label: HYMNAL_NAMES.new},
  {value: 'unified', label: HYMNAL_NAMES.unified},
];

/** Which hymn a slide is the title of; its theme writes the rest. */
export function HymnGroup({deck, chosen}: ChosenSlides): JSX.Element {
  const hymn = chosen[0]?.hymn;
  const set = (next: Hymn | undefined): void => {
    changeSelected(deck, slide => withTitleHymn(slide, next));
  };
  return (
    <PropertyGroup title="찬송가">
      <PropertyRow label="종류">
        {({controlId, labelId}) => (
          <SegmentedControl
            id={controlId}
            labelledBy={labelId}
            fill
            options={HYMNALS}
            value={hymn?.hymnal ?? 'none'}
            disabled={deck.readOnly}
            onChange={hymnal =>
              set(
                hymnal === 'none'
                  ? undefined
                  : {
                      hymnal,
                      number: Math.min(hymn?.number ?? 1, HYMN_COUNTS[hymnal]),
                    },
              )
            }
          />
        )}
      </PropertyRow>
      {hymn === undefined ? null : (
        <PropertyRow label="장 번호">
          {({controlId}) => (
            <NumberField
              id={controlId}
              value={hymn.number}
              min={1}
              max={HYMN_COUNTS[hymn.hymnal]}
              unit="장"
              updateOn="commit"
              onEscape={focusSlides}
              readOnly={deck.readOnly}
              onChange={number => set({...hymn, number})}
            />
          )}
        </PropertyRow>
      )}
    </PropertyGroup>
  );
}
