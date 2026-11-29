import {parseReference} from '@core/bible';
import {isItemOfKind, type Service} from '@core/schema/services/service';
import type {Passage, Song, WorshipSnapshot} from '@core/youtube';

/** Reads the broadcast variables present in the open service. */
export function worshipSnapshot(service: Service, now: Date): WorshipSnapshot {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const songs: Song[] = [];
  const passages: Passage[] = [];
  let sermonTitle: string | undefined;
  for (const item of service.order) {
    if (isItemOfKind(item, 'song') && item.name.trim()) {
      const hymn = item.slides.find(
        slide => slide.hymn?.hymnal === 'new',
      )?.hymn;
      songs.push(
        hymn ? {title: item.name, hymnNumber: hymn.number} : {title: item.name},
      );
    }
    if (isItemOfKind(item, 'sermon') && item.name.trim()) {
      sermonTitle ??= item.name;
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
  const closingSong = songs.at(-1);
  return {
    today: `${now.getFullYear()}.${month}.${day}`,
    worship: service.name,
    ...(sermonTitle === undefined ? {} : {sermonTitle}),
    passages,
    songs,
    ...(closingSong === undefined ? {} : {closingSong}),
  };
}
