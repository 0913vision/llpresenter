import {DOMParser} from '@xmldom/xmldom';
import {expect, it} from 'vitest';
import {
  backgroundKey,
  plainPicture,
} from '@main/import/pptx/powerpointBackground';
import type {PowerPointSlideParts} from '@main/import/pptx/powerpointParts';

const size = {width: 1000, height: 750};
const photo = 'ppt/media/photo.png';
const dpi = '<a:ext><a14:useLocalDpi val="0"/></a:ext>';
const correction = `<a:ext><fx:imgProps><fx:imgLayer>
  <fx:imgEffect><fx:brightnessContrast bright="10000"/></fx:imgEffect>
</fx:imgLayer></fx:imgProps></a:ext>`;

function slide(content: string): PowerPointSlideParts {
  const root = new DOMParser().parseFromString(
    `<p:sld xmlns:p="urn:p" xmlns:a="urn:a" xmlns:r="urn:r" xmlns:a14="urn:a14" xmlns:fx="urn:fx">
      <p:cSld>${content}</p:cSld>
    </p:sld>`,
    'application/xml',
  ).documentElement;
  return {
    slide: {
      path: 'ppt/slides/slide1.xml',
      root,
      rels: new Map([['rId1', {target: photo, type: 'image'}]]),
    },
    layout: undefined,
    master: undefined,
    theme: undefined,
  };
}

function blip(extensions: string): string {
  return `<a:blip r:embed="rId1"><a:extLst>${extensions}</a:extLst></a:blip><a:stretch/>`;
}

function background(extensions: string): PowerPointSlideParts {
  return slide(
    `<p:bg><p:bgPr><a:blipFill>${blip(extensions)}</a:blipFill></p:bgPr></p:bg>`,
  );
}

it('keeps a photo with only local DPI metadata plain', () => {
  expect(plainPicture(background(dpi), size)).toBe(photo);
});

it('exports a background photo with picture corrections', () => {
  expect(plainPicture(background(dpi + correction), size)).toBeUndefined();
});

it('exports a corrected full-slide picture', () => {
  const parts = slide(`<p:spTree><p:pic>
    <p:blipFill>${blip(correction)}</p:blipFill>
    <p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1000" cy="750"/></a:xfrm></p:spPr>
  </p:pic></p:spTree>`);
  expect(plainPicture(parts, size)).toBeUndefined();
});

it('distinguishes picture corrections in the background key and ignores DPI metadata', () => {
  const corrected = backgroundKey(background(correction));
  expect(corrected).not.toBe(backgroundKey(background(dpi)));
  expect(corrected).toBe(backgroundKey(background(dpi + correction)));
});
