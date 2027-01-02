import {useContext, useEffect, useState, type JSX} from 'react';
import {DelayedBusyMark} from '@renderer/ui/tiles/BusyMark';
import {LoadReadinessContext} from '@renderer/ui/loadReadiness';
import {PropertyGroup} from '@renderer/ui/panels/PropertyRow';
import {ActionRow, CheckboxRow, ValueActionRow} from '../PreferenceRows';

import {developerModeEnabled} from '../usePreferenceEdits';
import type {PageProps} from './pageProps';

const VERSION_LOADING = '확인 중';

/** 정보: 버전, 문제 해결. */
export function AboutPage({edits}: PageProps): JSX.Element {
  const developerMode = developerModeEnabled(edits.preferences);
  const readiness = useContext(LoadReadinessContext);
  const [version, setVersion] = useState<string | null>(null);
  const [copied, setCopied] = useState<'idle' | 'done' | 'failed'>('idle');
  const [verbose, setVerbose] = useState(false);
  useEffect(() => {
    const api = window.llp?.window;
    if (api === undefined) return undefined;
    const readyLogging = developerMode ? readiness?.begin() : undefined;
    const readyInfo = readiness?.begin();
    let alive = true;
    if (developerMode) {
      api.verboseLogging().then(
        value => {
          if (alive) setVerbose(value);
          readyLogging?.();
        },
        () => readyLogging?.(),
      );
    }
    api.appInfo().then(
      info => {
        if (alive) setVersion(info.version);
        readyInfo?.();
      },
      () => {
        if (alive) setVersion('');
        readyInfo?.();
      },
    );
    return () => {
      alive = false;
      readyLogging?.();
      readyInfo?.();
    };
  }, [readiness, developerMode]);
  const copy = (): void => {
    const api = window.llp;
    if (api === undefined) return;
    api.window
      .diagnostics()
      .then(text => navigator.clipboard.writeText(text))
      .then(
        () => setCopied('done'),
        () => setCopied('failed'),
      );
  };
  return (
    <>
      <PropertyGroup>
        <ValueActionRow
          label="버전"
          action="업데이트 확인"
          onAction={() => window.llp?.update.check()}
          value={
            version ??
            (window.llp === undefined ? null : (
              <DelayedBusyMark label={VERSION_LOADING} />
            ))
          }
        />
      </PropertyGroup>
      {developerMode ? (
        <PropertyGroup title="문제 해결">
          <ActionRow
            label="기록 폴더"
            action="폴더 열기"
            onAction={() => window.llp?.window.openLogFolder()}
          />
          <ActionRow
            label="진단 정보"
            action="복사"
            result={
              copied === 'done'
                ? '복사했습니다.'
                : copied === 'failed'
                  ? '복사할 수 없습니다.'
                  : undefined
            }
            onAction={copy}
          />
          <CheckboxRow
            label="자세한 기록"
            title="앱을 다시 켜면 이 설정은 꺼집니다."
            checked={verbose}
            onChange={on => {
              setVerbose(on);
              window.llp?.window.setVerboseLogging(on);
            }}
          />
        </PropertyGroup>
      ) : null}
    </>
  );
}
