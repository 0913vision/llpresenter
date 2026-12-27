import type {SongId} from '@core/schema/common/ids';
import {useMemo, useRef, useState, type JSX} from 'react';
import {displayReference} from '@core/bible';
import type {BibleLookupPassage} from '@core/schema/bible/bibleLookup';
import {isItemOfKind, type ServiceItemOf} from '@core/schema/services/service';
import {
  withLiturgyTranslation,
  replacePassage,
  departingEdits,
  versesOfPassage,
} from '@core/slides';
import type {Slide} from '@core/schema/slides/slide';
import {passageText} from '@renderer/features/bible/passageText';
import {AlertDialog} from '@renderer/ui/popups/AlertDialog';
import {BiblePassageDialog} from '@renderer/features/bible/finder/BiblePassageDialog';
import {makePassageSlides} from '@renderer/features/bible/makePassageSlides';
import {useVerseSplit} from '@renderer/features/bible/split/useVerseSplit';
import {type SlideDeck} from '@renderer/features/slides/slideDeck';
import {runEdit, type Report} from '@renderer/session/service/serviceEdit';
import {slideMaking} from '@renderer/platform/documents/themes';
import {editItem} from '@renderer/session/service/openService';
import {Button} from '@renderer/ui/buttons/Button';
import {warningNotice} from '@renderer/ui/popups/notices';
import {SelectMenu} from '@renderer/ui/choices/SelectMenu';
import {useServiceSongMenu} from '../order/menu/useServiceSongMenu';
import {useShow} from '@renderer/session/show/showStore';

/**
 * Saves the slides of a song item as the song of the library, and opens that
 * song in 라이브러리 (from 준비 straight to the song).
 */
function SongTools({
  item,
  report,
  onShowInLibrary,
}: {
  readonly item: ServiceItemOf<'song'>;
  readonly report: Report;
  readonly onShowInLibrary: ((songId: SongId) => void) | undefined;
}): JSX.Element {
  const serviceId = useShow(view => view.serviceId);
  const target = useMemo(
    () => ({id: item.id, serviceId}),
    [item.id, serviceId],
  );
  const menu = useServiceSongMenu(target, report);
  return (
    <>
      <Button
        disabled={menu.reason !== undefined || menu.locked}
        title={menu.reason}
        onClick={menu.save}
      >
        라이브러리에 저장…
      </Button>
      {onShowInLibrary === undefined ? null : (
        <Button
          disabled={menu.reason !== undefined}
          title={menu.reason}
          onClick={() => onShowInLibrary(item.song)}
        >
          라이브러리에서 보기
        </Button>
      )}
      {menu.dialog}
    </>
  );
}

type PassageItem = ServiceItemOf<'bible'> | ServiceItemOf<'sermon'>;

async function changePassage(
  item: PassageItem,
  {passage, keep}: {passage: BibleLookupPassage; keep: readonly Slide[]},
  report: Report,
): Promise<void> {
  const api = window.llp;
  if (api === undefined) return;
  const slides = await makePassageSlides(api, passage, {
    settings: item.passage,
    before: item.slides,
  });
  if (slides === null) return;
  const {ref, translation} = passage;
  runEdit(
    editItem(item.id, current =>
      isItemOfKind(current, 'bible') || isItemOfKind(current, 'sermon')
        ? {
            ...current,
            name:
              current.kind === 'bible' ? displayReference(ref) : current.name,
            passage: {...current.passage, ref, translation},
            slides: replacePassage(current.slides, slides, keep),
          }
        : null,
    ),
    report,
  );
}

