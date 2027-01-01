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
  passageVerseKey,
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

/** The verse slides of the passages a sermon had added to its own. */
function addedPassageSlides(
  slides: readonly Slide[],
  original: BibleLookupPassage | null,
): ReadonlySet<Slide['id']> {
  if (original === null) return new Set();
  const own = new Set(
    versesOfPassage(original).map(({reference}) => passageVerseKey(reference)),
  );
  return new Set(
    slides
      .filter(
        slide =>
          slide.verse !== undefined && !own.has(passageVerseKey(slide.verse)),
      )
      .map(slide => slide.id),
  );
}

/** Replaces the item's own passage and leaves the added passages in place. */
function replaceOwnPassage(
  slides: readonly Slide[],
  passage: readonly Slide[],
  {
    keep,
    added,
  }: {
    readonly keep: readonly Slide[];
    readonly added: ReadonlySet<Slide['id']>;
  },
): readonly Slide[] {
  const verses = new Map(slides.map(slide => [slide.id, slide.verse]));
  const masked = slides.map(slide => {
    if (!added.has(slide.id)) return slide;
    const {verse: _verse, ...ordinary} = slide;
    return ordinary;
  });
  return replacePassage(masked, passage, keep).map(slide => {
    const verse = added.has(slide.id) ? verses.get(slide.id) : undefined;
    return verse === undefined ? slide : {...slide, verse};
  });
}

async function changePassage(
  item: PassageItem,
  {
    passage,
    keep,
    added,
  }: {
    passage: BibleLookupPassage;
    keep: readonly Slide[];
    added: ReadonlySet<Slide['id']>;
  },
  report: Report,
): Promise<void> {
  const api = window.llp;
  if (api === undefined) return;
  const slides = await makePassageSlides(api, passage, {
    settings: item.passage,
    before: item.slides.filter(slide => !added.has(slide.id)),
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
            slides: replaceOwnPassage(current.slides, slides, {keep, added}),
          }
        : null,
    ),
    report,
  );
}

/**
 * Adds another passage to a sermon: its slides follow the last verse the
 * sermon shows, and each keeps its own address.
 */
async function addPassage(
  item: ServiceItemOf<'sermon'>,
  passage: BibleLookupPassage,
  report: Report,
): Promise<void> {
  const api = window.llp;
  if (api === undefined) return;
  const made = await makePassageSlides(api, passage, {
    settings: item.passage,
    ownAddress: true,
  });
  if (made === null) return;
  const address = item.passage.translationName ? undefined : passage.displayRef;
  const slides =
    address === undefined
      ? made
      : made.map(slide => ({
          ...slide,
          texts: {...slide.texts, 주소: address},
        }));
  runEdit(
    editItem(item.id, current => {
      if (!isItemOfKind(current, 'sermon')) return null;
      const last = current.slides.findLastIndex(
        slide => slide.verse !== undefined,
      );
      const at = last < 0 ? Math.max(0, current.slides.length - 1) : last + 1;
      return {
        ...current,
        slides: [
          ...current.slides.slice(0, at),
          ...slides,
          ...current.slides.slice(at),
        ],
      };
    }),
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
  const [adding, setAdding] = useState(false);
  const [pending, setPending] = useState<{
    passage: BibleLookupPassage;
    edits: readonly Slide[];
    added: ReadonlySet<Slide['id']>;
  } | null>(null);
  const request = useRef(0);
  const close = (): void => {
    request.current += 1;
    setPending(null);
    setChoosing(false);
  };
  const apply = (
    passage: BibleLookupPassage,
    keep: readonly Slide[],
    added: ReadonlySet<Slide['id']>,
  ): void => {
    close();
    changePassage(item, {passage, keep, added}, report).catch(
      (error: unknown) => {
        console.error('Could not change a passage', error);
        report(
          warningNotice('bible-passage', '성경 구절을 변경할 수 없습니다.'),
        );
      },
    );
  };
  const choose = (passage: BibleLookupPassage): void => {
    const current = ++request.current;
    passageText(item.passage).then(
      original => {
        if (current !== request.current) return;
        const added =
          item.kind === 'sermon'
            ? addedPassageSlides(item.slides, original)
            : new Set<Slide['id']>();
        const edits = departingEdits(
          item.slides.filter(slide => !added.has(slide.id)),
          original === null ? [] : versesOfPassage(original),
          versesOfPassage(passage),
        );
        if (edits.length === 0) apply(passage, [], added);
        else setPending({passage, edits, added});
      },
      (error: unknown) => {
        if (current !== request.current) return;
        console.error('Could not read the original passage', error);
        report(
          warningNotice('bible-passage', '성경 구절을 변경할 수 없습니다.'),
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
      {item.kind === 'sermon' ? (
        <Button disabled={deck.readOnly} onClick={() => setAdding(true)}>
          본문 추가…
        </Button>
      ) : null}
      {split.dialog}
      {adding && item.kind === 'sermon' && window.llp !== undefined ? (
        <BiblePassageDialog
          api={window.llp.bible}
          translation={item.passage.translation}
          action="추가"
          onChoose={passage => {
            setAdding(false);
            addPassage(item, passage, report).catch((error: unknown) => {
              console.error('Could not add a passage', error);
              report(
                warningNotice('bible-passage', '본문을 추가할 수 없습니다.'),
              );
            });
          }}
          onClose={() => setAdding(false)}
        />
      ) : null}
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
          title={`직접 고친 슬라이드 ${pending.edits.length}장을 삭제하시겠습니까?`}
          onCancel={() => setPending(null)}
          actions={[
            {
              label: '남기기',
              onSelect: () =>
                apply(pending.passage, pending.edits, pending.added),
            },
            {
              label: '삭제',
              primary: true,
              onSelect: () => apply(pending.passage, [], pending.added),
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
