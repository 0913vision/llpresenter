import {followLatest} from '@core/common/followLatest';
import {optionValueAt} from '@renderer/ui/lists/optionValue';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
} from 'react';
import type {LibrarySong} from '@core/schema/services/contentDocuments';
import {hymnListLabel} from '@core/schema/songs/hymn';
import type {SongId} from '@core/schema/common/ids';
import {LIBRARY_SEARCH_LIMITS} from '@core/schema/songs/librarySearch';
import {Dialog} from '@renderer/ui/popups/Dialog';
import {ListRow} from '@renderer/ui/lists/ListRow';
import {TextField} from '@renderer/ui/fields/TextField';
import {isComposing} from '@renderer/ui/fields/ime';
import {hasModifier} from '@renderer/ui/keys/modifierKeys';
import styles from './SongPicker.module.css';
import {useReflow} from '@renderer/ui/panels/useReflow';
import {EmptyState} from '@renderer/ui/lists/EmptyState';
import {ListBox} from '@renderer/ui/lists/ListBox';

/** Chooses an existing library song for a service order. */
export function SongPicker({
  onChoose,
  onClose,
  score = false,
}: {
  readonly onChoose: (song: SongId) => void;
  readonly onClose: () => void;
  readonly score?: boolean;
}): JSX.Element {
  const [songs, setSongs] = useState<readonly LibrarySong[]>([]);
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<{
    readonly query: string;
    readonly ids: readonly SongId[];
  } | null>(null);
  const [selected, setSelected] = useState<string>();
  const listId = useId();
  useEffect(() => {
    const api = window.llp;
    if (api === undefined) return undefined;
    return followLatest(
      {
        read: () => api.songs.list(),
        subscribe: listener => api.songs.subscribeList(listener),
      },
      {
        apply: setSongs,
        failed: error => console.error('Could not read song list', error),
      },
    );
  }, []);
  useEffect(() => {
    const api = window.llp;
    const term = query.trim();
    if (term === '' || api === undefined) return undefined;
    let active = true;
    const search = async (): Promise<void> => {
      const ids: SongId[] = [];
      for (
        let offset = 0;
        offset < songs.length;
        offset += LIBRARY_SEARCH_LIMITS.max
      ) {
        const result = await api.library.search({
          query: term,
          ...(score ? {score: true as const} : {}),
          offset,
          limit: LIBRARY_SEARCH_LIMITS.max,
        });
        if (!active || result.query !== term) return;
        ids.push(...result.matches.map(match => match.songId));
        if (result.matches.length < LIBRARY_SEARCH_LIMITS.max) break;
      }
      if (active) setMatches({query: term, ids});
    };
    search().catch((error: unknown) => {
      if (active) setMatches({query: term, ids: []});
      console.error('Could not search songs', error);
    });
    return () => {
      active = false;
    };
  }, [query, songs, score]);
  const matchingIds = new Set(
    matches?.query === query.trim() ? matches.ids : [],
  );
  const shown = songs.filter(
    song =>
      Boolean(song.score) === score &&
      (query.trim() === '' || matchingIds.has(song.id)),
  );
  const listRoot = useRef<HTMLDivElement>(null);
  useReflow(listRoot, {
    ids: shown.map(song => song.id),
    selector: '[role="option"][data-value]',
    attribute: 'data-value',
    scope: query,
  });
  const choice =
    shown.find(song => song.id === selected) ??
    (query.trim() === '' ? undefined : shown.at(0));
  const choiceId = choice?.id;
  const optionId = (id: SongId): string => `${listId}-${id}`;
  useEffect(() => {
    if (choiceId !== undefined) {
      document
        .getElementById(`${listId}-${choiceId}`)
        ?.scrollIntoView({block: 'nearest'});
    }
  }, [choiceId, listId]);
  const fieldKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (isComposing(event) || hasModifier(event)) return;
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const current = shown.findIndex(song => song.id === choice?.id);
    const index =
      event.key === 'ArrowDown'
        ? Math.min(shown.length - 1, current + 1)
        : Math.max(0, current - 1);
    setSelected(shown[index]?.id);
  };
  const optionSong = (target: EventTarget | null): SongId | undefined => {
    const id = optionValueAt(target);
    return shown.find(song => song.id === id)?.id;
  };
  return (
    <Dialog
      title={score ? '악보 추가' : '곡 추가'}
      size="m"
      onCancel={onClose}
      primary={{
        label: '추가',
        disabled: choice === undefined,
        title:
          choice === undefined
            ? score
              ? '선택할 악보가 없습니다.'
              : '선택할 곡이 없습니다.'
            : undefined,
        onSelect: () => {
          if (choice !== undefined) onChoose(choice.id);
        },
      }}
    >
      <div ref={listRoot} className={styles.content}>
        <TextField
          aria-label={score ? '악보 검색' : '곡 검색'}
          role="combobox"
          aria-expanded={choice !== undefined}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={
            choice === undefined ? undefined : optionId(choice.id)
          }
          placeholder="제목, 가사, 초성"
          icon="search"
          clearable
          escapeClears={false}
          block
          value={query}
          onChange={value => {
            setSelected(undefined);
            setQuery(value);
          }}
          onKeyDown={fieldKeyDown}
        />
        <div
          className={styles.list}
          onDoubleClick={event => {
            const song = optionSong(event.target);
            if (song !== undefined) onChoose(song);
          }}
          onKeyDownCapture={event => {
            if (
              event.key !== 'Enter' ||
              isComposing(event) ||
              hasModifier(event)
            ) {
              return;
            }
            const song = optionSong(event.target);
            if (song !== undefined) {
              event.preventDefault();
              event.stopPropagation();
              onChoose(song);
            }
          }}
        >
          {query.trim() !== '' &&
          matches?.query === query.trim() &&
          shown.length === 0 ? (
            <EmptyState text="검색 결과 없음" />
          ) : null}
          <ListBox
            id={listId}
            label={score ? '라이브러리 악보 선택' : '라이브러리 곡 선택'}
            selected={choice?.id}
            onSelect={setSelected}
          >
            {shown.map(song => (
              <ListRow
                key={song.id}
                optionId={optionId(song.id)}
                value={song.id}
                title={song.title}
                titleSuffix={hymnListLabel(song.hymn)}
                icon={score ? 'score' : 'song'}
              />
            ))}
          </ListBox>
        </div>
      </div>
    </Dialog>
  );
}
