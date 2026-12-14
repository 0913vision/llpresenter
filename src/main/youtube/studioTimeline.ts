type StepTiming = readonly [
  step: string,
  milliseconds: readonly [number, number],
];

export class StudioTimeline {
  private readonly steps: StepTiming[] = [];

  constructor(private readonly started = performance.now()) {}

  start(step: string): () => void {
    const start = performance.now();
    return () => {
      const end = performance.now();
      this.steps.push([
        step,
        [Math.round(start - this.started), Math.round(end - start)],
      ]);
    };
  }

  mark(step: string): void {
    this.steps.push([step, [Math.round(performance.now() - this.started), 0]]);
  }

  async time<T>(step: string, work: () => Promise<T>): Promise<T> {
    const finish = this.start(step);
    try {
      return await work();
    } finally {
      finish();
    }
  }

  snapshot() {
    return {
      steps: this.steps.toSorted((a, b) => a[1][0] - b[1][0]),
      total: Math.round(performance.now() - this.started),
    };
  }
}
