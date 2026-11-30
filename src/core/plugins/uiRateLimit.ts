const UI_MESSAGES_PER_SECOND = 50;
const SECOND_MS = 1000;

/** Caps accepted messages in any one-second interval. */
export class UiRateLimit {
  private readonly accepted: number[] = [];
  private lastWarning = -Infinity;

  accept(now: number): boolean {
    const cutoff = now - SECOND_MS;
    while ((this.accepted[0] ?? Infinity) <= cutoff) this.accepted.shift();
    if (this.accepted.length >= UI_MESSAGES_PER_SECOND) return false;
    this.accepted.push(now);
    return true;
  }

  shouldWarn(now: number): boolean {
    if (now - this.lastWarning < SECOND_MS) return false;
    this.lastWarning = now;
    return true;
  }
}
