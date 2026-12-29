import {useEffect, useRef, useState, type JSX} from 'react';
import type {
  StudioAccount,
  YoutubeCommand,
} from '@core/schema/youtube/youtubeIpc';
import {DelayedBusyMark} from '@renderer/ui/tiles/BusyMark';
import {Button} from '@renderer/ui/buttons/Button';
import {SelectMenu} from '@renderer/ui/choices/SelectMenu';
import {TextField} from '@renderer/ui/fields/TextField';
import {
  PropertyControl,
  PropertyGroup,
  PropertyRow,
  PropertyValue,
} from '@renderer/ui/panels/PropertyRow';
import {YoutubeDefaults} from './YoutubeDefaults';
import {YoutubeServiceTemplates} from './YoutubeServiceTemplates';
import type {PreparedYoutubePage} from './prepareYoutubePage';
import {useYoutube} from './useYoutube';
import styles from './YoutubePage.module.css';

type Connection = ReturnType<typeof useYoutube>;
const STUDIO_STATUS: Readonly<Record<StudioAccount, string>> = {
  unknown: '로그인 여부 미확인',
  'signed-out': '로그인 필요',
  'signing-in': '로그인 창 열림',
  'signed-in': '로그인됨',
};

/** Account, broadcast and service template settings. */
export function YoutubePage({
  prepared,
}: {
  readonly prepared?: PreparedYoutubePage | undefined;
}): JSX.Element {
  const connection = useYoutube(prepared);
  const [initialAccount, setInitialAccount] = useState(
    prepared?.state?.signedIn === true,
  );
  if (initialAccount && !connection.state?.signedIn) setInitialAccount(false);
  return (
    <div className={styles.page}>
      <YoutubeAccount
        connection={connection}
        streamsPrepared={initialAccount}
      />
      <YoutubeDefaults
        connection={connection}
        prepared={initialAccount ? prepared : undefined}
      />
      <YoutubeServiceTemplates />
      {connection.state?.work?.signIn?.phase === 'running' ? (
        <PropertyControl>
          <DelayedBusyMark label="Google 계정 로그인 중" />
        </PropertyControl>
      ) : null}
      {connection.reason ? (
        <PropertyControl>
          <span role="alert" className={styles.error}>
            {connection.reason}
          </span>
        </PropertyControl>
      ) : null}
    </div>
  );
}

function YoutubeAccount({
  connection,
  streamsPrepared,
}: {
  readonly connection: Connection;
  readonly streamsPrepared: boolean;
}): JSX.Element {
  const {state, busy, run} = connection;
  const signedIn = state?.signedIn === true;
  const studioSignedIn = state?.studioAccount === 'signed-in';
  const requestedStreams = useRef(false);
  useEffect(() => {
    if (!signedIn) requestedStreams.current = false;
    if (signedIn && !streamsPrepared && !busy && !requestedStreams.current) {
      requestedStreams.current = true;
      run({kind: 'listStreams'});
    }
  }, [signedIn, streamsPrepared, busy, run]);
  return (
    <PropertyGroup title="Google 계정">
      {signedIn ? (
        <PropertyValue
          label="채널"
          value={state.channel ?? '없음'}
          action={
            <Button
              size="md"
              disabled={busy}
              onClick={() => run({kind: 'signOut'})}
            >
              로그아웃
            </Button>
          }
        />
      ) : (
        <YoutubeSignIn connection={connection} />
      )}
      <YoutubeStream
        key={signedIn ? 'signed-in' : 'signed-out'}
        connection={connection}
      />
      <PropertyValue
        label="YouTube Studio"
        value={STUDIO_STATUS[state?.studioAccount ?? 'unknown']}
        action={
          <Button
            size="md"
            disabled={busy || !state || state.studioAccount === 'signing-in'}
            onClick={() =>
              run({kind: studioSignedIn ? 'signOutStudio' : 'signInStudio'})
            }
          >
            {studioSignedIn ? '로그아웃' : '스튜디오 로그인…'}
          </Button>
        }
      />
    </PropertyGroup>
  );
}

