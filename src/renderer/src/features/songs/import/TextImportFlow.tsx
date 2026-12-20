import {useEffect, useRef, useState, type JSX} from 'react';
import type {LlpApi} from '@contracts/ipc/api';
import type {
  TextImportDraft,
  TextImportSource,
} from '@core/schema/songs/textImport';
import {
  defaultPreferences,
  type Preferences,
} from '@core/schema/app/preferences';
import {type Notice, warningNotice} from '@renderer/ui/popups/notices';
import {useLabels} from '@renderer/features/labels/labels';
import {openInLibrary} from '@renderer/session/prepTarget';
import {openImportedSong, requestLeaveSong, useSongDraft} from '../draft';
import {usePreferenceEdits} from '../../preferences/usePreferenceEdits';
import {ImportProgressDialog} from '@renderer/ui/popups/ImportProgressDialog';
import {useTextReadProgress} from './useTextReadProgress';
import {TextImportDialog} from './TextImportDialog';
import {TextImportEncodingDialog} from './TextImportEncodingDialog';
import type {TextEncoding} from './textEncodings';
import {type TextImportChoice} from './TextImportChoices';
import {songImportNotice} from './songImportNotice';

function defaultsOf(
  retry: {readonly defaults: Preferences['import']['txt']} | null,
): Preferences['import']['txt'] {
  return retry?.defaults ?? defaultPreferences.import.txt;
}

async function read(api: LlpApi, source: 'file' | 'clipboard') {
  const defaults = (await api.preferences.get()).import.txt;
  return {
    defaults,
    result: await api.textImport.read({source, encoding: defaults.encoding}),
  };
}

/** Coordinates reading, options preview dialog, and imported draft handoff. */
export function TextImportFlow({
  api,
  source,
  onDone,
  onProblem,
}: {
  readonly api: LlpApi;
  readonly source: 'file' | 'clipboard';
  readonly onDone: () => void;
  readonly onProblem: (notice: Notice) => void;
}): JSX.Element | null {
  const pending = useRef<ReturnType<typeof read> | null>(null);
  const {dialog, finish, suspended} = useTextReadProgress(api.textImport);
  const [input, setInput] = useState<{
    source: TextImportSource;
    defaults: Preferences['import']['txt'];
  } | null>(null);
  const labels = useLabels();
  const library = useSongDraft(view => view.library);
  const edit = (draft: TextImportDraft): void =>
    openInLibrary(() => {
      const title = openImportedSong(draft);
      onProblem(songImportNotice(title, 'song'));
      onDone();
    }, requestLeaveSong);
  const preferences = usePreferenceEdits(onProblem);
  const remember = (choice: TextImportChoice): void =>
    preferences.change(stored => ({
      ...stored,
      import: {...stored.import, txt: {...stored.import?.txt, ...choice}},
    }));
  const [retry, setRetry] = useState<{
    fileName: string | null;
    defaults: Preferences['import']['txt'];
  } | null>(null);
  const [reading, setReading] = useState(false);
  const latestRead = useRef(0);
  useEffect(
    () => () => {
      latestRead.current = -1;
    },
    [],
  );
  const readFailed = (): void =>
    onProblem(
      warningNotice('text-import:read', '텍스트를 가져오지 못했습니다.'),
    );
  const encode = (encoding: TextEncoding): void => {
    const ticket = ++latestRead.current;
    const isLatest = (): boolean => latestRead.current === ticket;
    setReading(true);
    api.textImport
      .read({source: 'file', encoding, again: true})
      .then(result => {
        if (!isLatest()) return;
        if (!result.ok || result.value === null) {
          throw new Error('The file could not be read again');
        }
        finish(false);
        const next = result.value;
        remember({encoding});
        setRetry(null);
        setInput(current => ({
          source: next,
          defaults: {...(current?.defaults ?? defaultsOf(retry)), encoding},
        }));
      })
      .catch((error: unknown) => {
        console.error('Text import read failed', error);
        if (isLatest()) {
          finish(true);
          readFailed();
        }
      })
      .finally(() => {
        if (isLatest()) setReading(false);
      });
  };
  useEffect(() => {
    let active = true;
    const isActive = (): boolean => active;
    const failed = (): void => {
      onProblem(
        warningNotice('text-import:read', '텍스트를 가져오지 못했습니다.'),
      );
      onDone();
    };
    pending.current ??= read(api, source);
    pending.current
      .then(({defaults, result}) => {
        if (!isActive()) return;
        finish(!result.ok);
        if (
          !result.ok &&
          source === 'file' &&
          result.error.reason === 'decode-failed'
        ) {
          setRetry({fileName: null, defaults});
        } else if (!result.ok) failed();
        else if (result.value === null) onDone();
        else setInput({source: result.value, defaults});
      })
      .catch((error: unknown) => {
        console.error('Text import read failed', error);
        if (isActive()) {
          finish(true);
          failed();
        }
      });
    return () => {
      active = false;
    };
  }, [api, source, onDone, onProblem, finish]);
  const progress =
    dialog === null ? null : (
      <ImportProgressDialog title="곡 불러오기" state={dialog} />
    );
  if (input === null) {
    return retry === null || suspended ? (
      progress
    ) : (
      <>
        <TextImportEncodingDialog
          fileName={retry.fileName}
          tried={retry.defaults.encoding}
          reading={reading}
          onRead={encode}
          onCancel={onDone}
        />
        {progress}
      </>
    );
  }
  return (
    <>
      <TextImportDialog
        api={api.textImport}
        source={input.source}
        defaults={input.defaults}
        labels={labels}
        library={library.filter(song => !song.score)}
        onProblem={onProblem}
        onRemember={remember}
        onEncoding={encode}
        reading={reading}
        suspended={suspended}
        onDiscard={onDone}
        onEdit={draft => {
          if (latestRead.current < 0 || !reading) edit(draft);
        }}
      />
      {progress}
    </>
  );
}
