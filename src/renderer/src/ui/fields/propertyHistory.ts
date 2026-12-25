import {createContext} from 'react';
import {textBoxHasKey} from './textEntry';

const STEP_PAUSE_MS = 600;

/** The key of the current arrow run is available only during its synchronous edit. */
export class PropertySteps {
  private last: {field: HTMLInputElement; time: number} | undefined;
  private sequence = 0;
  key: string | undefined;

  reset(): void {
    this.last = undefined;
  }

  step(field: HTMLInputElement, change: () => void): void {
    const time = performance.now();
    if (this.last?.field !== field || time - this.last.time > STEP_PAUSE_MS) {
      this.sequence++;
    }
    this.last = {field, time};
    this.key = `property:${this.sequence}`;
    try {
      change();
    } finally {
      this.key = undefined;
    }
  }
}

/** The editing surface and its history, supplied only to its property fields. */
export const PropertyHistory = createContext<{
  readonly steps: PropertySteps;
  readonly focus: () => void;
} | null>(null);

export function ownsPropertyHistory(target: EventTarget | null): boolean {
  return (
    !textBoxHasKey(target) ||
    (target instanceof Element &&
      target.hasAttribute('data-property-field') &&
      !hasPropertyDraft(target))
  );
}

export function hasPropertyDraft(target: EventTarget | null): boolean {
  return (
    target instanceof Element && target.hasAttribute('data-property-draft')
  );
}