function YoutubeStream({
  connection,
}: {
  readonly connection: Connection;
}): JSX.Element {
  const {state, busy, run} = connection;
  const [copiedStreamId, setCopiedStreamId] = useState<string>();
  const signedIn = state?.signedIn === true;
  const streamId = signedIn ? state.streamId : undefined;
  const streams = signedIn ? state.streams : [];
  const canPickStream = !state?.broadcastId || state.lifecycle === 'complete';
  const copyDisabledReason = !signedIn
    ? 'YouTube에 로그인하십시오.'
    : streamId
      ? undefined
      : '스트림을 선택하십시오.';
  function copy(field: Extract<YoutubeCommand, {kind: 'copyStream'}>['field']) {
    setCopiedStreamId(undefined);
    run({kind: 'copyStream', field}, () => setCopiedStreamId(streamId));
  }
  return (
    <>
      <PropertyRow label="스트림">
        {({controlId, labelId}) => (
          <SelectMenu
            id={controlId}
            aria-labelledby={labelId}
            menuLabel="스트림"
            options={streams.map(({id, title}) => ({
              value: id,
              label: title || '자동 생성된 키',
            }))}
            value={streamId}
            valueText={
              streams.some(stream => stream.id === streamId)
                ? undefined
                : ((signedIn ? state.streamName : undefined) ?? '')
            }
            disabled={!signedIn || !canPickStream || busy || !streams.length}
            onChange={streamId => {
              setCopiedStreamId(undefined);
              run({kind: 'pickStream', streamId});
            }}
            block
          />
        )}
      </PropertyRow>
      <PropertyControl>
        <div className={styles.streamActions}>
          <Button
            size="md"
            disabled={!signedIn || busy}
            onClick={() => {
              setCopiedStreamId(undefined);
              run({kind: 'listStreams', refresh: true});
            }}
          >
            새로 고침
          </Button>
          <Button
            size="md"
            disabled={busy || !streamId}
            title={copyDisabledReason}
            onClick={() => copy('key')}
          >
            키 복사
          </Button>
          <Button
            size="md"
            disabled={busy || !streamId}
            title={copyDisabledReason}
            onClick={() => copy('server')}
          >
            서버 주소 복사
          </Button>
          <span role="status" className={styles.result}>
            {copiedStreamId && copiedStreamId === streamId
              ? '복사했습니다.'
              : ''}
          </span>
        </div>
      </PropertyControl>
    </>
  );
}

function YoutubeSignIn({
  connection,
}: {
  readonly connection: Connection;
}): JSX.Element {
  const {state, busy, run} = connection;
  const [clientId, setClientId] = useState('');
  const [secret, setSecret] = useState('');
  return (
    <>
      <PropertyRow label="클라이언트 ID">
        {({controlId}) => (
          <TextField
            id={controlId}
            value={clientId}
            onChange={setClientId}
            disabled={busy}
            maxLength={256}
            autoComplete="off"
            block
          />
        )}
      </PropertyRow>
      <PropertyRow label="클라이언트 보안 비밀번호">
        {({controlId}) => (
          <input
            id={controlId}
            className={styles.password}
            type="password"
            value={secret}
            autoComplete="off"
            spellCheck={false}
            disabled={busy}
            maxLength={256}
            onChange={event => setSecret(event.target.value)}
          />
        )}
      </PropertyRow>
      <PropertyControl>
        <Button
          className={styles.endAction}
          size="md"
          variant="primary"
          disabled={busy || !state || !clientId.trim() || !secret.trim()}
          onClick={() => {
            setSecret('');
            run({
              kind: 'signIn',
              clientId: clientId.trim(),
              clientSecret: secret.trim(),
            });
          }}
        >
          로그인…
        </Button>
      </PropertyControl>
    </>
  );
}
