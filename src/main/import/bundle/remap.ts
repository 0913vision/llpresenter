import {randomUUID} from 'node:crypto';
import {importedSlideFile} from '@core/media';
import {extname} from 'node:path';
import {pictureFileName} from '@core/schema/media/mediaPath';
import {copyName} from '@core/common/copyName';
import {freeName} from '@core/common/freeName';
import {sameJson} from '@core/common/sameJson';
import {NAME_LIMIT} from '@core/schema/common/primitives';
import {
  createServiceId,
  createSongId,
  createMediaId,
  createThemeId,
} from '@core/schema/common/ids';
import {
  type Service,
  hasSlides,
  isItemOfKind,
} from '@core/schema/services/service';
import {type Song, SONG_NAME_MAX_LENGTH} from '@core/schema/songs/song';
import {
  type ThemeFile,
  THEME_FILE_LIMITS,
  type ThemeScreen,
  type SlideBackground,
} from '@core/schema/screens/theme';
import {type MediaItem, MEDIA_LIMITS} from '@core/schema/media/mediaList';
import type {Slide} from '@core/schema/slides/slide';
import {copiedItems} from '../../store/content/contentEdits';
import {readBounded, type Bundle, type Contents} from './contents';
import {BUNDLE_LIMITS} from '@core/schema/services/bundle';

interface Existing extends Contents {
  readonly services: readonly Service[];
  readonly fileOf: (id: string) => string | null;
}
function namedCopy(name: string, used: readonly string[], maxLength: number) {
  return copyName(name, used, {maxLength});
}

/** Allocate all reference targets before rewriting documents. A changed
 * dependency also makes its parent different, even when the parent file matches. */
