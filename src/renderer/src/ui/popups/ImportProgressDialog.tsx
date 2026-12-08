import {Spinner} from '@renderer/ui/tiles/Spinner';
import {Button} from '@renderer/ui/buttons/Button';
import {Dialog} from '@renderer/ui/popups/Dialog';
import {Progress} from '@renderer/ui/tiles/StatusMarks';
import styles from './ImportProgressDialog.module.css';

/** The progress and result presented by the same import dialog. */
export type ImportProgressDialogState =
  | {
      readonly kind: 'progress';
      readonly fileName: string;
      readonly value: number | null;
      readonly label: string;
      readonly cancel: (() => void) | undefined;
      readonly background: () => void;
    }
  | {
      readonly kind: 'result';
      readonly title: string;
      readonly meta: string | undefined;
      readonly acknowledge: () => void;
    };

function ignoreEscape(): void {
  return undefined;
}

/** Shows the import progress or its result. */
export function ImportProgressDialog({
  title,
  state,
}: {
  readonly title: string;
  readonly state: ImportProgressDialogState;
}) {
  const running = state.kind === 'progress';
  return (
    <Dialog
      title={title}
      size="s"
      onCancel={running ? ignoreEscape : state.acknowledge}
      initialFocus={running ? 'surface' : 'primary'}
      hideClose
      cancelLabel={null}
      bodyClassName={styles.body}
      footerStart={
        running ? (
          <Button
            size="md"
            disabled={state.cancel === undefined}
            onClick={state.cancel}
          >
            취소
          </Button>
        ) : undefined
      }
      primary={
        running
          ? {label: '백그라운드에서 계속', onSelect: state.background}
          : {label: '확인', onSelect: state.acknowledge}
      }
    >
      {running ? (
        <>
          <div className={styles.file} title={state.fileName}>
            {state.fileName}
          </div>
          {localStorage.getItem('progress-example') ? (
            <span style={{display: 'flex', alignItems: 'center', gap: '8px'}}>
              <Spinner size="sm" />
              진행 중
            </span>
          ) : null}
          <Progress label={title} value={state.value} valueText={state.label} />
          <div className={styles.meta}>{state.label}</div>
        </>
      ) : (
        <div role="status">
          <div>{state.title}</div>
          {state.meta === undefined ? null : (
            <div className={styles.meta}>{state.meta}</div>
          )}
        </div>
      )}
    </Dialog>
  );
}
