import {parseReference} from '@core/bible';
import {isItemOfKind, type Service} from '@core/schema/services/service';
import type {Themes} from '@core/schema/screens/themes';
import {itemTitle} from '@core/slides';
import {themeOf} from '@core/theme';
import {
  worshipSections,
  type Passage,
  type WorshipSnapshot,
} from '@core/youtube';
import {useThemes} from '@renderer/platform/documents/themes';

/** Reads the broadcast variables present in the open service. */
export function worshipSnapshot(
  service: Service,
  now: Date,
  themes: Themes | null = useThemes.getState().themes,
): WorshipSnapshot {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const passages: Passage[] = [];
  let sermonTitle: string | undefined;
  for (const item of service.order) {
    if (sermonTitle === undefined && isItemOfKind(item, 'sermon')) {
      sermonTitle = itemTitle(item) || undefined;
    }
    if (!isItemOfKind(item, 'bible') && !isItemOfKind(item, 'sermon')) continue;
    const result = parseReference(item.passage.ref);
    if (!result.ok) continue;
    const {book, chapter, verse, endChapter, endVerse} = result.value;
    passages.push({
      book: book.korean,
      chapter,
      verseStart: verse ?? '',
      verseEnd: endVerse ?? '',
      endChapter,
    });
  }
  return {
    today: `${now.getFullYear()}.${month}.${day}`,
    worship: service.name,
    ...(sermonTitle === undefined ? {} : {sermonTitle}),
    passages,
    sections: worshipSections(service.order, {
      itemTitle,
      slidePurpose: slide => themeOf(themes, slide.theme)?.purpose,
    }),
  };
}
