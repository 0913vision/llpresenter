import {expect, it, vi} from 'vitest';
import {parseMacroId} from '@core/schema/common/ids';
import {expectSuccess} from '@fixtures/core/schema/testHelpers';
import {saveFailedProblem} from '@core/schema/app/appProblem';
import {
  backupFailedCard,
  controlReloadedCard,
  graphicsRecoveredCard,
  launchFailedCard,
  macroDroppedCard,
  macroMissingTargetCard,
  ndiCard,
  protectionWriteCard,
  playlistFilesMissingCard,
  skippedFilesCard,
  waitingSavesCard,
} from '@renderer/app/notifications/problemNotices';

const TIME = '11:27';

it('names the affected playlists and counts the missing entries without actions', () => {
  const card = playlistFilesMissingCard({
    kind: 'playlist-files-missing',
    revision: 2,
    playlists: [
      {name: '예배 전', first: '첫 곡', count: 2},
      {name: '영상', first: '안내', count: 1},
    ],
    total: 2,
  });
  expect(card.title).toBe('파일이 없어 재생목록에서 항목을 뺐습니다.');
  expect(card.meta).toEqual(['‘예배 전’ 첫 곡 외 1개', '‘영상’ 안내']);
  expect(card.actions).toBeUndefined();
});
const MACRO_ID = expectSuccess(
  parseMacroId('c63a2e74-9a31-4c4d-8e5f-607182930415'),
);

it('names one skipped file and says it was skipped', () => {
  expect(skippedFilesCard(['themes.json'], TIME)).toEqual({
    key: 'file-skipped',
    kind: 'warning',
    icon: 'filex',
    title: '파일을 읽을 수 없습니다.',
    time: TIME,
    meta: ['themes.json', '건너뜀'],
  });
});

it('names the first skipped file and counts the others', () => {
  expect(
    skippedFilesCard(['themes.json', 'a1.llsong', 'b2.llsong'], TIME)?.meta,
  ).toEqual(['themes.json 외 2개', '건너뜀']);
});

it('gives no card when no file was skipped', () => {
  expect(skippedFilesCard([], TIME)).toBeNull();
});

it('explains a confirmed read failure and keeps the existing filename metadata', () => {
  expect(skippedFilesCard(['themes.json'], TIME, 'permission')).toMatchObject({
    title: '파일을 읽을 수 없습니다.',
    detail: '읽을 권한이 없습니다.',
    meta: ['themes.json', '건너뜀'],
  });
});

it('warns that a 매크로 was not applied, keyed by the 매크로', () => {
  expect(
    macroDroppedCard(
      {kind: 'macro-dropped', macroId: MACRO_ID, name: '예배 시작'},
      TIME,
    ),
  ).toEqual({
    key: `macro-dropped:${MACRO_ID}`,
    kind: 'warning',
    icon: 'macro',
    title: '매크로를 적용할 수 없습니다.',
    time: TIME,
    meta: ['예배 시작'],
  });
});

it('names a 매크로 without a name', () => {
  expect(
    macroDroppedCard({kind: 'macro-dropped', macroId: MACRO_ID, name: ''}, TIME)
      .meta,
  ).toEqual(['이름 없는 매크로']);
});

it('says one file cannot be saved, with 다시 시도', () => {
  const retry = vi.fn();
  const card = waitingSavesCard(
    saveFailedProblem('주일 예배', 1, 'disk-full'),
    {
      time: TIME,
      retry,
    },
  );
  expect(card).toMatchObject({
    key: 'save-failed',
    kind: 'warning',
    icon: 'warning',
    title: '변경 내용을 저장할 수 없습니다.',
    detail: '저장 공간이 부족합니다.',
    time: TIME,
    meta: ['주일 예배'],
  });
  expect(card.actions?.map(action => action.label)).toEqual(['다시 시도']);
  card.actions?.[0]?.onSelect();
  expect(retry).toHaveBeenCalledOnce();
});

it('names the oldest waiting file and counts the others', () => {
  expect(
    waitingSavesCard(saveFailedProblem('주일 예배', 3), {
      time: TIME,
      retry: () => undefined,
    }).meta,
  ).toEqual(['주일 예배 외 2개']);
});

it('warns that the backup location is unavailable, with its folder and what happened', () => {
  expect(backupFailedCard({kind: 'backup-failed', name: '백업'}, TIME)).toEqual(
    {
      key: 'backup-failed',
      kind: 'warning',
      icon: 'warning',
      title: '백업 위치를 쓸 수 없습니다.',
      time: TIME,
      meta: ['백업', '백업 안 함'],
    },
  );
});

it('tells that the control window loaded again, as information that closes by itself', () => {
  expect(controlReloadedCard(TIME)).toEqual({
    key: 'control-reloaded',
    kind: 'info',
    icon: 'refresh',
    title: '제어 창을 다시 불러왔습니다.',
    time: TIME,
    meta: ['출력은 그대로'],
  });
});

it('names what the launch could not prepare, with the log folder', () => {
  const openLogs = vi.fn();
  const card = launchFailedCard(
    {kind: 'launch-failed', tasks: ['outputs', 'pictures']},
    {time: TIME, openLogs},
  );
  expect(card).toMatchObject({
    key: 'launch-failed',
    kind: 'warning',
    title: '프로그램 시작 준비를 마칠 수 없습니다.',
    meta: ['출력 화면, 슬라이드 배경 그림'],
    actions: [{label: '기록 폴더 열기'}],
  });
  card.actions?.[0]?.onSelect();
  expect(openLogs).toHaveBeenCalledOnce();
});

it('names each NDI problem under its own key, with the capture window where it helps', () => {
  expect(ndiCard('ndi-runtime-missing')).toMatchObject({
    key: 'ndi-runtime-missing',
    kind: 'warning',
    title: 'NDI Runtime을 찾을 수 없으므로 NDI로 출력할 수 없습니다.',
    meta: ['캡처용 창을 사용할 수 있습니다.'],
  });
  expect(ndiCard('ndi-gpu-fallback')).toMatchObject({
    key: 'ndi-gpu-fallback',
    title: '하드웨어 가속으로 출력할 수 없으므로 일반 방식으로 출력합니다.',
  });
  expect(ndiCard('ndi-failed')).toMatchObject({
    key: 'ndi-failed',
    title: 'NDI 출력을 시작할 수 없습니다.',
    meta: ['캡처용 창으로 표시 중'],
  });
});

it('names the recovery record and the earlier versions apart when they cannot be saved', () => {
  expect(protectionWriteCard('k', 'record').title).toBe(
    '진행 복구 기록을 저장할 수 없습니다.',
  );
  expect(protectionWriteCard('k', 'copies').title).toBe(
    '백업을 저장할 수 없습니다.',
  );
});

it('says the window was drawn again, as information', () => {
  expect(graphicsRecoveredCard(TIME)).toEqual({
    key: 'graphics-recovered',
    kind: 'info',
    icon: 'refresh',
    title: '화면을 다시 그렸습니다.',
    time: TIME,
  });
});

it('names the macro and each missing kind once below the warning', () => {
  expect(
    macroMissingTargetCard(
      {
        kind: 'macro-missing-target',
        macroId: MACRO_ID,
        name: '찬양',
        targets: ['prop', 'prop', 'media'],
      },
      TIME,
    ),
  ).toMatchObject({
    kind: 'warning',
    title: '일부 동작을 실행할 수 없습니다.',
    meta: ['찬양, 그래픽을 찾을 수 없습니다. 미디어 파일을 찾을 수 없습니다.'],
  });
});
