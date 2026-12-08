import {BUSY_MARK_DELAY} from '@renderer/ui/tiles/BusyMark';

const work = {
  broadcastSetup: [
    '방송 설정 중',
    '방송 설정을 완료하지 못했습니다.',
    'youtube',
  ],
  broadcastStart: [
    '방송 시작 중',
    '방송 시작을 완료하지 못했습니다.',
    'youtube',
  ],
  broadcastStop: [
    '방송 중단 중',
    '방송 중단을 완료하지 못했습니다.',
    'youtube',
  ],
  studioSignIn: [
    '스튜디오 로그인 중',
    '스튜디오 로그인을 완료하지 못했습니다.',
    'youtube',
  ],
  signIn: [
    'Google 계정 로그인 중',
    'Google 계정 로그인을 완료하지 못했습니다.',
    'youtubePreferences',
  ],
  serviceOpen: ['예배 여는 중', '예배를 열지 못했습니다.', 'servicePicker'],
  textImport: [
    '텍스트 가져오기 중',
    '텍스트를 가져오지 못했습니다.',
    'library',
  ],
  powerpoint: [
    'PowerPoint 가져오기 중',
    'PowerPoint 가져오기를 완료하지 못했습니다.',
    'library',
  ],
  powerpointImages: [
    'PowerPoint 이미지 가져오기 중',
    'PowerPoint 이미지 가져오기를 완료하지 못했습니다.',
    'show',
  ],
  media: [
    '미디어 가져오기 중',
    '미디어 가져오기를 완료하지 못했습니다.',
    'media',
  ],
  thumbnail: ['썸네일 분석 중', '썸네일 분석을 완료하지 못했습니다.', 'media'],
  library: [
    '라이브러리 불러오는 중',
    '라이브러리를 불러오지 못했습니다.',
    'library',
  ],
} as const;

export type WorkKind = keyof typeof work;
export type WorkPlace = (typeof work)[WorkKind][2];

export interface WorkEntry {
  readonly id: number;
  readonly label: string;
  readonly place: WorkPlace;
  readonly failed: boolean;
}

export interface WorkJob {
  done(): void;
  fail(): void;
}

interface JobState {
  readonly kind: WorkKind;
  phase: 'quiet' | 'running' | 'failed';
  timer: ReturnType<typeof setTimeout>;
}

/** Tracks jobs in start order. Repeated failures of one kind share a single acknowledgement. */
export class RunningWork {
  private sequence = 0;
  private readonly jobs = new Map<number, JobState>();
  private readonly listeners = new Set<() => void>();
  private snapshot: readonly WorkEntry[] = [];

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): readonly WorkEntry[] => this.snapshot;

  start(kind: WorkKind): WorkJob {
    const id = ++this.sequence;
    const job: JobState = {
      kind,
      phase: 'quiet',
      timer: setTimeout(() => {
        job.phase = 'running';
        this.publish();
      }, BUSY_MARK_DELAY),
    };
    this.jobs.set(id, job);
    const active = (): boolean => this.jobs.has(id) && job.phase !== 'failed';
    return {
      done: () => {
        if (!active()) return;
        clearTimeout(job.timer);
        this.jobs.delete(id);
        if (job.phase === 'running') this.publish();
      },
      fail: () => {
        if (!active()) return;
        clearTimeout(job.timer);
        const previousFailure = [...this.jobs.values()].some(
          entry => entry.kind === job.kind && entry.phase === 'failed',
        );
        if (previousFailure) this.jobs.delete(id);
        else job.phase = 'failed';
        this.publish();
      },
    };
  }

  acknowledge(id: number): WorkPlace | undefined {
    const job = this.jobs.get(id);
    if (job?.phase !== 'failed') return undefined;
    this.jobs.delete(id);
    this.publish();
    return work[job.kind][2];
  }

  private publish(): void {
    const groups = new Map<WorkKind, {id: number; count: number}>();
    const entries: WorkEntry[] = [];
    for (const [id, {kind, phase}] of this.jobs) {
      if (phase === 'failed') {
        const [, label, place] = work[kind];
        entries.push({id, label, place, failed: true});
      } else if (phase === 'running') {
        const group = groups.get(kind);
        if (group === undefined) groups.set(kind, {id, count: 1});
        else group.count += 1;
      }
    }
    for (const [kind, {id, count}] of groups) {
      const [running, , place] = work[kind];
      const label = count === 1 ? running : `${running} (${count}개)`;
      entries.push({id, label, place, failed: false});
    }
    this.snapshot = entries.sort((first, second) => first.id - second.id);
    for (const listener of this.listeners) listener();
  }
}

export const runningWork = new RunningWork();
