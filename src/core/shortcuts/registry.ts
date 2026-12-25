import type {KeyBinding, KeyModifier} from '@core/schema/app/shortcuts';

/** A place of the app where a command is offered. */
export type CommandContext =
  | 'control'
  | 'show'
  | 'bibleFinder'
  | 'prep'
  | 'library'
  | 'screens'
  | 'import'
  | 'song'
  | 'songWindow'
  | 'service'
  | 'chips'
  | 'canvas'
  | 'search';
/**
 * How a command ranks against typing: `clear` and `zoom` commands keep running
 * where `normal` ones yield to a focused control or text field.
 */
export type CommandPriority = 'clear' | 'zoom' | 'normal';

interface ScopedBinding {
  readonly binding: KeyBinding;
  readonly contexts: readonly CommandContext[];
}

/**
 * A command that a key can run: its id, name, group, where it is offered,
 * default keys, priority, whether a held key repeats it, and whether it acts on
 * the output.
 */
export interface ShortcutCommand {
  readonly id: string;
  readonly name: string;
  readonly group: string;
  readonly contexts: readonly CommandContext[];
  readonly defaults: readonly KeyBinding[];
  readonly scopedBindings?: readonly ScopedBinding[];
  readonly priority: CommandPriority;
  /** Set to false when the command yields every key to a focused text field. */
  readonly textAllowed?: false;
  readonly repeat: boolean;
  readonly output: boolean;
}

const REORDER_CONTEXTS: readonly CommandContext[] = ['prep', 'song', 'library'];

type DefaultKey = string | readonly [string, readonly CommandContext[]];

type CommandDefinition = readonly [
  id: string,
  name: string,
  group: string,
  contexts: readonly CommandContext[],
  keys: readonly DefaultKey[],
];

const TEXT_FIELD_COMMANDS: ReadonlySet<string> = new Set([
  'list.moveFirst',
  'list.moveLast',
  'list.moveUp',
  'list.moveDown',
  'edit.duplicate',
  'clear.undo',
  'service.revealLive',
  'service.revealLibrary',
  'bible.splitEdit',
  'bible.attachPrevious',
  'bible.attachNext',
]);

function parseKey(key: string): KeyBinding {
  const parts = key.split(' ');
  const code = parts.pop() ?? '';
  const mods: KeyModifier[] = [];
  if (parts.includes('ctrl')) mods.push('ctrl');
  if (parts.includes('alt')) mods.push('alt');
  if (parts.includes('shift')) mods.push('shift');
  return {code, mods};
}

function command([
  id,
  name,
  group,
  contexts,
  keys,
]: CommandDefinition): ShortcutCommand {
  const scopedBindings: ScopedBinding[] = [];
  const defaults = keys.map(key => {
    if (typeof key === 'string') return parseKey(key);
    const [bindingText, contexts] = key;
    const binding = parseKey(bindingText);
    scopedBindings.push({binding, contexts});
    return binding;
  });
  return {
    id,
    name,
    group,
    contexts,
    defaults,
    ...(scopedBindings.length === 0 ? {} : {scopedBindings}),
    ...(TEXT_FIELD_COMMANDS.has(id) ? {textAllowed: false} : {}),
    priority:
      id === 'item.stop' || (id.startsWith('clear.') && id !== 'clear.undo')
        ? 'clear'
        : id.startsWith('ui.zoom')
          ? 'zoom'
          : 'normal',
    output:
      /^(clear|show|output|audio|stage)\./.test(id) ||
      id.startsWith('bible.recent') ||
      id === 'item.stop' ||
      [
        'service.nextItem',
        'service.previousItem',
        'service.revealLive',
        'media.nextBackground',
        'media.previousBackground',
      ].includes(id),
    // NOTE(0913vision): Moving a row is an editing key, so a held Alt+Up or
    // Alt+Down keeps moving it (spec 10, key repeat), as in PowerPoint.
    repeat:
      id.startsWith('ui.zoom') ||
      id.startsWith('stageEditor.move') ||
      id === 'list.moveUp' ||
      id === 'list.moveDown' ||
      id === 'service.nextItem' ||
      id === 'service.previousItem' ||
      id === 'service.revealLive',
  };
}

