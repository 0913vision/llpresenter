/** Reserve an undo while a delete is saving. A failed delete must never
 * fall through to an older step. Only one request can claim each save.
 */
export class PendingDelete {
  private latest: Promise<boolean> | undefined;
  private claimed = false;

  track(save: Promise<boolean>): void {
    this.claimed = false;
    this.latest = save;
    const clear = (): void => {
      if (this.latest === save) this.latest = undefined;
    };
    save.then(clear, clear);
  }

  get available(): boolean {
    return this.latest !== undefined && !this.claimed;
  }

  take(): Promise<boolean> | undefined {
    if (!this.latest) return undefined;
    if (this.claimed) return Promise.resolve(false);
    this.claimed = true;
    return this.latest.catch(() => false);
  }
}
