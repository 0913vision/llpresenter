import {
  layerKinds,
  type LayerKind,
  type LiveLayers,
} from '@core/schema/live/live';
import type {ClearEffect} from '@core/schema/live/clearFade';
import {MAX_ACTIVE_PROPS} from '@core/schema/live/overlayState';

type LayerOpacity = Partial<Record<LayerKind, number>>;
type PropItem = NonNullable<LiveLayers['prop']>['items'];

/** Retains only outgoing content for bounded clear effects, never an IPC snapshot. */
export class ClearFades {
  private previous: LiveLayers | null = null;
  private propOrder: readonly string[] = [];
  private readonly held = new Map<
    LayerKind,
    NonNullable<LiveLayers[LayerKind]>
  >();
  private readonly props = new Map<
    string,
    {item: NonNullable<PropItem>[number]; index: number}
  >();

  resolve(layers: LiveLayers, effects: readonly ClearEffect[], now: number) {
    const drawn = {...layers};
    const opacity: LayerOpacity = {};
    const propOpacity = new Map<string, number>();
    for (const kind of layerKinds) {
      const effect = effects.find(
        item => item.target.kind === 'layer' && item.target.layer === kind,
      );
      const gain = effect === undefined ? 0 : clearGain(effect, now);
      const previous = this.held.get(kind) ?? this.previous?.[kind];
      if (gain <= 0 || layers[kind] !== null || previous == null) {
        this.held.delete(kind);
      } else {
        this.held.set(kind, previous);
        Object.assign(drawn, {[kind]: previous});
        opacity[kind] = gain;
      }
    }
    const removed = effects.flatMap(effect => {
      if (effect.target.kind !== 'prop') return [];
      const {propId} = effect.target;
      const index = this.propOrder.indexOf(propId);
      const item = this.previous?.prop?.items?.find(
        item => item.propId === propId,
      );
      const held = this.props.get(propId)?.item ?? item;
      const value = held === undefined ? undefined : {item: held, index};
      const gain = clearGain(effect, now);
      if (
        value === undefined ||
        gain <= 0 ||
        layers.prop?.items?.some(item => item.propId === propId)
      ) {
        return [];
      }
      propOpacity.set(propId, gain);
      return [value];
    });
    this.props.clear();
    const capacity = Math.max(
      0,
      MAX_ACTIVE_PROPS - (layers.prop?.items?.length ?? 0),
    );
    for (const value of removed.slice(0, capacity)) {
      this.props.set(value.item.propId, value);
    }
    if (removed.length > 0 && opacity.prop === undefined) {
      const items = [...(layers.prop?.items ?? [])];
      const positions = new Map(this.propOrder.map((id, index) => [id, index]));
      for (const value of [...this.props.values()].sort(
        (a, b) => a.index - b.index,
      )) {
        const next = items.findIndex(
          item =>
            (positions.get(item.propId) ?? MAX_ACTIVE_PROPS) > value.index,
        );
        items.splice(next < 0 ? items.length : next, 0, value.item);
      }
      const first = items[0];
      if (first !== undefined) drawn.prop = {propId: first.propId, items};
    }
    this.previous = layers;
    this.propOrder = (drawn.prop?.items ?? [])
      .slice(0, MAX_ACTIVE_PROPS)
      .map(item => item.propId);
    return {
      layers: drawn,
      opacity,
      propOpacity,
      active: this.held.size + this.props.size > 0,
    };
  }

  dispose(): void {
    this.previous = null;
    this.propOrder = [];
    this.held.clear();
    this.props.clear();
  }
}

function clearGain(effect: ClearEffect, now: number): number {
  return Math.max(0, Math.min(1, 1 - (now - effect.since) / effect.durationMs));
}

/** The theme keeps its picture nodes, so only their opacity needs a fade. */
export function themePictureOpacity(
  effects: readonly ClearEffect[],
  now: number,
  cleared: boolean,
): number {
  if (!cleared) return 1;
  const effect = effects.find(entry => entry.target.kind === 'theme-pictures');
  return effect === undefined ? 0 : clearGain(effect, now);
}
