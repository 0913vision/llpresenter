import type {LlpApi} from '@contracts/ipc/api';
import {mediaUrl} from '@contracts/ipc/mediaUrls';
import {themeFor, themeScreenOf} from '@core/theme';
import {pictureScreen} from '@renderer/pictures/slideDrawing';
import {useThemes} from '@renderer/platform/documents/themes';
import {previewMediaOf} from '@renderer/rendering/media/previewMedia';
import {pendingThumbnailDecodes} from '@renderer/ui/tiles/keptThumbnails';

/** The pictures the quick passage grid needs before it replaces an item. */
export function pendingPassagePictures(api: LlpApi): Promise<void> | undefined {
  const {themes, screens} = useThemes.getState();
  const theme = themeFor(themes, 'scripture');
  const layout = themeScreenOf(theme, pictureScreen(screens));
  if (layout === null) return undefined;
  const sources = layout.elements.flatMap(element =>
    element.kind === 'picture' ? [mediaUrl(element.media)] : [],
  );
  if (
    theme.background.kind === 'media' &&
    layout.elements.some(element => element.kind === 'background')
  ) {
    const url = previewMediaOf(api)?.peek(theme.background.media);
    if (url !== undefined) sources.push(url);
  }
  return pendingThumbnailDecodes(sources);
}
