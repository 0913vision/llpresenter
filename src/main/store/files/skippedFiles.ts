import {
  APP_PROBLEM_LIMITS,
  fileSkippedProblem,
  type AppProblem,
  type AppProblemOf,
  type SkippedBackup,
} from '@core/schema/app/appProblem';
import type {IoFailureKind} from '@core/common/ioFailure';
import type {Logger} from '../../base/log';

/** A data file that couldn't be read, by its path. */
export interface SkippedFile {
  readonly file: string;
  readonly reasonKind?: IoFailureKind;
  readonly error?: {readonly reasonKind?: IoFailureKind};
}

/**
 * The skipped data files, a standing problem until the app
 * restarts, so windows that load later list them. At most
 * `APP_PROBLEM_LIMITS.listed` are kept; the rest are logged once.
 */
export class SkippedFiles {
  private readonly problems = new Map<string, AppProblemOf<'file-skipped'>>();
  private overflowLogged = false;

  constructor(private readonly log: Logger) {}

  canAdd(file: string): boolean {
    return (
      !this.problems.has(file) && this.problems.size < APP_PROBLEM_LIMITS.listed
    );
  }

  /** Keeps a skipped file once; returns its problem when it is new and fits. */
  addSkippedFile(
    file: string,
    reasonKind?: IoFailureKind,
    recovered?: Recovery,
  ): AppProblem | null {
    if (this.problems.has(file)) return null;
    if (this.problems.size >= APP_PROBLEM_LIMITS.listed) {
      if (!this.overflowLogged) {
        this.overflowLogged = true;
        this.log.warn('too many skipped data files to list', {file});
      }
      return null;
    }
    const problem = fileSkippedProblem(
      this.problems.size + 1,
      recovered ?? file,
      reasonKind,
    );
    this.problems.set(file, problem);
    return problem;
  }

  backupFor(id: string, kind: 'service' | 'song') {
    for (const {backup} of this.problems.values()) {
      if (
        backup?.id === id &&
        (backup.kind === 'service' ? 'service' : 'song') === kind
      ) {
        return backup;
      }
    }
    return undefined;
  }

  list(): readonly AppProblem[] {
    return [...this.problems.values()];
  }
}

interface Recovery {
  readonly name: string;
  readonly backup: SkippedBackup;
}

/** Where the skipped data files come from. */
export interface SkippedFileSources {
  /** The settings and media files, replayed to a new listener. */
  readonly settings: (listener: (skipped: SkippedFile) => void) => () => void;
  /** The songs, 예배 순서, 템플릿, labels, and preferences read at startup. */
  readonly content: Promise<readonly SkippedFile[]>;
  readonly recover?: (file: string) => Promise<Recovery | undefined>;
}

/**
 * Lists each skipped data file and announces it to the open windows once.
 *
 * @returns A function that stops listening.
 */
export function startSkippedFileProblems({
  skipped,
  sources,
  announce,
  log,
}: {
  readonly skipped: SkippedFiles;
  readonly sources: SkippedFileSources;
  readonly announce: (problem: AppProblem) => void;
  readonly log: Logger;
}): () => void {
  let stopped = false;
  const add = (
    {file, reasonKind, error}: SkippedFile,
    recovered?: Recovery,
  ): void => {
    if (stopped) return;
    const problem = skipped.addSkippedFile(
      file,
      reasonKind ?? error?.reasonKind,
      recovered,
    );
    if (problem !== null) announce(problem);
  };
  const delayed = new Map<string, SkippedFile>();
  let loading = sources.recover !== undefined;
  const stopSettings = sources.settings(file => {
    if (!loading) add(file);
    else if (delayed.size < APP_PROBLEM_LIMITS.listed) {
      delayed.set(file.file, file);
    }
  });
  const inspect = async (files: readonly SkippedFile[]) => {
    for (const file of files) {
      if (stopped) return;
      if (!sources.recover || !skipped.canAdd(file.file)) {
        add(file);
        continue;
      }
      const recovered = await sources
        .recover(file.file)
        .catch((error: unknown) => {
          log.error('Could not inspect skipped file backups', error);
          return undefined;
        });
      add(file, recovered);
    }
  };
  sources.content
    .then(inspect)
    .catch((error: unknown) => {
      log.error('could not list the skipped data files', error);
    })
    .finally(() => {
      loading = false;
      for (const file of delayed.values()) add(file);
      delayed.clear();
    });
  return () => {
    stopped = true;
    stopSettings();
  };
}
