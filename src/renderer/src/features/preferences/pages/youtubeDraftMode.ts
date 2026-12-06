export type YoutubeDraftMode = 'a' | 'b';

const draftSwitch: unknown = import.meta.env.VITE_YT_EDIT_DRAFT;

export const youtubeDraftMode: YoutubeDraftMode | undefined =
  import.meta.env.MODE === 'development' &&
  (draftSwitch === 'a' || draftSwitch === 'b')
    ? draftSwitch
    : undefined;
