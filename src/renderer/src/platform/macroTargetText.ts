import type {MacroTargetKind} from '@core/schema/tools/macroTargets';
import {MISSING_MEDIA_TIP} from './problemReasons';

const reasons: Readonly<Record<MacroTargetKind, string>> = {
  prop: '그래픽을 찾을 수 없습니다.',
  'message-template': '메시지를 찾을 수 없습니다.',
  screen: '화면을 찾을 수 없습니다.',
  media: MISSING_MEDIA_TIP,
  audio: '오디오를 찾을 수 없습니다.',
  'audio-playlist': '오디오 재생목록을 찾을 수 없습니다.',
  timer: '타이머를 찾을 수 없습니다.',
  macro: '매크로를 찾을 수 없습니다.',
};

export function macroTargetText(kinds: readonly MacroTargetKind[]): string {
  return [...new Set(kinds)].map(kind => reasons[kind]).join(' ');
}
