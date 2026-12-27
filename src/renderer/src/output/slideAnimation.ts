import {PUSH_EASING} from '@core/output';
import type {SlideTransition} from '@core/schema/slides/slideTransition';

type Direction = NonNullable<SlideTransition['dir']>;

// NOTE(0913vision): The wipe's edge is a ramp 0.97 of the screen wide. It starts
// at the far side with nothing revealed and ends with everything revealed, so a
// wipe changes the picture for exactly the time it is set to. The presenter's
// shader draws the same ramp.
const RAMP = 0.97;
const STEPS = 32;
const MASK_SCREENS = 4;

const TRAVEL: Readonly<Record<Direction, readonly [string, string]>> = {
  left: ['translateX(100%)', 'translateX(-100%)'],
  right: ['translateX(-100%)', 'translateX(100%)'],
  up: ['translateY(100%)', 'translateY(-100%)'],
  down: ['translateY(-100%)', 'translateY(100%)'],
};

/** Opaque on the side the new slide comes from, after a ramp in the middle. */
function wipeMask(direction: Direction): string {
  const from = 50 - (RAMP / MASK_SCREENS / 2) * 100;
  const length = (RAMP / MASK_SCREENS) * 100;
  const stops = Array.from({length: STEPS + 1}, (_, index) => {
    const t = index / STEPS;
    const alpha = t * t * (3 - 2 * t);
    return `rgba(0,0,0,${alpha.toFixed(5)}) ${(from + length * t).toFixed(3)}%`;
  });
  const to = {left: 'right', right: 'left', up: 'bottom', down: 'top'};
  return `linear-gradient(to ${to[direction]},${stops.join(',')})`;
}

/** The transition of one slide change on a page; it runs once. */
export class SlideAnimation {
  private animations: Animation[] = [];
  private readonly cleanup: Array<() => void> = [];

  constructor(private readonly route: 'whole' | 'contents' = 'whole') {}

  play(old: HTMLElement, next: HTMLElement, effect: SlideTransition): void {
    old.style.zIndex = '0';
    next.style.zIndex = '1';
    if (effect.kind === 'none') return;
    if (this.route === 'contents' && effect.kind !== 'fadeThrough') {
      const group = next.parentElement;
      if (group !== null) {
        group.style.isolation = 'isolate';
        next.style.mixBlendMode = 'plus-lighter';
        this.cleanup.push(() => {
          group.style.isolation = '';
          next.style.mixBlendMode = '';
        });
      }
    }
    const direction = effect.dir ?? 'left';
    const timing: KeyframeAnimationOptions = {
      duration: effect.sec * 1000,
      easing: effect.kind === 'push' ? PUSH_EASING : 'linear',
      fill: 'both',
    };
    switch (effect.kind) {
      case 'dissolve':
        if (this.route === 'contents') {
          this.animations.push(
            old.animate([{opacity: 1}, {opacity: 0}], timing),
          );
        }
        this.animations.push(
          next.animate([{opacity: 0}, {opacity: 1}], timing),
        );
        return;
      case 'fadeThrough':
        this.fadeThrough(old, next, timing);
        return;
      case 'push': {
        const [from, to] = TRAVEL[direction];
        this.animations = [
          old.animate([{transform: 'none'}, {transform: to}], timing),
          next.animate([{transform: from}, {transform: 'none'}], timing),
        ];
        return;
      }
      case 'wipe':
        if (this.route === 'contents') {
          this.wipe(old, {direction, timing}, 'outgoing');
        }
        this.wipe(next, {direction, timing}, 'incoming');
    }
  }

  async finished(): Promise<void> {
    await Promise.all(this.animations.map(animation => animation.finished));
  }

  cancel(): void {
    for (const animation of this.animations) animation.cancel();
    this.animations = [];
    for (const restore of this.cleanup.reverse()) restore();
    this.cleanup.length = 0;
  }

  private fadeThrough(
    old: HTMLElement,
    next: HTMLElement,
    timing: KeyframeAnimationOptions,
  ): void {
    const parent = next.parentElement;
    if (this.route === 'whole' && parent !== null) {
      const {backgroundColor} = parent.style;
      parent.style.backgroundColor =
        next.style.getPropertyValue('--output-background') ||
        'var(--output-black)';
      this.cleanup.push(() => {
        parent.style.backgroundColor = backgroundColor;
      });
    }
    this.animations.push(
      old.animate(
        [{opacity: 1}, {opacity: 0, offset: 0.5}, {opacity: 0}],
        timing,
      ),
      next.animate(
        [{opacity: 0}, {opacity: 0, offset: 0.5}, {opacity: 1}],
        timing,
      ),
    );
  }

  /** Moves a mask across the new slide while the slide itself stays in place. */
  private wipe(
    next: HTMLElement,
    {
      direction,
      timing,
    }: {
      readonly direction: Direction;
      readonly timing: KeyframeAnimationOptions;
    },
    side: 'outgoing' | 'incoming',
  ): void {
    const horizontal = direction === 'left' || direction === 'right';
    const axis = horizontal ? 'X' : 'Y';
    const backward = direction === 'right' || direction === 'down';
    const wrapper = next.ownerDocument.createElement('div');
    Object.assign(wrapper.style, {
      position: 'absolute',
      top: '0',
      left: '0',
      width: horizontal ? `${MASK_SCREENS * 100}%` : '100%',
      height: horizontal ? '100%' : `${MASK_SCREENS * 100}%`,
      zIndex: next.style.zIndex,
      mixBlendMode: next.style.mixBlendMode,
      maskImage: wipeMask(direction),
      willChange: 'transform',
      pointerEvents: 'none',
    });
    if (side === 'outgoing') {
      wrapper.style.maskImage += ',linear-gradient(black,black)';
      wrapper.style.maskComposite = 'exclude';
    }
    const {width, height, willChange, mixBlendMode} = next.style;
    next.style.mixBlendMode = '';
    next.parentNode?.insertBefore(wrapper, next);
    wrapper.append(next);
    next.style.width = horizontal ? `${100 / MASK_SCREENS}%` : '100%';
    next.style.height = horizontal ? '100%' : `${100 / MASK_SCREENS}%`;
    next.style.willChange = 'transform';
    this.cleanup.push(() => {
      Object.assign(next.style, {width, height, willChange, mixBlendMode});
      wrapper.replaceWith(next);
    });
    // NOTE(0913vision): The ramp starts this many screens into the mask. It
    // travels from just past the far side of the screen to just past the near one.
    const ramp = MASK_SCREENS / 2 - RAMP / 2;
    const shifts = [ramp - 1, ramp + RAMP].map(value =>
      backward ? MASK_SCREENS - 1 - value : value,
    );
    this.animations.push(
      wrapper.animate(
        shifts.map(value => ({
          transform: `translate${axis}(${(-value / MASK_SCREENS) * 100}%)`,
        })),
        timing,
      ),
      next.animate(
        shifts.map(value => ({
          transform: `translate${axis}(${value * 100}%)`,
        })),
        timing,
      ),
    );
  }
}
