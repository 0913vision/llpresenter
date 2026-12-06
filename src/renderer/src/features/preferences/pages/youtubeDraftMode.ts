export type YoutubeDraftMode = 'a' | 'b';

function developmentDraft(value: unknown): YoutubeDraftMode | undefined {
  return import.meta.env.MODE === 'development' &&
    (value === 'a' || value === 'b')
    ? value
    : undefined;
}

export const youtubeDraftMode = developmentDraft(
  import.meta.env.VITE_YT_EDIT_DRAFT,
);
export const youtubeTemplateDraftMode = developmentDraft(
  import.meta.env.VITE_YT_TEMPLATE_DRAFT,
);
