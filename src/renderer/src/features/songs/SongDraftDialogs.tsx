import type {JSX} from 'react';
import type {SongDocument} from '@core/schema/services/contentDocuments';
import {SONG_IMPORT_LIMITS} from '@core/schema/songs/songImport';
import {songSlidesOf} from '@core/schema/songs/song';
import {
  normalizeSongTitle,
  SONG_TITLE_LIMIT,
  songTitleReason,
  songWords,
} from '@core/songs';
import {NEWER_FILE_REASON} from '@renderer/platform/problemReasons';
import {AlertDialog} from '@renderer/ui/popups/AlertDialog';
import {countedMeta} from '@renderer/ui/text/countedMeta';
import {RenameDialog} from '@renderer/ui/popups/RenameDialog';
import {usageMeta} from '@renderer/ui/text/usageText';
import {
  ask,
  closeSongDraft,
  editSongTitle,
  overwriteSong,
  saveNewSong,
  saveSongAs,
  suggestedCopyTitle,
  useSongDraft,
} from './draft';
import {songTitleProblem} from './songDraftModel';

function unusedTitle(title: string, taken: ReadonlySet<string>): string | null {
  let number = 2;
  while (taken.has(`${title} (${number})`)) number++;
  const value = `${title} (${number})`;
  return value.length <= SONG_IMPORT_LIMITS.name ? value : null;
}

function run(work: Promise<boolean>, done: () => void): void {
  work.then(
    ok => {
      if (ok) done();
    },
    (error: unknown) => console.error('Could not save the song', error),
  );
}

/** A song with the same name is in the library already. */
function TakenDialog({
  document,
}: {
  readonly document: SongDocument;
}): JSX.Element {
  const saving = useSongDraft(view => view.saving);
  const library = useSongDraft(view => view.library);
  const title = useSongDraft(view =>
    normalizeSongTitle(view.draft?.song.title ?? ''),
  );
  const other = unusedTitle(
    title,
    new Set(
      library
        .filter(entry => entry.score === document.song.score)
        .map(entry => normalizeSongTitle(entry.title)),
    ),
  );
  const close = (): void => ask(null);
  const readOnly = document.access === 'readOnly';
  const words = songWords(document.song.score);
  const {updatedAt} = document.song;
  const slides = songSlidesOf(document.song);
  return (
    <AlertDialog
      icon={words.icon}
      title={`‘${title}’ ${words.object} 덮어쓰시겠습니까?`}
      meta={[
        words.name,
        ...countedMeta(slides.length, `슬라이드 ${slides.length}개`),
        ...(other === null ? [] : [`새 제목: ‘${other}’`]),
        ...(updatedAt === undefined
          ? []
          : [
              `${new Date(updatedAt).toLocaleDateString('ko-KR', {month: 'long', day: 'numeric'})} 수정`,
            ]),
      ]}
      onCancel={close}
      actions={[
        {
          label: `새 ${words.as} 저장`,
          disabled: saving || other === null,
          title:
            other === null
              ? `새 ${words.name}의 제목이 너무 깁니다.`
              : undefined,
          onSelect: () => {
            if (other === null) return;
            editSongTitle(other);
            run(saveNewSong({kind: 'new'}), close);
          },
        },
        {
          label: '덮어쓰기',
          primary: true,
          disabled: saving || readOnly,
          title: readOnly ? NEWER_FILE_REASON : undefined,
          onSelect: () =>
            run(
              saveNewSong({
                kind: 'overwrite',
                songId: document.song.id,
                baseRevision: document.revision,
              }),
              close,
            ),
        },
      ]}
    />
  );
}

/** The questions of saving the open song, and of leaving it unsaved. */
export function SongDraftDialogs(): JSX.Element | null {
  const {draft, question, saving, library} = useSongDraft();
  if (question === null || draft === null) return null;
  const close = (): void => ask(null);
  const title = draft.song.title;
  const words = songWords(draft.song.score);
  switch (question.kind) {
    case 'taken':
      return <TakenDialog document={question.document} />;
    case 'saveAs': {
      return (
        <RenameDialog
          title="다른 이름으로 저장"
          primaryLabel="저장"
          label={`${words.name} 제목`}
          name={suggestedCopyTitle()}
          rename={{
            maxLength: SONG_TITLE_LIMIT,
            commitsUnchanged: true,
            // NOTE(0913vision): 다른 이름으로 저장 makes a new song, so the
            // title of the song it comes from is taken too.
            validate: name =>
              songTitleReason(
                name,
                {id: '', score: draft.song.score},
                library.filter(entry => entry.score === draft.song.score),
              ),
            onCommit: saveSongAs,
            onClose: close,
          }}
        />
      );
    }
    case 'overwrite': {
      const used =
        library.find(entry => entry.id === draft.song.id)?.usedBy.length ?? 0;
      return (
        <AlertDialog
          icon={words.icon}
          title={`‘${title}’ ${words.object} 덮어쓰시겠습니까?`}
          meta={usageMeta(used, '예배')}
          onCancel={close}
          actions={[
            {
              label: '덮어쓰기',
              primary: true,
              disabled: saving,
              onSelect: () => run(overwriteSong(), close),
            },
          ]}
        />
      );
    }
    case 'leave': {
      const leave = (): void => {
        closeSongDraft();
        question.proceed();
      };
      // NOTE(0913vision): 저장 here follows the title rule of the editor's
      // 저장, so a song with a title it refuses is never sent to be saved.
      const refused = songTitleProblem(draft, library);
      const song =
        title.trim() === '' ? `이 ${words.name}` : `‘${title}’ ${words.name}`;
      return (
        <AlertDialog
          icon={words.icon}
          title={`${song}의 변경을 저장하시겠습니까?`}
          onCancel={close}
          actions={[
            {label: '저장 안 함', disabled: saving, onSelect: leave},
            {
              label: '저장',
              primary: true,
              disabled: saving || refused !== undefined,
              title: refused,
              onSelect: () =>
                run(
                  draft.document === null
                    ? saveNewSong({kind: 'new'})
                    : overwriteSong(),
                  leave,
                ),
            },
          ]}
        />
      );
    }
  }
}
