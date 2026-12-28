import {describe, it} from 'vitest';
import {
  MEDIA_LIMITS,
  parseMediaList,
  serializeMediaList,
} from '@core/schema/media/mediaList';
import {
  expectInvalidField,
  expectRoundTrip,
} from '@fixtures/core/schema/testHelpers';

const codec = {parse: parseMediaList, serialize: serializeMediaList};
const WARM_LIGHT = '3b9d0c52-7e1f-4a2b-8c3d-4e5f60718293';
const LOGO = '8a8b8c8d-1e2f-4a3b-9c4d-5e6f7a8b9c0d';
const PRELUDE = '9a9b9c9d-2e3f-4a4b-8c5d-6e7f8a9b0c1d';

function warmLight() {
  return {
    id: WARM_LIGHT,
    name: '따뜻한 빛',
    kind: 'video',
    file: '배경/따뜻한 빛.mp4',
    size: 2254857830,
    duration: 62.5,
    width: 1920,
    height: 1080,
    props: {
      end: 'loop',
      in: 0,
      out: 60,
      speed: 1,
      fit: 'fill',
      area: {x: -0.1, y: 0.2, scale: 1.5},
      audio: false,
      volume: 80,
    },
  };
}

function mediaList() {
  return {
    format: 'llmedia',
    schemaVersion: 1,
    items: [
      warmLight(),
      {
        id: LOGO,
        name: '로고',
        kind: 'image',
        file: 'D:\\교회\\로고.png',
        size: 48211,
        width: 1920,
        height: 1080,
      },
      {
        id: PRELUDE,
        name: '예배 전 음악',
        kind: 'audio',
        file: '음악/전주.mp3',
        size: 5120000,
        duration: 245,
      },
    ],
    playlists: [
      {
        id: 'b1b2b3b4-1111-4222-8333-444455556666',
        name: '배경 영상',
        items: [WARM_LIGHT],
      },
    ],
    audioPlaylists: [
      {
        id: 'c1c2c3c4-1111-4222-8333-444455556666',
        name: '예배 전 음악',
        items: [PRELUDE],
        loop: true,
      },
    ],
  };
}

function withItem(item: object) {
  return {...mediaList(), items: [item]};
}

describe('parseMediaList', () => {
  it('reads media of every kind and both playlist kinds', () => {
    expectRoundTrip(codec, mediaList());
  });

  it('reads an empty media list', () => {
    expectRoundTrip(codec, {
      ...mediaList(),
      items: [],
      playlists: [],
      audioPlaylists: [],
    });
  });

  it('keeps unknown fields in items and their properties', () => {
    const item = warmLight();
    expectRoundTrip(
      codec,
      withItem({...item, codec: 'h264', props: {...item.props, fadeIn: 2}}),
    );
  });

  it.each([
    ['an unknown kind', {kind: 'input'}, 'items.0.kind'],
    ['properties that are an array', {props: []}, 'items.0.props'],
    ['an empty file path', {file: ''}, 'items.0.file'],
    ['a fractional size', {size: 1.5}, 'items.0.size'],
    ['a negative duration', {duration: -1}, 'items.0.duration'],
    ['a volume over 100', {props: {volume: 120}}, 'items.0.props.volume'],
    ['speed zero', {props: {speed: 0}}, 'items.0.props.speed'],
    ['an unknown fit', {props: {fit: 'crop'}}, 'items.0.props.fit'],
    [
      'a place of size zero',
      {props: {area: {x: 0, y: 0, scale: 0}}},
      'items.0.props.area.scale',
    ],
  ])('rejects an item with %s', (_name, change, field) => {
    expectInvalidField(codec, withItem({...warmLight(), ...change}), field);
  });

  it.each([
    [
      'a range that ends before it starts',
      {in: 30, out: 10},
      'items.0.props.out',
    ],
    ['a range with no length', {in: 10, out: 10}, 'items.0.props.out'],
    ['an end of 0 without a start', {out: 0}, 'items.0.props.out'],
    ['an end past the duration', {in: 0, out: 70}, 'items.0.props.out'],
    ['a start at the duration', {in: 62.5, out: undefined}, 'items.0.props.in'],
  ])('rejects %s', (_name, range, field) => {
    expectInvalidField(
      codec,
      withItem({...warmLight(), props: {...warmLight().props, ...range}}),
      field,
    );
  });

  it('accepts a range that ends at the duration', () => {
    expectRoundTrip(
      codec,
      withItem({...warmLight(), props: {in: 2, out: 62.5}}),
    );
  });

  it('accepts any range when the duration is unknown', () => {
    const {duration: _duration, ...item} = warmLight();

    expectRoundTrip(codec, withItem({...item, props: {in: 100, out: 200}}));
  });

  it('rejects a playlist that holds a path instead of a media id', () => {
    const list = mediaList();
    const [playlist] = list.playlists;

    expectInvalidField(
      codec,
      {...list, playlists: [{...playlist, items: ['배경/따뜻한 빛.mp4']}]},
      'playlists.0.items.0',
    );
  });
});

describe('removed items', () => {
  function removed() {
    const list = mediaList();
    const [item] = list.items;
    const [playlist] = list.playlists;
    return {
      list,
      record: {
        item,
        index: 0,
        next: null,
        memberships: [
          {
            kind: 'media',
            playlistId: playlist?.id,
            occurrences: [{next: null, ordinal: 0, index: 0}],
          },
        ],
      },
    };
  }

  it('reads the items that left the list with their places', () => {
    const {list, record} = removed();
    expectRoundTrip(codec, {...list, removed: [record]});
    expectRoundTrip(codec, {...list, removed: [{...record, retired: true}]});
    expectInvalidField(
      codec,
      {...list, removed: [{...record, retired: false}]},
      'removed.0.retired',
    );
  });

  it('rejects a record whose playlist place holds a path instead of an id', () => {
    const {list, record} = removed();
    expectInvalidField(
      codec,
      {...list, removed: [{...record, next: '배경/따뜻한 빛.mp4'}]},
      'removed.0.next',
    );
  });
});

describe('media name limit', () => {
  it('accepts a name at the limit and rejects one past it, for an item and a playlist', () => {
    const atLimit = 'ㄱ'.repeat(MEDIA_LIMITS.name);
    expectRoundTrip(codec, withItem({...warmLight(), name: atLimit}));
    expectInvalidField(
      codec,
      withItem({...warmLight(), name: `${atLimit}ㄱ`}),
      'items.0.name',
    );
    const list = mediaList();
    expectInvalidField(
      codec,
      {
        ...list,
        playlists: [{id: LOGO, name: `${atLimit}ㄱ`, items: []}],
      },
      'playlists.0.name',
    );
  });
});
