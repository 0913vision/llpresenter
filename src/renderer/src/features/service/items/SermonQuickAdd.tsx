import {useEffect, useRef, useState, type JSX} from 'react';
import type {BibleLookupPassage} from '@core/schema/bible/bibleLookup';
import {SLIDE_LIMITS} from '@core/schema/slides/slide';
import {BiblePassageDialog} from '@renderer/features/bible/finder/BiblePassageDialog';
import {PassageHeaderField} from '@renderer/features/bible/finder/PassageHeaderField';
import styles from '@renderer/features/bible/reference/BibleReference.module.css';
import {classNames} from '@renderer/ui/classNames';
import {Checkbox} from '@renderer/ui/choices/Checkbox';
import type {PassageDefaults} from './passageItems';
import {useBibleDefaults} from './useBibleDefaults';

/**
 * Asks for the title of a sermon and its passage. The title is one line;
 * its line breaks are put in later on its 설교 제목 슬라이드 in 준비. With 본문 더
 * 넣기 on, a chosen passage is kept and the dialog starts again for the next
 * one, with typing going on in 책.
 */
export function SermonQuickAdd({
  onInsert,
  onClose,
}: {
  readonly onInsert: (
    title: string,
    passages: readonly BibleLookupPassage[],
    defaults: PassageDefaults,
  ) => void;
  readonly onClose: () => void;
}): JSX.Element | null {
  const defaults = useBibleDefaults();
  const [title, setTitle] = useState('');
  const [chosen, setChosen] = useState<readonly BibleLookupPassage[]>([]);
  const [more, setMore] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (chosen.length === 0) return;
    row.current
      ?.closest('[role="dialog"]')
      ?.querySelector<HTMLInputElement>('input[aria-label="책"]')
      ?.focus();
  }, [chosen.length]);
  if (window.llp === undefined) return null;
  return (
    <BiblePassageDialog
      key={chosen.length}
      api={window.llp.bible}
      name="설교"
      action={more ? '다음 본문' : '추가'}
      translation={defaults?.translation}
      disabled={title.trim() === '' || defaults === null}
      onClose={onClose}
      onChoose={passage => {
        if (defaults === null || title.trim() === '') return;
        if (more) {
          setChosen([...chosen, passage]);
          setMore(false);
        } else onInsert(title.trim(), [...chosen, passage], defaults);
      }}
    >
      <PassageHeaderField
        icon="mic"
        label="설교 제목"
        value={title}
        maxLength={SLIDE_LIMITS.text}
        onChange={setTitle}
      />
      <div
        ref={row}
        className={classNames(styles.headerRow, styles.headerMore)}
      >
        <label>
          <Checkbox
            aria-label="본문 더 넣기"
            checked={more}
            onChange={setMore}
          />
          본문 더 넣기
        </label>
        {chosen.length === 0 ? null : (
          <span>{chosen.map(passage => passage.displayRef).join(', ')}</span>
        )}
      </div>
    </BiblePassageDialog>
  );
}
