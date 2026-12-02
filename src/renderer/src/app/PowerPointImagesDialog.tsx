import {Button} from '@renderer/ui/buttons/Button';
import {Dialog} from '@renderer/ui/popups/Dialog';
import {Progress} from '@renderer/ui/tiles/StatusMarks';
import styles from './PowerPointImagesDialog.module.css';

const TITLE = 'PowerPoint 이미지로 가져오기';

/** The progress and result presented by the same image import dialog. */
export type PowerPointImagesDialogState =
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

/** Shows the image export progress or its result. */
export function PowerPointImagesDialog({
  state,
}: {
  readonly state: PowerPointImagesDialogState;
}) {
  const running = state.kind === 'progress';
  return (
    <Dialog
      title={TITLE}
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
          <Progress label={TITLE} value={state.value} valueText={state.label} />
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
