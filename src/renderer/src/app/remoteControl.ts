import type {RemoteApi} from '@contracts/ipc/remote';
import {remoteCommands} from '@core/remote';
import {useLive, withLiveInput} from '@renderer/session/live';
import {outputTile} from '@renderer/session/show/show';
import {useShow} from '@renderer/session/show/showStore';
import {probeCommand, runCommandAt} from '@renderer/ui/keys/commandProbe';

/** Answers remote requests in the control window. */
export function startRemoteControl(api: RemoteApi): () => void {
  const stop = api.subscribe(request => {
    const {requestId, kind, id, slide} = request;
    if (kind === 'service') {
      const liveId = useLive.getState().state?.item?.id;
      const items = useShow
        .getState()
        .rows.filter(row => row.kind !== 'header')
        .map(row => ({
          id: row.id,
          title: row.title,
          kind: row.kind,
          live: row.id === liveId,
        }));
      api.reply({requestId, result: 'ran', items});
      return;
    }
    if (kind === 'item') {
      const view = useShow.getState();
      const row = view.rows.find(
        item => item.id === id && item.kind !== 'header',
      );
      if (row === undefined || id === undefined) {
        api.reply({requestId, result: 'unknown'});
        return;
      }
      const index = (slide ?? 1) - 1;
      if (view.tiles[id]?.[index] === undefined) {
        api.reply({
          requestId,
          result: 'unavailable',
          reason: '해당 슬라이드를 표시할 수 없습니다.',
        });
        return;
      }
      withLiveInput('remote', () => outputTile({itemId: id, index}));
      api.reply({requestId, result: 'ran'});
      return;
    }
    if (
      id === undefined ||
      !remoteCommands.some(command => command.id === id)
    ) {
      api.reply({requestId, result: 'unknown'});
      return;
    }
    const place =
      document.querySelector('[data-workspace-layout=show]') ??
      document.querySelector('[data-workspace-frame=show]');
    if (place === null) {
      api.reply({
        requestId,
        result: 'unavailable',
        reason:
          '진행 화면이 아직 준비되지 않았으므로 요청을 처리할 수 없습니다.',
      });
      return;
    }
    const probe = probeCommand(id, place);
    if (!probe.found) {
      api.reply({
        requestId,
        result: 'unavailable',
        reason: '지금은 요청을 실행할 수 없습니다.',
      });
      return;
    }
    if (probe.reason !== undefined) {
      api.reply({requestId, result: 'unavailable', reason: probe.reason});
      return;
    }
    api.reply({
      requestId,
      result: withLiveInput('remote', () => runCommandAt(id, place))
        ? 'ran'
        : 'unavailable',
    });
  });
  api.ready();
  return stop;
}
