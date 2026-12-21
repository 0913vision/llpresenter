import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {describe, expect, it} from 'vitest';
import {
  parseJob,
  readBounded,
  runPowerPointJob,
} from '@main/import/pptx/powerpointWorkerJob';
import {
  archive,
  ns,
  rel,
  rels,
  shape,
  slide,
} from '@fixtures/main/import/powerpointArchive';
import {makeTempDir} from '@fixtures/tempDir';

const PICTURE = 'ppt/media/image1.png';

/** A one-slide widescreen PowerPoint with a title and one picture part. */
function deck(): Buffer {
  return archive({
    'ppt/presentation.xml': `<p:presentation ${ns}><p:sldIdLst><p:sldId r:id="r1"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': rels(
      rel('r1', 'slides/slide1.xml', 'slide'),
    ),
    'ppt/slides/slide1.xml': slide(shape('만복의 근원 하나님')),
    'ppt/slides/_rels/slide1.xml.rels': rels(''),
    [PICTURE]: 'picture bytes',
  });
}

async function saved(bytes: Buffer): Promise<string> {
  const path = join(await makeTempDir(), 'song.pptx');
  await writeFile(path, bytes);
  return path;
}

describe('parseJob', () => {
  it('takes a read, a size, and a pictures job with its parts', () => {
    expect(parseJob({kind: 'read', path: 'a.pptx', extra: 1})).toEqual({
      kind: 'read',
      path: 'a.pptx',
    });
    expect(parseJob({kind: 'size', path: 'a.pptx'})).toEqual({
      kind: 'size',
      path: 'a.pptx',
    });
    expect(
      parseJob({
        kind: 'pictures',
        path: 'a.pptx',
        digest: 'd',
        pictures: [{part: PICTURE, target: 'C:/t/1.png', more: true}],
      }),
    ).toEqual({
      kind: 'pictures',
      path: 'a.pptx',
      digest: 'd',
      pictures: [{part: PICTURE, target: 'C:/t/1.png'}],
    });
  });

  it('refuses anything else', () => {
    for (const value of [
      null,
      'read',
      {kind: 'read'},
      {kind: 'write', path: 'a.pptx'},
      {kind: 'pictures', path: 'a.pptx', pictures: []},
    ]) {
      expect(() => parseJob(value)).toThrow(
        'Invalid PowerPoint worker request',
      );
    }
    expect(() =>
      parseJob({
        kind: 'pictures',
        path: 'a.pptx',
        digest: 'd',
        pictures: [{part: PICTURE}],
      }),
    ).toThrow('Invalid PowerPoint picture');
  });
});

describe('readBounded', () => {
  it('reads a whole file, and refuses what is not a file', async () => {
    const path = await saved(deck());
    expect(await readBounded(path)).toEqual(deck());
    await expect(readBounded(await makeTempDir())).rejects.toThrow();
  });
});

describe('runPowerPointJob', () => {
  it('answers the slide size, and the slides with the digest of the file', async () => {
    const path = await saved(deck());
    expect(await runPowerPointJob({kind: 'size', path})).toMatchObject({
      widescreen: true,
    });
    const read = await runPowerPointJob({kind: 'read', path});
    expect(read).toMatchObject({
      digest: createHash('sha256').update(deck()).digest('hex'),
      widescreen: true,
    });
  });

  it('writes the pictures of the file read before, never over a file that is there', async () => {
    const path = await saved(deck());
    const digest = createHash('sha256').update(deck()).digest('hex');
    const target = join(await makeTempDir(), 'picture.png');
    const job = {
      kind: 'pictures' as const,
      path,
      digest,
      pictures: [{part: PICTURE, target}],
    };
    expect(await runPowerPointJob(job)).toBe(true);
    expect(await readFile(target, 'utf8')).toBe('picture bytes');
    await expect(runPowerPointJob(job)).rejects.toThrow();
  });

  it('refuses pictures of a file that changed since it was read, or of a part it lacks', async () => {
    const path = await saved(deck());
    const target = join(await makeTempDir(), 'picture.png');
    await expect(
      runPowerPointJob({
        kind: 'pictures',
        path,
        digest: 'other',
        pictures: [{part: PICTURE, target}],
      }),
    ).rejects.toThrow('PowerPoint file changed after preview');
    await expect(
      runPowerPointJob({
        kind: 'pictures',
        path,
        digest: createHash('sha256').update(deck()).digest('hex'),
        pictures: [{part: 'ppt/media/none.png', target}],
      }),
    ).rejects.toThrow('PowerPoint picture is unavailable');
  });
});

it('extracts placed score pictures in order, skipping unused relationships and hidden slides', async () => {
  const one = '<p:pic><p:blipFill><a:blip r:embed="r2"/></p:blipFill></p:pic>';
  const two = '<p:pic><p:blipFill><a:blip r:embed="r1"/></p:blipFill></p:pic>';
  const path = await saved(
    archive({
      'ppt/presentation.xml': `<p:presentation ${ns}><p:sldIdLst><p:sldId r:id="a"/><p:sldId r:id="b"/></p:sldIdLst></p:presentation>`,
      'ppt/_rels/presentation.xml.rels': rels(
        rel('a', 'slides/slide1.xml', 'slide') +
          rel('b', 'slides/slide2.xml', 'slide'),
      ),
      'ppt/slides/slide1.xml': slide(one + two),
      'ppt/slides/slide2.xml': slide(two, '', 'show="0"'),
      'ppt/slides/_rels/slide1.xml.rels': rels(
        rel('r1', '../media/one.png') +
          rel('r2', '../media/two.png') +
          rel('r3', '../media/unused.png'),
      ),
      'ppt/media/one.png': 'one',
      'ppt/media/two.png': 'two',
      'ppt/media/unused.png': 'unused',
    }),
  );
  const folder = await makeTempDir();
  expect(await runPowerPointJob({kind: 'scorePictures', path, folder})).toEqual(
    [{number: 1, pictures: ['picture-0', 'picture-1']}],
  );
  expect(await readFile(join(folder, 'picture-0'), 'utf8')).toBe('two');
  expect(await readFile(join(folder, 'picture-1'), 'utf8')).toBe('one');
  await expect(readFile(join(folder, 'picture-2'))).rejects.toThrow();
  expect(parseJob({kind: 'scorePictures', path, folder})).toEqual({
    kind: 'scorePictures',
    path,
    folder,
  });
  expect(() => parseJob({kind: 'scorePictures', path})).toThrow();
});

it('extracts cropped picture placement through a scaled and offset group', async () => {
  const picture =
    '<p:pic><p:blipFill><a:blip r:embed="r1"/><a:srcRect l="10000" b="20000"/></p:blipFill><p:spPr><a:xfrm><a:off x="20" y="30"/><a:ext cx="100" cy="50"/></a:xfrm></p:spPr></p:pic>';
  const grouped = `<p:grpSp><p:grpSpPr><a:xfrm><a:off x="100" y="200"/><a:ext cx="400" cy="400"/><a:chOff x="10" y="20"/><a:chExt cx="200" cy="200"/></a:xfrm></p:grpSpPr>${picture}</p:grpSp>`;
  const path = await saved(
    archive({
      'ppt/presentation.xml': `<p:presentation ${ns}><p:sldIdLst><p:sldId r:id="a"/></p:sldIdLst><p:sldSz cx="1000" cy="800"/></p:presentation>`,
      'ppt/_rels/presentation.xml.rels': rels(
        rel('a', 'slides/slide1.xml', 'slide'),
      ),
      'ppt/slides/slide1.xml': slide(
        grouped + picture.replace('<a:xfrm>', '<a:xfrm rot="5400000">'),
      ),
      'ppt/slides/_rels/slide1.xml.rels': rels(rel('r1', '../media/one.png')),
      'ppt/media/one.png': 'one',
    }),
  );
  const folder = await makeTempDir();
  expect(await runPowerPointJob({kind: 'scorePictures', path, folder})).toEqual(
    [
      {
        number: 1,
        pictures: ['picture-0', 'picture-0'],
        placements: [
          {
            frame: {x: 0.12, y: 0.275, width: 0.2, height: 0.125},
            crop: {x: 0.1, y: 0, width: 0.9, height: 0.8},
          },
          null,
        ],
      },
    ],
  );
});
