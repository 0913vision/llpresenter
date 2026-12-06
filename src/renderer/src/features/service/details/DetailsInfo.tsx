import {useMemo, type JSX} from 'react';
import {displayReference, withLiveBible} from '@core/bible';
import type {BiblePassage} from '@core/schema/bible/biblePassage';
import {
  isItemOfKind,
  type ServiceItemOf,
  type SlidesItem,
} from '@core/schema/services/service';
import type {SongId} from '@core/schema/common/ids';
import {useSettingsDocument} from '@renderer/platform/documents/useSettingsDocument';
import type {Report} from '@renderer/session/service/serviceEdit';
import {useSongDraft} from '@renderer/features/songs/draft';
import {Button} from '@renderer/ui/buttons/Button';
import {
  Properties,
  PropertyGroup,
  PropertyRow,
  PropertyValue,
} from '@renderer/ui/panels/PropertyRow';
import {LiturgyVersion} from '../editor/ItemTools';
import {useServiceSongMenu} from '../order/menu/useServiceSongMenu';
import styles from './DetailsInfo.module.css';
import {useShow} from '@renderer/session/show/showStore';
import {SONG_NOT_FOUND} from '@renderer/features/songs/library/readLibrarySong';

function SongSource({
  item,
  onOpenSong,
  report,
}: {
  readonly item: ServiceItemOf<'song'>;
  readonly onOpenSong: (songId: SongId) => void;
  readonly report: Report;
}): JSX.Element {
  const serviceId = useShow(view => view.serviceId);
  const {id, song: songId} = item;
  const library = useSongDraft(view => view.library);
  const target = useMemo(() => ({id, serviceId}), [id, serviceId]);
  const transfer = useServiceSongMenu(target, report);
  const song = library.find(entry => entry.id === songId);
  const reason = transfer.reason ?? (transfer.locked ? '저장 중' : undefined);
  return (
    <PropertyGroup title="원본">
      <PropertyValue
        label="곡"
        value={song?.title ?? '없는 곡'}
        action={
          <Button
            disabled={song === undefined}
            title={song === undefined ? SONG_NOT_FOUND : undefined}
            onClick={() => onOpenSong(songId)}
          >
            열기
          </Button>
        }
      />
      <div className={styles.actions}>
        <Button
          size="md"
          disabled={reason !== undefined}
          title={reason}
          onClick={transfer.save}
        >
          라이브러리에 저장…
        </Button>
      </div>
    </PropertyGroup>
  );
}

/** The passage the slides of an item were made of. */
function PassageSource({
  passage,
}: {
  readonly passage: BiblePassage;
}): JSX.Element {
  const bible = useSettingsDocument('bible', '성경', undefined);
  const translation = withLiveBible(bible?.value.translations ?? []).find(
    entry => entry.id === passage.translation,
  );
  return (
    <PropertyGroup title="원본">
      <PropertyValue label="구절" value={displayReference(passage.ref)} />
      <PropertyValue
        label="성경"
        value={translation?.name ?? passage.translation}
      />
    </PropertyGroup>
  );
}

/**
 * What the selected source is made of (원본) and, for a 예식문, its version
 * in this service. Nothing when there is neither.
 */
export function DetailsInfo({
  item,
  reason,
  onOpenSong,
  report,
}: {
  readonly item: SlidesItem | undefined;
  readonly reason: string | undefined;
  readonly onOpenSong: (songId: SongId) => void;
  readonly report: Report;
}): JSX.Element | null {
  const song = item !== undefined && isItemOfKind(item, 'song') ? item : null;
  const liturgy =
    item !== undefined && isItemOfKind(item, 'liturgy') ? item : null;
  const source =
    song !== null ? (
      <SongSource item={song} onOpenSong={onOpenSong} report={report} />
    ) : item !== undefined && 'passage' in item ? (
      <PassageSource passage={item.passage} />
    ) : null;
  if (liturgy === null && source === null) return null;
  return (
    <Properties className={styles.properties}>
      {liturgy === null ? null : (
        <PropertyGroup title="이번 예배">
          <PropertyRow label="예식문 버전">
            {() => (
              <LiturgyVersion
                item={liturgy}
                disabled={reason !== undefined}
                report={report}
              />
            )}
          </PropertyRow>
        </PropertyGroup>
      )}
      {source}
    </Properties>
  );
}
