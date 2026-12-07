import {useId, useState, type JSX} from 'react';
import {HYMNAL_NAMES, hymnTitle} from '@core/hymns';
import type {Hymn, Hymnal} from '@core/schema/songs/hymn';
import {SegmentedControl} from '@renderer/ui/choices/SegmentedControl';
import {TextField} from '@renderer/ui/fields/TextField';
import {
  Properties,
  PropertyRow,
  PropertyValue,
} from '@renderer/ui/panels/PropertyRow';
import {Dialog} from '@renderer/ui/popups/Dialog';
import styles from './NewHymnDialog.module.css';

const HYMNALS = [
  {value: 'new', label: HYMNAL_NAMES.new},
  {value: 'unified', label: HYMNAL_NAMES.unified},
] as const;

/** Chooses a hymn by edition and chapter before opening its song draft. */
export function NewHymnDialog({
  onCancel,
  onCreate,
}: {
  readonly onCancel: () => void;
  readonly onCreate: (hymn: Hymn) => void;
}): JSX.Element {
  const [hymnal, setHymnal] = useState<Hymnal>('new');
  const [digits, setDigits] = useState('');
  const reasonId = useId();
  const hymn = {hymnal, number: Number(digits)};
  const title = /^\d{1,3}$/u.test(digits) ? hymnTitle(hymn) : '';
  const invalid = digits !== '' && title === '';

  return (
    <Dialog
      title="새 찬송가"
      size="s"
      onCancel={onCancel}
      primary={{
        label: '만들기',
        disabled: title === '',
        onSelect: () => {
          if (title !== '') onCreate(hymn);
        },
      }}
    >
      <Properties>
        <PropertyRow label="종류">
          {({controlId, labelId}) => (
            <SegmentedControl
              id={controlId}
              labelledBy={labelId}
              options={HYMNALS}
              value={hymnal}
              onChange={setHymnal}
              fill
            />
          )}
        </PropertyRow>
        <PropertyRow label="장 번호" alignTop>
          {({controlId}) => (
            <span className={styles.numberGroup}>
              <span className={styles.numberRow}>
                <TextField
                  id={controlId}
                  className={styles.number}
                  value={digits}
                  onChange={setDigits}
                  inputMode="numeric"
                  invalid={invalid}
                  aria-describedby={invalid ? reasonId : undefined}
                />
                <span>장</span>
              </span>
              {invalid ? (
                <span id={reasonId} className={styles.reason} role="alert">
                  없는 장 번호입니다.
                </span>
              ) : null}
            </span>
          )}
        </PropertyRow>
        <PropertyValue label="제목" value={title} />
      </Properties>
    </Dialog>
  );
}
