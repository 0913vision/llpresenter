import {join} from 'node:path';
import {writeFile} from 'node:fs/promises';
import {POWERPOINT_PICTURE_LIMITS} from '@core/schema/songs/powerpointImport';
import {PowerPointZip} from './powerpointZip';
import {descendants, relationships, xml} from './powerpointXml';

import {SCORE_PICTURE_LIMIT} from '@core/schema/songs/scoreOcr';

/** The visible slide's own picture files, in drawing order. */
export interface ScorePictureGroup {
  readonly number: number;
  readonly pictures: readonly string[];
}

/** Extracts only pictures placed on the visible slide, never master or unused relationships. */
export async function extractScorePictures(
  bytes: Buffer,
  folder: string,
): Promise<ScorePictureGroup[]> {
  const zip = new PowerPointZip(bytes);
  const part = 'ppt/presentation.xml';
  const ids = descendants(
    descendants(xml(zip, part), 'sldIdLst')[0] ?? xml(zip, part),
    'sldId',
  );
  const rels = relationships(zip, part);
  const result: ScorePictureGroup[] = [];
  const extracted = new Map<string, string>();
  let placed = 0;
  for (const [index, id] of ids.entries()) {
    const path = rels.get(id.getAttribute('r:id') ?? '')?.target;
    if (!path) throw new Error('Missing PowerPoint slide');
    const slide = xml(zip, path);
    if (slide.documentElement.getAttribute('show') === '0') continue;
    if (result.length >= POWERPOINT_PICTURE_LIMITS.count) {
      throw new Error('Too many score slides');
    }
    const own = relationships(zip, path);
    const pictures: string[] = [];
    const tree = descendants(slide, 'spTree')[0];
    for (const picture of tree === undefined ? [] : descendants(tree, 'pic')) {
      const ref = descendants(picture, 'blip')[0]?.getAttribute('r:embed');
      const rel = own.get(ref ?? '');
      if (!rel?.type.endsWith('/image')) continue;
      if (++placed > SCORE_PICTURE_LIMIT) {
        throw new Error('Too many score pictures');
      }
      const name = await extractPicture(zip, rel.target, {folder, extracted});
      if (name === undefined) continue;
      pictures.push(name);
    }
    result.push({number: index + 1, pictures});
  }
  return result;
}

async function extractPicture(
  zip: PowerPointZip,
  target: string,
  {
    folder,
    extracted,
  }: {readonly folder: string; readonly extracted: Map<string, string>},
): Promise<string | undefined> {
  const existing = extracted.get(target);
  if (existing !== undefined) return existing;
  const image = zip.read(target, POWERPOINT_PICTURE_LIMITS.bytes);
  if (image === undefined) return undefined;
  const name = `picture-${extracted.size}`;
  await writeFile(join(folder, name), image, {flag: 'wx'});
  extracted.set(target, name);
  return name;
}
