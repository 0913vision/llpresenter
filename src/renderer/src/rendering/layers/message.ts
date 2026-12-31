import {messageTextForScreen} from '@core/overlays';
import {MESSAGE_BAND} from '@core/screens';
import type {LayerDefinition} from '../layer';
import {MessageBandView} from './messageBand';
import {OverlayTextView} from './overlayText';

/** The 메시지 layer. */
export const messageLayer: LayerDefinition = {
  kind: 'message',
  fades: 'message',
  create: parent => {
    const text = new OverlayTextView(parent);
    const band = new MessageBandView(parent, MESSAGE_BAND);
    return {
      render: (layers, frame) => {
        const shown =
          frame?.screen?.kind === 'stage'
            ? null
            : messageTextForScreen(layers.message, frame?.screen?.id);
        // NOTE(0913vision): Without a frame or a chosen style a 메시지 is
        // drawn in the 기본 band, as the spec says; a saved style draws as text.
        const asBand =
          frame?.messageStyle === undefined || frame.messageBand !== undefined;
        band.setBackground((frame?.messageBand ?? MESSAGE_BAND).background);
        const size = frame?.screen?.messageSize;
        band.setSize(size);
        band.show(asBand ? shown : null);
        const style = frame?.messageStyle;
        text.show(
          asBand ? null : shown,
          style === undefined || size === undefined || asBand
            ? style
            : {...style, size},
        );
      },
      rescale: scale => {
        text.rescale(scale);
        band.rescale(scale);
      },
      dispose: () => {
        text.dispose();
        band.dispose();
      },
    };
  },
};