/** Current defaults, independent of the later user-supplied key map. */
export const shortcutCommands: readonly ShortcutCommand[] = (
  [
    [
      'show.next',
      '다음 슬라이드',
      '슬라이드',
      ['show'],
      ['ArrowRight', 'ArrowDown', 'Space', 'PageDown'],
    ],
    [
      'show.previous',
      '이전 슬라이드',
      '슬라이드',
      ['show'],
      ['ArrowLeft', 'ArrowUp', 'PageUp'],
    ],
    ['show.quickReturn', '이전 출력 복귀', '슬라이드', ['show'], []],
    ['show.first', '첫 슬라이드', '슬라이드', ['show'], ['Home']],
    ['show.last', '마지막 슬라이드', '슬라이드', ['show'], ['End']],
    [
      'service.nextItem',
      '다음 항목',
      '예배 순서',
      ['show'],
      ['ctrl ArrowDown'],
    ],
    [
      'service.previousItem',
      '이전 항목',
      '예배 순서',
      ['show'],
      ['ctrl ArrowUp'],
    ],
    [
      'service.revealLive',
      '출력 중인 항목 열기',
      '예배 순서',
      ['show'],
      ['ctrl KeyE'],
    ],
    [
      'service.revealLibrary',
      '라이브러리에서 열기',
      '예배 순서',
      ['show', 'prep'],
      ['ctrl KeyL'],
    ],
    ['service.switcher', '예배 열기', '예배 순서', ['control'], ['ctrl KeyO']],
    ['service.quickAdd', '항목 추가', '예배 순서', ['control'], []],
    ['show.black', '진행 모두 지우기', '슬라이드', ['show'], ['Period']],
    ['item.stop', '대기 화면', '지우기', ['control'], ['F1']],
    ['clear.all', '모두 지우기', '지우기', ['control'], ['F2']],
    ['clear.slide', '가사 지우기', '지우기', ['control'], ['F3']],
    ['clear.media', '미디어 지우기', '지우기', ['control'], ['F4']],
    ['clear.prop', '그래픽 지우기', '지우기', ['control'], ['F5']],
    ['clear.audio', '오디오 지우기', '지우기', ['control'], ['F6']],
    ['clear.message', '메시지 지우기', '지우기', ['control'], ['F7']],
    ['clear.undo', '되돌리기', '지우기', ['control'], []],
    ['stage.hideMessage', '무대 메시지 지우기', '지우기', ['control'], []],
    ['output.audience', '청중 화면 출력', '화면', ['control'], []],
    ['output.broadcast', '방송 화면 출력', '화면', ['control'], []],
    ['output.stage', '무대 화면 출력', '화면', ['control'], []],
    ['screens.redetect', '모니터 다시 찾기', '화면', ['control'], []],
    ['screens.showFallbackWindow', '창 보기', '화면', ['control'], []],
    ['panel.order', '예배 순서로', '패널 이동', ['show'], []],
    ['panel.slides', '슬라이드로', '패널 이동', ['show'], []],
    ['panel.quick', '빠른 실행으로', '패널 이동', ['show'], []],
    ['panel.preview', '미리보기로', '패널 이동', ['show'], []],
    ['panel.clear', '지우기로', '패널 이동', ['show'], []],
    ['panel.tools', '진행 도구로', '패널 이동', ['show'], []],
    ['panel.media', '미디어로', '패널 이동', ['show'], []],
    ['media.nextBackground', '다음 배경', '진행 도구', ['show'], []],
    ['media.previousBackground', '이전 배경', '진행 도구', ['show'], []],
    ['tools.showing', '표시 중', '진행 도구', ['show'], []],
    ['tools.audio', '오디오', '진행 도구', ['show'], []],
    ['tools.timers', '타이머', '진행 도구', ['show'], ['ctrl shift KeyC']],
    ['tools.messages', '메시지', '진행 도구', ['show'], ['ctrl KeyM']],
    ['tools.props', '그래픽', '진행 도구', ['show'], ['ctrl shift KeyP']],
    ['tools.macros', '매크로', '진행 도구', ['show'], []],
    ['tools.youtube', '유튜브', '진행 도구', ['show'], []],
    ['tools.actionPalette', '동작 팔레트', '진행 도구', ['show'], ['alt KeyC']],
    ['bible.focus', '성경 구절 찾기', '진행 도구', ['show'], ['ctrl KeyB']],
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(
      number =>
        [
          `bible.recent${number}`,
          `최근 성경 구절 ${number}`,
          '진행 도구',
          ['bibleFinder'],
          [`alt Digit${number % 10}`],
        ] as const,
    ),
    [
      'audio.playPause',
      '오디오 재생 또는 일시 정지',
      '진행 도구',
      ['control'],
      ['alt KeyP'],
    ],
    ['audio.next', '다음 곡', '진행 도구', ['control'], []],
    ['audio.previous', '이전 곡', '진행 도구', ['control'], []],
    ['audio.fadeOut', '오디오 페이드 아웃', '진행 도구', ['control'], []],
    ['stage.sendMessage', '무대 메시지 보내기', '진행 도구', ['show'], []],
    ['message.send', '메시지 보내기', '진행 도구', ['show'], []],
    ['audio.toggleRepeat', '오디오 반복', '진행 도구', ['control'], []],
    ['macro.new', '새 매크로', '진행 도구', ['show'], []],
    [
      'workspace.show',
      '진행',
      '작업 공간',
      ['control'],
      ['ctrl Digit1', ['ctrl KeyS', ['show', 'prep']]],
    ],
    [
      'workspace.prep',
      '준비',
      '작업 공간',
      ['control'],
      ['ctrl Digit2', 'ctrl KeyR'],
    ],
    [
      'workspace.library',
      '라이브러리',
      '작업 공간',
      ['control'],
      ['ctrl Digit3'],
    ],
    ['workspace.themes', '테마', '작업 공간', ['control'], ['ctrl Digit4']],
    ['bible.splitEdit', '절 나누기', '성경', ['show', 'prep'], ['ctrl KeyT']],
    [
      'workspace.screens',
      '화면 설정',
      '작업 공간',
      ['control'],
      ['ctrl alt Digit1'],
    ],
    [
      'workspace.media',
      '미디어',
      '작업 공간',
      ['control'],
      ['ctrl shift KeyV'],
    ],
    ['search.focus', '찾기', '찾기', ['control'], ['ctrl KeyF']],
    ['library.newSong', '새 곡', '준비 편집', ['control'], ['ctrl KeyN']],
    [
      'import.textFile',
      '텍스트 파일 가져오기',
      '준비 편집',
      ['control'],
      ['ctrl shift KeyI'],
    ],
    [
      'import.clipboard',
      '클립보드 텍스트 가져오기',
      '준비 편집',
      ['control'],
      [],
    ],
    ['service.new', '새 예배', '준비 편집', ['control'], []],
    [
      'service.importItems',
      '다른 예배에서 가져오기',
      '준비 편집',
      ['control'],
      [],
    ],
    [
      'service.saveAsTemplate',
      '예배를 템플릿으로 저장',
      '준비 편집',
      ['control'],
      [],
    ],
    [
      'edit.undo',
      '실행 취소',
      '준비 편집',
      ['song', 'service', 'screens'],
      ['ctrl KeyZ'],
    ],
    [
      'edit.redo',
      '다시 실행',
      '준비 편집',
      ['song', 'service', 'screens'],
      ['ctrl KeyY', 'ctrl shift KeyZ'],
    ],
    [
      'editor.newSlide',
      '새 슬라이드',
      '준비 편집',
      ['song'],
      ['ctrl KeyM', 'ctrl shift KeyN'],
    ],
    ['editor.labelMenu', '이름표 메뉴', '준비 편집', ['song'], ['ctrl KeyG']],
    [
      'chips.moveLeft',
      '이름표 왼쪽으로',
      '준비 편집',
      ['chips'],
      ['alt ArrowLeft'],
    ],
    [
      'chips.moveRight',
      '이름표 오른쪽으로',
      '준비 편집',
      ['chips'],
      ['alt ArrowRight'],
    ],
    [
      'list.moveUp',
      '위로 옮기기',
      '목록',
      ['control'],
      ['alt ArrowUp', ['ctrl ArrowUp', REORDER_CONTEXTS]],
    ],
    [
      'list.moveDown',
      '아래로 옮기기',
      '목록',
      ['control'],
      ['alt ArrowDown', ['ctrl ArrowDown', REORDER_CONTEXTS]],
    ],
    [
      'list.moveFirst',
      '맨 앞으로 옮기기',
      '목록',
      REORDER_CONTEXTS,
      ['ctrl shift ArrowUp'],
    ],
    [
      'list.moveLast',
      '맨 뒤로 옮기기',
      '목록',
      REORDER_CONTEXTS,
      ['ctrl shift ArrowDown'],
    ],
    [
      'edit.duplicate',
      '복제',
      '준비 편집',
      ['control'],
      ['ctrl KeyD', 'ctrl shift KeyD'],
    ],
    [
      'edit.delete',
      '삭제',
      '준비 편집',
      ['service', 'chips', 'canvas', 'song'],
      ['Delete'],
    ],
    ['import.save', '가져온 곡 저장', '준비 편집', ['import'], ['ctrl KeyS']],
    ['theme.save', '테마 저장', '테마', ['screens'], ['ctrl KeyS']],
    [
      'theme.saveAs',
      '테마 다른 이름으로 저장',
      '테마',
      ['screens'],
      ['ctrl shift KeyS'],
    ],
    ['songWindow.save', '곡 저장', '곡 편집', ['song'], ['ctrl KeyS']],
    [
      'songWindow.saveAs',
      '곡 다른 이름으로 저장',
      '곡 편집',
      ['song'],
      ['ctrl shift KeyS'],
    ],
    ['media.import', '미디어 가져오기', '준비 편집', ['control'], []],
    ['media.newPlaylist', '새 재생목록', '준비 편집', ['control'], []],
    [
      'media.newAudioPlaylist',
      '새 오디오 재생목록',
      '준비 편집',
      ['control'],
      [],
    ],
    ['media.relink', '다시 연결', '준비 편집', ['control'], []],
    ['import.pptx', 'PowerPoint 파일 가져오기', '준비 편집', ['control'], []],
    ['stageEditor.fit', '화면에 맞춤', '화면 설정 편집', ['control'], []],
    ['screens.identify', '모니터 번호 표시', '화면 설정 편집', ['control'], []],
    ['stageEditor.addElement', '요소 추가', '화면 설정 편집', ['control'], []],
    ['app.preferences', '환경설정', '창과 메뉴', ['control'], ['ctrl Comma']],
    ['app.quit', '종료', '창과 메뉴', ['control'], []],
    ['app.openLogs', '기록 폴더 열기', '창과 메뉴', ['control'], []],
    ['app.about', '버전 정보', '창과 메뉴', ['control'], []],
    ['app.checkUpdate', '업데이트 확인', '창과 메뉴', ['control'], []],
    ['window.minimize', '최소화', '창과 메뉴', ['control'], []],
    ['window.maximize', '최대화', '창과 메뉴', ['control'], []],
    [
      'ui.zoomIn',
      '화면 확대',
      '창과 메뉴',
      ['control'],
      ['ctrl Equal', 'ctrl shift Equal', 'ctrl NumpadAdd'],
    ],
    [
      'ui.zoomOut',
      '화면 축소',
      '창과 메뉴',
      ['control'],
      ['ctrl Minus', 'ctrl NumpadSubtract'],
    ],
    [
      'ui.zoomReset',
      '화면 확대 기본값',
      '창과 메뉴',
      ['control'],
      ['ctrl Digit0', 'ctrl Numpad0'],
    ],
    [
      'bible.nextVerse',
      '다음 성경 구절',
      '진행 도구',
      ['show'],
      ['shift ArrowRight'],
    ],
    [
      'bible.previousVerse',
      '이전 성경 구절',
      '진행 도구',
      ['show'],
      ['shift ArrowLeft'],
    ],
    [
      'bible.attachPrevious',
      '앞 절 붙이기',
      '진행 도구',
      ['show'],
      ['BracketLeft'],
    ],
    [
      'bible.attachNext',
      '다음 절 붙이기',
      '진행 도구',
      ['show'],
      ['BracketRight'],
    ],
    [
      'search.addToService',
      '예배 순서에 추가',
      '찾기',
      ['search'],
      ['ctrl Enter'],
    ],
    [
      'stageEditor.moveLeft',
      '요소 왼쪽으로 1px',
      '화면 설정',
      ['canvas'],
      ['ArrowLeft'],
    ],
    [
      'stageEditor.moveLeftLarge',
      '요소 왼쪽으로 10px',
      '화면 설정',
      ['canvas'],
      ['shift ArrowLeft'],
    ],
    [
      'stageEditor.moveRight',
      '요소 오른쪽으로 1px',
      '화면 설정',
      ['canvas'],
      ['ArrowRight'],
    ],
    [
      'stageEditor.moveRightLarge',
      '요소 오른쪽으로 10px',
      '화면 설정',
      ['canvas'],
      ['shift ArrowRight'],
    ],
    [
      'stageEditor.moveUp',
      '요소 위로 1px',
      '화면 설정',
      ['canvas'],
      ['ArrowUp'],
    ],
    [
      'stageEditor.moveUpLarge',
      '요소 위로 10px',
      '화면 설정',
      ['canvas'],
      ['shift ArrowUp'],
    ],
    [
      'stageEditor.moveDown',
      '요소 아래로 1px',
      '화면 설정',
      ['canvas'],
      ['ArrowDown'],
    ],
    [
      'stageEditor.moveDownLarge',
      '요소 아래로 10px',
      '화면 설정',
      ['canvas'],
      ['shift ArrowDown'],
    ],
  ] satisfies readonly CommandDefinition[]
).map(command);