export async function remap(
  bundle: Bundle,
  existing: Existing,
  folder: string,
): Promise<Bundle> {
  const mediaIds = new Map<string, MediaItem['id']>();
  const files = new Map<string, Buffer>();
  const media: MediaItem[] = [];
  for (const item of bundle.media) {
    const original = existing.media.find(row => row.id === item.id);
    const data = bundle.files.get(item.id);
    if (data?.length !== item.size) throw new Error('Wrong media size');
    const path = existing.fileOf(item.id);
    if (
      original?.id &&
      path &&
      sameJson({...original, file: item.file}, item) &&
      data.equals(await readBounded(path, BUNDLE_LIMITS.file))
    ) {
      continue;
    }
    const prior = existing.media.find(
      candidate =>
        candidate.bundleSource === item.id &&
        sameJson(candidate, {
          ...item,
          id: candidate.id,
          name: candidate.name,
          file: candidate.file,
          bundleSource: item.id,
        }),
    );
    const priorFile = prior ? existing.fileOf(prior.id) : null;
    if (
      prior &&
      priorFile &&
      data.equals(await readBounded(priorFile, BUNDLE_LIMITS.file))
    ) {
      mediaIds.set(item.id, prior.id);
      continue;
    }
    const id = original ? createMediaId(randomUUID()) : item.id;
    const name = item.internal
      ? ''
      : original
        ? namedCopy(
            item.name,
            [...existing.media, ...media].map(row => row.name),
            MEDIA_LIMITS.name,
          )
        : item.name;
    mediaIds.set(item.id, id);
    media.push({
      ...item,
      ...(original ? {bundleSource: item.id} : {}),
      id,
      name,
      file: item.internal
        ? importedSlideFile(id, extname(item.file).toLowerCase())
        : `${folder}/${pictureFileName(name.slice(0, 200))}${extname(item.file)}`,
    });
    files.set(id, data);
  }
  const themeIds = new Map<string, ThemeFile['id']>();
  const songIds = new Map<string, Song['id']>();
  const background = (value: SlideBackground): SlideBackground =>
    value.kind === 'media'
      ? {...value, media: mediaIds.get(value.media) ?? value.media}
      : value;
  const screen = (value: ThemeScreen): ThemeScreen =>
    value.mode === 'own'
      ? {
          ...value,
          elements: value.elements.map(element =>
            element.kind === 'picture'
              ? {
                  ...element,
                  media: mediaIds.get(element.media) ?? element.media,
                }
              : element,
          ),
        }
      : value;
  const rewriteTheme = (theme: ThemeFile): ThemeFile => ({
    ...theme,
    ...(theme.then ? {then: themeIds.get(theme.then) ?? theme.then} : {}),
    background: background(theme.background),
    screens: {
      audience: screen(theme.screens.audience),
      broadcast: screen(theme.screens.broadcast),
      stage: screen(theme.screens.stage),
    },
    ...(theme.others
      ? {
          others: Object.fromEntries(
            Object.entries(theme.others).map(([key, value]) => [
              key,
              screen(value),
            ]),
          ),
        }
      : {}),
  });
  const originals = new Map(existing.themes.map(theme => [theme.id, theme]));
  // NOTE(0913vision): A successor can point back to its predecessor.
  let changed = true;
  while (changed) {
    changed = false;
    for (const theme of bundle.themes) {
      const old = originals.get(theme.id);
      if (
        old &&
        !themeIds.has(theme.id) &&
        !sameJson(old, rewriteTheme(theme))
      ) {
        themeIds.set(theme.id, createThemeId(randomUUID()));
        changed = true;
      }
    }
  }
  for (const theme of bundle.themes) {
    if (!themeIds.has(theme.id)) continue;
    const prior = existing.themes.find(
      candidate =>
        candidate.bundleSource === theme.id &&
        sameJson(candidate, {
          ...rewriteTheme(theme),
          id: candidate.id,
          name: candidate.name,
          bundleSource: theme.id,
        }),
    );
    if (prior) themeIds.set(theme.id, prior.id);
  }
  const themes: ThemeFile[] = [];
  for (const theme of bundle.themes) {
    const id = themeIds.get(theme.id);
    if (id) {
      if (originals.has(id)) continue;
      themes.push({
        ...rewriteTheme(theme),
        bundleSource: theme.id,
        id,
        name: namedCopy(
          theme.name,
          [...existing.themes, ...themes].map(row => row.name),
          THEME_FILE_LIMITS.name,
        ),
      });
    } else if (!originals.has(theme.id)) themes.push(rewriteTheme(theme));
  }
  // NOTE(0913vision): The label name is the slide's key and its displayed text.
  const names = new Set(existing.labels.map(label => label.name));
  const labels = bundle.labels.filter(label => !names.has(label.name));
  const slide = (value: Slide): Slide => ({
    ...value,

    theme: themeIds.get(value.theme) ?? value.theme,
    ...(value.background ? {background: background(value.background)} : {}),
    ...(value.elementFrames
      ? {
          elementFrames: Object.fromEntries(
            Object.entries(value.elementFrames).map(([key, frame]) => {
              const prefix = key.slice(0, key.indexOf(':'));
              return [
                (themeIds.get(prefix) ?? prefix) + key.slice(prefix.length),
                frame,
              ];
            }),
          ),
        }
      : {}),
  });
  const songs: Song[] = [];
  for (const song of bundle.songs) {
    const old = existing.songs.find(row => row.id === song.id);
    const next = {
      ...song,
      slides: song.slides.map(slide),
      ...(song.titleSlide ? {titleSlide: slide(song.titleSlide)} : {}),
    };
    if (sameJson(old, next)) continue;
    if (!old) {
      songs.push(next);
      continue;
    }
    const prior = existing.songs.find(
      candidate =>
        candidate.bundleSource === song.id &&
        sameJson(candidate, {
          ...next,
          id: candidate.id,
          title: candidate.title,
          bundleSource: song.id,
        }),
    );
    if (prior) {
      songIds.set(song.id, prior.id);
      continue;
    }
    const id = createSongId(randomUUID());
    songIds.set(song.id, id);
    songs.push({
      ...next,
      bundleSource: song.id,
      id,
      title: namedCopy(
        song.title,
        [...existing.songs, ...songs].map(row => row.title),
        SONG_NAME_MAX_LENGTH,
      ),
    });
  }
  const source = bundle.service;
  const service: Service | null = source
    ? {
        ...source,
        id: createServiceId(randomUUID()),
        name: freeName(
          source.name,
          new Set(existing.services.map(row => row.name)),
          number => {
            const suffix = ` ${number}`;
            return source.name.slice(0, NAME_LIMIT - suffix.length) + suffix;
          },
        ),
        order: copiedItems(source.order).map(item => {
          if (!hasSlides(item)) return item;
          return {
            ...item,
            slides: item.slides.map(slide),
            ...(isItemOfKind(item, 'song')
              ? {song: songIds.get(item.song) ?? item.song}
              : {}),
            ...(isItemOfKind(item, 'media')
              ? {media: mediaIds.get(item.media) ?? item.media}
              : {}),
            ...(item.overlays
              ? {
                  overlays: item.overlays.map(overlay =>
                    'media' in overlay.content
                      ? {
                          ...overlay,
                          content: {
                            ...overlay.content,
                            media:
                              mediaIds.get(overlay.content.media) ??
                              overlay.content.media,
                          },
                        }
                      : overlay,
                  ),
                }
              : {}),
          };
        }),
      }
    : null;
  return {service, songs, themes, media, files, labels};
}
