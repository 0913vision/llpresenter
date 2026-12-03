import {useEffect, useRef, useState, type JSX} from 'react';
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
import {useYoutube} from './useYoutube';
import styles from './YoutubePage.module.css';

type Connection = ReturnType<typeof useYoutube>;

/** Account, broadcast and service template settings. */
export function YoutubePage(): JSX.Element {
  const connection = useYoutube();
  return (
    <>
      <YoutubeAccount connection={connection} />
      <YoutubeDefaults connection={connection} />
      {connection.reason ? (
        <PropertyControl>
          <span role="alert" className={styles.error}>
            {connection.reason}
          </span>
        </PropertyControl>
      ) : null}
    </>
  );
}

function YoutubeAccount({
  connection,
}: {
  readonly connection: Connection;
}): JSX.Element {
  const {state, busy, run} = connection;
  const signedIn = state?.signedIn === true;
  const requestedStreams = useRef(false);
  useEffect(
    () => () => {
      requestedStreams.current = false;
    },
    [],
  );
  useEffect(() => {
    if (!signedIn) requestedStreams.current = false;
    if (signedIn && !busy && !requestedStreams.current) {
      requestedStreams.current = true;
      run({kind: 'listStreams'});
    }
  }, [signedIn, busy, run]);
  const canPickStream = !state?.broadcastId || state.lifecycle === 'complete';
  const streams = state?.streams ?? [];
  return (
    <PropertyGroup title="Google 계정">
      {signedIn ? (
        <>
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
          <PropertyRow label="스트림">
            {({controlId, labelId}) => (
              <div className={styles.actions}>
                <SelectMenu
                  id={controlId}
                  aria-labelledby={labelId}
                  menuLabel="스트림"
                  options={streams.map(({id, title}) => ({
                    value: id,
                    label: title || '자동 생성된 키',
                  }))}
                  value={state.streamId}
                  valueText={
                    streams.some(stream => stream.id === state.streamId)
                      ? undefined
                      : (state.streamName ?? '')
                  }
                  disabled={!canPickStream || busy || !streams.length}
                  onChange={streamId => run({kind: 'pickStream', streamId})}
                />
                <Button
                  size="md"
                  disabled={busy}
                  onClick={() => run({kind: 'listStreams', refresh: true})}
                >
                  새로 고침
                </Button>
              </div>
            )}
          </PropertyRow>
        </>
      ) : (
        <YoutubeSignIn connection={connection} />
      )}
    </PropertyGroup>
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
          로그인
        </Button>
      </PropertyControl>
    </>
  );
}
