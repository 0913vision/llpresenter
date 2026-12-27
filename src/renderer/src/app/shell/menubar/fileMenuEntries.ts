import {preferencesEntry} from './helpMenuEntries';
import {NOT_IN_THIS_WINDOW} from '@renderer/platform/problemReasons';
import {menuSeparator} from '@renderer/ui/menus/menuRows';
import {shortcutText} from '@renderer/ui/keys/commandBindings';
import type {TextImportReadRequest} from '@core/schema/songs/textImport';
import type {ServiceActionEntries} from '@renderer/features/service/list/useServiceActions';
import {
  menuAvailability,
  type MenuEntry,
  type MenuItem,
} from '@renderer/ui/menus/menuModel';

type ImportText = (
  source:
    | TextImportReadRequest['source']
    | 'powerpoint'
    | 'powerpoint-images'
    | 'score',
) => void;

interface FileMenuInput {
  readonly bundle:
    | {
        songs: Array<import('@core/schema/common/ids').SongId>;
        hasService: boolean;
        run: (
          operation: import('@core/schema/services/bundle').BundleOperation,
        ) => void;
      }
    | undefined;
  readonly service: ServiceActionEntries;
  readonly onImportText: ImportText | undefined;
  readonly onNewSong: (() => void) | undefined;
  readonly onNewHymn: (() => void) | undefined;
  readonly onOpenService: (() => void) | undefined;
  readonly clipboard: 'checking' | 'empty' | 'ready';
  readonly media: MenuItem;
}

function textImportRow(
  input: FileMenuInput,
  source: TextImportReadRequest['source'],
): MenuItem {
  const {onImportText, clipboard} = input;
  return {
    kind: 'item',
    id: `import:${source}`,
    label: source === 'file' ? '텍스트 파일…' : '클립보드 텍스트…',
    busyLabel:
      onImportText !== undefined &&
      source === 'clipboard' &&
      clipboard === 'checking'
        ? '확인 중'
        : undefined,
    command: source === 'file' ? 'import.textFile' : 'import.clipboard',
    meta: shortcutText(
      source === 'file' ? 'import.textFile' : 'import.clipboard',
    ),
    ...menuAvailability(
      onImportText === undefined
        ? NOT_IN_THIS_WINDOW
        : source === 'file' || clipboard === 'ready'
          ? undefined
          : clipboard === 'checking'
            ? '확인 중'
            : '텍스트를 가져오지 못했습니다. 텍스트를 복사한 뒤 다시 가져오십시오.',
    ),
    onSelect: () => onImportText?.(source),
  };
}

/** The rows of the 파일 menu. */
export function fileMenuEntries(input: FileMenuInput): readonly MenuEntry[] {
  const {service, media} = input;
  return [
    {
      kind: 'item',
      id: 'new-song',
      label: '새 곡',
      command: 'library.newSong',
      ...menuAvailability(
        input.onNewSong === undefined ? NOT_IN_THIS_WINDOW : undefined,
      ),
      onSelect: () => input.onNewSong?.(),
    },
    {
      kind: 'item',
      id: 'new-hymn',
      label: '새 찬송가…',
      ...menuAvailability(
        input.onNewHymn === undefined ? NOT_IN_THIS_WINDOW : undefined,
      ),
      onSelect: () => input.onNewHymn?.(),
    },
    {...service.newService, command: 'service.new', icon: undefined},
    {
      kind: 'item',
      id: 'open-service',
      label: '예배 열기…',
      command: 'service.switcher',
      meta: shortcutText('service.switcher'),
      ...menuAvailability(
        input.onOpenService === undefined
          ? '지금은 예배를 열 수 없습니다.'
          : undefined,
      ),
      onSelect: () => input.onOpenService?.(),
    },
    service.versions,
    {
      kind: 'item',
      id: 'import',
      label: '가져오기',
      submenu: [
        textImportRow(input, 'file'),
        {
          kind: 'item',
          id: 'import-bundle',
          label: '묶음 파일…',
          ...menuAvailability(input.bundle ? undefined : NOT_IN_THIS_WINDOW),
          onSelect: () => input.bundle?.run({kind: 'import'}),
        },
        {...media, command: 'media.import'},
        textImportRow(input, 'clipboard'),
        {
          ...service.importItems,
          command: 'service.importItems',
          label: '다른 예배…',
          icon: undefined,
        },
        menuSeparator('powerpoint'),
        {
          kind: 'item',
          id: 'powerpoint-slides',
          label: 'PowerPoint에서 곡 가져오기…',
          command: 'import.pptx',
          meta: shortcutText('import.pptx'),
          ...menuAvailability(
            input.onImportText === undefined ? NOT_IN_THIS_WINDOW : undefined,
          ),
          onSelect: () => input.onImportText?.('powerpoint'),
        },
        {
          kind: 'item',
          id: 'powerpoint-images',
          label: 'PowerPoint를 이미지로 가져오기…',
          ...menuAvailability(
            input.onImportText === undefined ? NOT_IN_THIS_WINDOW : undefined,
          ),
          onSelect: () => input.onImportText?.('powerpoint-images'),
        },
        {
          kind: 'item',
          id: 'score',
          label: '악보 가져오기…',
          ...menuAvailability(
            input.onImportText === undefined ? NOT_IN_THIS_WINDOW : undefined,
          ),
          onSelect: () => input.onImportText?.('score'),
        },
      ],
    },
    menuSeparator('export'),
    {
      kind: 'item',
      id: 'export',
      label: '내보내기',
      submenu: [
        {
          kind: 'item',
          id: 'export-service',
          label: '예배…',
          ...menuAvailability(
            input.bundle?.hasService ? undefined : '열린 예배가 없습니다.',
          ),
          onSelect: () => input.bundle?.run({kind: 'service'}),
        },
        {
          kind: 'item',
          id: 'export-songs',
          label: '곡…',
          ...menuAvailability(
            input.bundle?.songs.length ? undefined : '곡을 선택하십시오.',
          ),
          onSelect: () =>
            input.bundle?.run({kind: 'songs', songs: input.bundle.songs}),
        },
      ],
    },
    {
      ...service.saveTemplate,
      command: 'service.saveAsTemplate',
      label: '예배를 템플릿으로 저장…',
      icon: undefined,
    },
    menuSeparator('preferences'),
    preferencesEntry(),
  ];
}