/** Changes the passage of an item, and cuts its verses. */
function PassageTools({
  deck,
  item,
  report,
}: {
  readonly deck: SlideDeck;
  readonly item: PassageItem;
  readonly report: Report;
}): JSX.Element {
  const split = useVerseSplit(deck, report);
  const [choosing, setChoosing] = useState(false);
  const [pending, setPending] = useState<{
    passage: BibleLookupPassage;
    edits: readonly Slide[];
  } | null>(null);
  const request = useRef(0);
  const close = (): void => {
    request.current += 1;
    setPending(null);
    setChoosing(false);
  };
  const apply = (passage: BibleLookupPassage, keep: readonly Slide[]): void => {
    close();
    changePassage(item, {passage, keep}, report).catch((error: unknown) => {
      console.error('Could not change a passage', error);
      report(
        warningNotice('bible-passage', '성경 구절을 변경하지 못했습니다.'),
      );
    });
  };
  const choose = (passage: BibleLookupPassage): void => {
    const current = ++request.current;
    passageText(item.passage).then(
      original => {
        if (current !== request.current) return;
        const edits = departingEdits(
          item.slides,
          original === null ? [] : versesOfPassage(original),
          versesOfPassage(passage),
        );
        if (edits.length === 0) apply(passage, []);
        else setPending({passage, edits});
      },
      (error: unknown) => {
        if (current !== request.current) return;
        console.error('Could not read the original passage', error);
        report(
          warningNotice('bible-passage', '성경 구절을 변경하지 못했습니다.'),
        );
      },
    );
  };
  return (
    <>
      <Button
        disabled={split.reason !== undefined}
        title={split.reason}
        onClick={split.open}
      >
        절 나누기
      </Button>
      <Button disabled={deck.readOnly} onClick={() => setChoosing(true)}>
        본문 변경…
      </Button>
      {split.dialog}
      {choosing && window.llp !== undefined ? (
        <BiblePassageDialog
          api={window.llp.bible}
          initialRef={item.passage.ref}
          translation={item.passage.translation}
          action="변경"
          onChoose={choose}
          onClose={close}
        />
      ) : null}
      {pending === null ? null : (
        <AlertDialog
          icon="warning"
          title={`직접 고친 슬라이드 ${pending.edits.length}장이 있습니다.`}
          meta={['본문을 바꾸면 함께 지워집니다.']}
          onCancel={() => setPending(null)}
          actions={[
            {
              label: '남기기',
              onSelect: () => apply(pending.passage, pending.edits),
            },
            {
              label: '지우기',
              primary: true,
              onSelect: () => apply(pending.passage, []),
            },
          ]}
        />
      )}
    </>
  );
}

/**
 * The choice of the version of the text of a 예식문 item; `disabled` shows it
 * without letting it change.
 */
export function LiturgyVersion({
  item,
  disabled,
  report,
}: {
  readonly item: ServiceItemOf<'liturgy'>;
  readonly disabled: boolean;
  readonly report: Report;
}): JSX.Element {
  return (
    <SelectMenu
      aria-label="예식문 버전"
      value={item.translation}
      disabled={disabled}
      options={[
        {value: 'new', label: '새 번역'},
        {value: 'old', label: '옛 번역'},
      ]}
      onChange={translation =>
        runEdit(
          editItem(item.id, current =>
            isItemOfKind(current, 'liturgy')
              ? withLiturgyTranslation(slideMaking(), current, translation)
              : null,
          ),
          report,
        )
      }
    />
  );
}

/** The commands a kind of item has beside the ones of its slides. */
export function ItemTools({
  deck,
  report,
  onShowInLibrary,
}: {
  readonly deck: SlideDeck;
  readonly report: Report;
  readonly onShowInLibrary?: ((songId: SongId) => void) | undefined;
}): JSX.Element | null {
  const {item} = deck;
  switch (item?.kind) {
    case 'song':
      return (
        <SongTools
          item={item}
          report={report}
          onShowInLibrary={onShowInLibrary}
        />
      );
    case 'bible':
    case 'sermon':
      return <PassageTools deck={deck} item={item} report={report} />;
    case 'liturgy':
      return (
        <LiturgyVersion item={item} disabled={deck.readOnly} report={report} />
      );
    case 'notice':
    case 'blank':
    case 'media':
    case undefined:
      return null;
  }
}
