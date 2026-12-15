type StepTiming = readonly [
  step: string,
  milliseconds: readonly [number, number],
];

export class StudioTimeline {
  private readonly steps: StepTiming[] = [];

  constructor(private readonly started = performance.now()) {}

  start(step: string): () => void {
    const start = performance.now();
    return () => this.record(step, start, performance.now());
  }

  record(step: string, start: number, end = start): void {
    this.steps.push([
      step,
      [Math.round(start - this.started), Math.round(Math.max(0, end - start))],
    ]);
  }

  mark(step: string): void {
    this.record(step, performance.now());
  }

  async time<T>(step: string, work: () => Promise<T>): Promise<T> {
    const finish = this.start(step);
    try {
      return await work();
    } finally {
      finish();
    }
  }

  scoped(prefix: string): StudioTiming {
    return {
      time: (step, work) => this.time(`${prefix}.${step}`, work),
      record: (step, start, end) =>
        this.record(`${prefix}.${step}`, start, end),
      mark: step => this.mark(`${prefix}.${step}`),
    };
  }

  snapshot() {
    return {
      steps: this.steps.toSorted((a, b) => a[1][0] - b[1][0]),
      total: Math.round(performance.now() - this.started),
    };
  }
}

export type StudioTiming = Pick<StudioTimeline, 'time' | 'record' | 'mark'>;
