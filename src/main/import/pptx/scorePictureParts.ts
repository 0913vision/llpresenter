import {join} from 'node:path';
import {writeFile} from 'node:fs/promises';
import {POWERPOINT_PICTURE_LIMITS} from '@core/schema/songs/powerpointImport';
import {PowerPointZip} from './powerpointZip';
import {
  descendants,
  named,
  numberAttribute,
  relationships,
  xml,
} from './powerpointXml';

import {
  SCORE_PICTURE_LIMIT,
  type ScorePicturePlacement,
} from '@core/schema/songs/scoreOcr';

/** The visible slide's own picture files, in drawing order. */
export interface ScorePictureGroup {
  readonly number: number;
  readonly pictures: readonly string[];
  readonly placements?: ReadonlyArray<ScorePicturePlacement | null>;
}

/** Extracts only pictures placed on the visible slide, never master or unused relationships. */
export async function extractScorePictures(
  bytes: Buffer,
  folder: string,
): Promise<ScorePictureGroup[]> {
  const zip = new PowerPointZip(bytes);
  const part = 'ppt/presentation.xml';
  const presentation = xml(zip, part);
  const size = descendants(presentation, 'sldSz')[0];
  const slideSize = {
    width: numberAttribute(size, 'cx'),
    height: numberAttribute(size, 'cy'),
  };
  const ids = descendants(
    descendants(presentation, 'sldIdLst')[0] ?? presentation,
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
    const placements: Array<ScorePicturePlacement | null> = [];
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
      placements.push(picturePlacement(picture, slideSize));
    }
    result.push({
      number: index + 1,
      pictures,
      ...(placements.some(Boolean) ? {placements} : {}),
    });
  }
  return result;
}

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

function transformRect(
  transform: Element,
  origin: string,
  extent: string,
): Rect {
  const off = named(transform, origin)[0];
  const ext = named(transform, extent)[0];
  return {
    x: numberAttribute(off, 'x'),
    y: numberAttribute(off, 'y'),
    width: numberAttribute(ext, 'cx'),
    height: numberAttribute(ext, 'cy'),
  };
}

function axisAligned(transform: Element | undefined): transform is Element {
  return (
    transform !== undefined &&
    numberAttribute(transform, 'rot') === 0 &&
    !['1', 'true'].includes(transform.getAttribute('flipH') ?? '') &&
    !['1', 'true'].includes(transform.getAttribute('flipV') ?? '')
  );
}

function groupFrame(frame: Rect, group: Element): Rect | null {
  const props = named(group, 'grpSpPr')[0];
  const transform = props === undefined ? undefined : named(props, 'xfrm')[0];
  if (!axisAligned(transform)) return null;
  const outer = transformRect(transform, 'off', 'ext');
  const inner = transformRect(transform, 'chOff', 'chExt');
  if (inner.width <= 0 || inner.height <= 0) return null;
  const sx = outer.width / inner.width;
  const sy = outer.height / inner.height;
  return {
    x: outer.x + (frame.x - inner.x) * sx,
    y: outer.y + (frame.y - inner.y) * sy,
    width: frame.width * sx,
    height: frame.height * sy,
  };
}

function isElement(node: Node | null): node is Element {
  return node?.nodeType === 1;
}

function pictureFrame(picture: Element): Rect | null {
  const props = named(picture, 'spPr')[0];
  const transform = props === undefined ? undefined : named(props, 'xfrm')[0];
  if (!axisAligned(transform)) return null;
  let frame = transformRect(transform, 'off', 'ext');
  for (
    let parent = picture.parentNode;
    isElement(parent);
    parent = parent.parentNode
  ) {
    if (parent.localName !== 'grpSp') continue;
    const mapped = groupFrame(frame, parent);
    if (mapped === null) return null;
    frame = mapped;
  }
  return frame;
}

function bounded(rect: Rect): boolean {
  return (
    [rect.x, rect.y, rect.width, rect.height].every(
      value => Number.isFinite(value) && Math.abs(value) <= 100,
    ) &&
    rect.width >= Number.EPSILON &&
    rect.height >= Number.EPSILON
  );
}

function picturePlacement(
  picture: Element,
  size: {readonly width: number; readonly height: number},
): ScorePicturePlacement | null {
  const placed = pictureFrame(picture);
  if (placed === null || size.width <= 0 || size.height <= 0) return null;
  const src = descendants(picture, 'srcRect')[0];
  const fraction = (name: string) => numberAttribute(src, name) / 100_000;
  const crop = {
    x: fraction('l'),
    y: fraction('t'),
    width: 1 - fraction('l') - fraction('r'),
    height: 1 - fraction('t') - fraction('b'),
  };
  const frame = {
    x: placed.x / size.width,
    y: placed.y / size.height,
    width: placed.width / size.width,
    height: placed.height / size.height,
  };
  return bounded(frame) && bounded(crop) ? {frame, crop} : null;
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
