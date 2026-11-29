import {useState, type JSX} from 'react';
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
  const [clientId, setClientId] = useState('');
  const [secret, setSecret] = useState('');
  const signedIn = state?.signedIn === true;
  const canPickStream = !state?.broadcastId || state.lifecycle === 'complete';
  const streams = state?.streams ?? [];
  return (
    <PropertyGroup title="Google 계정">
      <PropertyRow label="클라이언트 ID">
        {({controlId}) => (
          <TextField
            id={controlId}
            value={signedIn ? (state.clientId ?? '') : clientId}
            onChange={setClientId}
            readOnly={signedIn}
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
            disabled={busy || signedIn}
            maxLength={256}
            onChange={event => setSecret(event.target.value)}
          />
        )}
      </PropertyRow>
      <PropertyRow label="Google 계정">
        {({controlId}) =>
          signedIn ? (
            <Button
              id={controlId}
              aria-label="로그아웃"
              size="md"
              disabled={busy}
              onClick={() => run({kind: 'signOut'}, () => setClientId(''))}
            >
              로그아웃
            </Button>
          ) : (
            <Button
              id={controlId}
              aria-label="로그인"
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
          )
        }
      </PropertyRow>
      <PropertyValue label="채널" value={state?.channel ?? '없음'} />
      <PropertyRow label="스트림">
        {({controlId, labelId}) => (
          <div className={styles.actions}>
            <SelectMenu
              id={controlId}
              aria-labelledby={labelId}
              menuLabel="스트림"
              options={streams.map(({id, title}) => ({
                value: id,
                label: title || id,
              }))}
              value={signedIn ? state.streamId : undefined}
              valueText={
                signedIn &&
                !streams.some(stream => stream.id === state.streamId)
                  ? state.streamId
                  : undefined
              }
              disabled={!signedIn || !canPickStream || busy}
              onOpen={() => {
                if (streams.length === 0) run({kind: 'listStreams'});
              }}
              onChange={streamId => {
                run({kind: 'pickStream', streamId});
              }}
            />
            <Button
              size="md"
              disabled={busy || !signedIn}
              onClick={() => {
                run({kind: 'listStreams'});
              }}
            >
              새로 고침
            </Button>
          </div>
        )}
      </PropertyRow>
    </PropertyGroup>
  );
}
