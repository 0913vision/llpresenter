export const MACRO_TARGET_KINDS = [
  'prop',
  'message-template',
  'screen',
  'media',
  'audio',
  'audio-playlist',
  'timer',
  'macro',
] as const;
export type MacroTargetKind = (typeof MACRO_TARGET_KINDS)[number];
