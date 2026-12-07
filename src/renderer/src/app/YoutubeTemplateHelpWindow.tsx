import {useEffect, type JSX} from 'react';
import {OpenYoutubeService} from '@renderer/features/preferences/pages/OpenYoutubeService';
import {useYoutube} from '@renderer/features/preferences/pages/useYoutube';
import {YoutubeTemplateHelp} from '@renderer/features/preferences/pages/YoutubeTemplateHelp';
import {IconButton} from '@renderer/ui/buttons/IconButton';
import {watchInputModality} from '@renderer/ui/keys/inputModality';
import {useUiZoomKeys} from './shell/uiZoomKeys';
import {useCloseKeys} from './useWindowKeyboard';
import frame from './PreferencesWindow.module.css';

const TITLE = '방송 템플릿 도움말';

function close(): void {
  window.llp?.window.control('close');
}

export function YoutubeTemplateHelpWindow(): JSX.Element {
  const {state} = useYoutube();
  useCloseKeys(close);
  useUiZoomKeys();
  useEffect(() => watchInputModality(window), []);
  useEffect(() => {
    const frame = requestAnimationFrame(() =>
      window.llp?.window.youtubeTemplateHelpReady(),
    );
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div className={frame.window}>
      <header className={frame.titlebar}>
        <span>{TITLE}</span>
        <div className={frame.controls}>
          <IconButton icon="x" label="닫기" onClick={close} />
        </div>
      </header>
      <OpenYoutubeService>
        {document => (
          <YoutubeTemplateHelp
            title={TITLE}
            service={document?.service}
            broadcastLink={
              state?.serviceId === document?.service.id
                ? state?.link
                : undefined
            }
          />
        )}
      </OpenYoutubeService>
    </div>
  );
}
