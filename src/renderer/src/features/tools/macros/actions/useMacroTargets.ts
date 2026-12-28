import type {MacroTargetKind} from '@core/schema/tools/macroTargets';
import {macroTargetProblems} from '@core/macros';
import type {Macro} from '@core/schema/tools/macros';
import {useMedia} from '@renderer/platform/documents/media';
import {useLive} from '@renderer/session/live';
import {useScreenList} from '@renderer/platform/screens/useScreenList';
import {useMemo} from 'react';
import {useSettingsDocument} from '@renderer/platform/documents/useSettingsDocument';
import type {Notice} from '@renderer/ui/popups/notices';
import {buildMacroTargets} from './macroTargets';
import {useMediaDocument} from '../../useMediaDocument';

/**
 * The targets a 동작 can point at, or null until the documents they come from are
 * read.
 */
export function useMacroTargets(
  onProblem: ((notice: Notice) => void) | undefined,
  panelMacros?: readonly Macro[],
):
  | (ReturnType<typeof buildMacroTargets> & {
      readonly warnings: (
        macro: Macro,
      ) => ReadonlyArray<readonly MacroTargetKind[]>;
    })
  | null {
  const active =
    panelMacros === undefined ||
    panelMacros.some(item => item.actions.length > 0);
  const props = useSettingsDocument(
    active ? 'props' : null,
    '그래픽',
    onProblem,
  );
  const messages = useSettingsDocument(
    active ? 'messages' : null,
    '메시지',
    onProblem,
  );
  const timers = useSettingsDocument(
    active ? 'timers' : null,
    '타이머',
    onProblem,
  );
  const macros = useSettingsDocument(
    panelMacros === undefined ? 'macros' : null,
    '매크로',
    onProblem,
  );
  const screens = useScreenList(onProblem, active);
  const media = useMediaDocument(onProblem, active ? 'macro' : null);
  const missing = useMedia(view => view.missing);
  const layer = useLive(view => view.state?.layers.prop);
  return useMemo(() => {
    const items = panelMacros ?? macros?.value.macros;
    if (!props || !messages || !timers || !items || !screens || !media) {
      return null;
    }
    const source = {
      props: props.value,
      messages: messages.value,
      timers: timers.value,
      macros: {macros: items},
      screens,
      media: media.value,
    };
    const catalog = {
      ...source,
      screens: {screens},
      media: {
        ...media.value,
        items: media.value.items.filter(item => !missing?.has(item.id)),
      },
    };
    const activeProps =
      layer?.items?.map(item => item.propId) ?? (layer ? [layer.propId] : []);
    return {
      ...buildMacroTargets(source),
      warnings: macro => macroTargetProblems(macro, catalog, activeProps),
    };
  }, [
    props,
    messages,
    timers,
    macros,
    screens,
    media,
    missing,
    layer,
    panelMacros,
  ]);
}
