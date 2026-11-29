import type {MediaId} from '@core/schema/common/ids';
import type {Song} from '@core/schema/songs/song';
import {draftView as view} from './draftStore';

/** The song with each picture of `files` put where its preview stood. */
function withPictures(song: Song, files: ReadonlyMap<MediaId, MediaId>): Song {
  return {
    ...song,
    slides: song.slides.map(slide => {
      const {background} = slide;
      if (background?.kind !== 'media') return slide;
      const picture = files.get(background.media);
      return picture === undefined
        ? slide
        : {...slide, background: {...background, media: picture}};
    }),
  };
}

/** The song with the files of the pictures it was imported with. */
export async function withPictureFiles(song: Song): Promise<Song> {
  const source = view().pictures?.source;
  if (source === undefined) return song;
  const files = await source.keep(
    new Set(
      song.slides.flatMap(({background}) =>
        background?.kind === 'media' ? [background.media] : [],
      ),
    ),
    song.title,
  );
  return withPictures(song, files);
}
