import {cleanup, render, screen, within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, expect, it} from 'vitest';
import {
  createServiceId,
  createServiceItemId,
  createSlideId,
  createSongId,
  createThemeId,
} from '@core/schema/common/ids';
import type {Service} from '@core/schema/services/service';
import {YoutubeTemplateHelp} from '@renderer/features/preferences/pages/YoutubeTemplateHelp';

afterEach(cleanup);

const TITLE = '방송 템플릿 도움말';
const ID = 'f144baf0-9751-4d7d-a743-4ab5d4d437a1';
const SERVICE: Service = {
  format: 'llservice',
  schemaVersion: 1,
  id: createServiceId(ID),
  name: '예배 A',
  order: [
    {id: createServiceItemId(ID), kind: 'header', name: '첫 구역'},
    {
      id: createServiceItemId('f144baf0-9751-4d7d-a743-4ab5d4d437a2'),
      kind: 'song',
      name: '첫 곡',
      song: createSongId(ID),
      slides: [
        {
          id: createSlideId(ID),
          theme: createThemeId(ID),
          texts: {},
          hymn: {hymnal: 'new', number: 10},
        },
      ],
    },
    {
      id: createServiceItemId('f144baf0-9751-4d7d-a743-4ab5d4d437a3'),
      kind: 'song',
      name: '두 번째 곡',
      song: createSongId('f144baf0-9751-4d7d-a743-4ab5d4d437a3'),
      slides: [],
    },
  ],
};

const SECTION_NAMES = [
  '변수',
  '날짜와 예배',
  '예배 순서에서 가져오기',
  '종류로 고르기',
  '목록 모양',
  '찬송가',
];

function section(name: string) {
  return within(screen.getByRole('region', {name}));
}

it('links to each rule in order and fills examples from the open service', async () => {
  render(
    <YoutubeTemplateHelp
      title={TITLE}
      service={SERVICE}
      broadcastLink="https://youtu.be/example"
    />,
  );
  expect(screen.getByRole('heading', {level: 1, name: TITLE})).toBeTruthy();
  const contents = within(screen.getByRole('navigation', {name: '목차'}));
  expect(contents.getAllByRole('link').map(link => link.textContent)).toEqual(
    SECTION_NAMES,
  );
  await userEvent.click(contents.getByRole('link', {name: '종류로 고르기'}));
  expect(document.activeElement).toBe(
    screen.getByRole('heading', {name: '종류로 고르기'}),
  );
  expect(section('변수').getByText('{예배}').tagName).toBe('CODE');
  expect(section('변수').getByText('예배 A').tagName).toBe('DIV');
  expect(section('변수').getAllByText('{없는 변수}')).toHaveLength(2);
  expect(
    section('날짜와 예배').getByText(/https:\/\/youtu\.be\/example/),
  ).toBeTruthy();
  expect(section('날짜와 예배').getAllByRole('listitem')).toHaveLength(6);
  expect(
    section('예배 순서에서 가져오기').getByText('{첫 구역.*}'),
  ).toBeTruthy();
  expect(section('종류로 고르기').getByText('{첫 구역.곡.*}')).toBeTruthy();
  const listFormat = section('목록 모양');
  expect(listFormat.getByText('{첫 구역.곡.*}')).toBeTruthy();
  expect(listFormat.getByText('{첫 구역.곡.*.번호}')).toBeTruthy();
  expect(listFormat.getByText('{첫 구역.곡.*.번호.빈줄}')).toBeTruthy();
  const numberedSongs = '1. 첫 곡 (새찬송가 10장)';
  expect(
    listFormat.getAllByText(/1\. 첫 곡/).map(example => example.textContent),
  ).toEqual([
    `${numberedSongs}\n2. 두 번째 곡`,
    `${numberedSongs}\n\n2. 두 번째 곡`,
  ]);
  expect(section('찬송가').getByText('첫 곡 (새찬송가 10장)')).toBeTruthy();
  expect(section('찬송가').getByText('10장 첫 곡')).toBeTruthy();
});

it('shows the list shapes on a section and kind with two or more items', () => {
  const song = (id: string, name: string): Service['order'][number] => ({
    id: createServiceItemId(id),
    kind: 'song',
    name,
    song: createSongId(id),
    slides: [],
  });
  const later: Service = {
    ...SERVICE,
    order: [
      {id: createServiceItemId(ID), kind: 'header', name: '첫 구역'},
      song('f144baf0-9751-4d7d-a743-4ab5d4d437a2', '첫 곡'),
      {
        id: createServiceItemId('f144baf0-9751-4d7d-a743-4ab5d4d437a4'),
        kind: 'header',
        name: '둘째 구역',
      },
      song('f144baf0-9751-4d7d-a743-4ab5d4d437a5', '셋째 곡'),
      song('f144baf0-9751-4d7d-a743-4ab5d4d437a6', '넷째 곡'),
    ],
  };
  render(<YoutubeTemplateHelp title={TITLE} service={later} />);
  expect(section('종류로 고르기').getByText('{첫 구역.곡.*}')).toBeTruthy();
  const listFormat = section('목록 모양');
  expect(listFormat.getByText('{둘째 구역.곡.*.번호.빈줄}')).toBeTruthy();
  expect(
    listFormat.getAllByText(/1\. 셋째 곡/).map(example => example.textContent),
  ).toEqual(['1. 셋째 곡\n2. 넷째 곡', '1. 셋째 곡\n\n2. 넷째 곡']);
});

it('keeps the syntax examples and hides all results when no service is open', () => {
  render(<YoutubeTemplateHelp title={TITLE} />);
  expect(
    screen
      .getAllByRole('region')
      .map(region => within(region).getByRole('heading').textContent),
  ).toEqual(SECTION_NAMES);
  expect(section('종류로 고르기').getByText('{구역.종류.*}')).toBeTruthy();
  expect(
    section('목록 모양').getByText('{구역.종류.*.번호.빈줄}'),
  ).toBeTruthy();
  expect(screen.queryByText('나오는 것')).toBeNull();
});
