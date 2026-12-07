export {type FlushOutcome, closeStepAfter} from './closePolicy';
export {
  type DiagnosticsInfo,
  errorLinesOf,
  formatDiagnostics,
} from './diagnostics';
export {
  type LaunchBarTask,
  expectedEnd,
  isLaunchTaskCounted,
  launchFraction,
  launchOrder,
  launchTaskLabel,
  launchTaskName,
  learnedTimes,
} from './launch';
export {ioFailureText} from './ioFailureText';
export {UPDATE_RETRY_REASON, updateFailureText} from './updateReason';

export {inNotesZone, isNotesDrag, pastNotesZone} from './notesDock';
