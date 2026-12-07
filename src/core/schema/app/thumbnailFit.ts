import * as v from 'valibot';

export const THUMBNAIL_FIT_COLUMNS = [3, 4, 5, 6] as const;
export type ThumbnailFitColumns = (typeof THUMBNAIL_FIT_COLUMNS)[number];
export const thumbnailFitSchema = v.exactOptional(
  v.nullable(v.picklist(THUMBNAIL_FIT_COLUMNS)),
);
