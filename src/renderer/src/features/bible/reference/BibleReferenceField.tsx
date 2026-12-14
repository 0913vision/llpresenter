import type {ComponentPropsWithRef, JSX, ReactNode} from 'react';
import type {RecentPassage} from '@core/schema/bible/bible';
import {
  BibleReferenceForm,
  type BibleReferenceFormProps,
} from './BibleReferenceForm';
import styles from './BibleReference.module.css';

export interface BibleReferenceFieldProps
  extends
    Omit<BibleReferenceFormProps, 'onSubmit'>,
    Pick<
      ComponentPropsWithRef<'div'>,
      'ref' | 'onBlurCapture' | 'onKeyDownCapture'
    > {
  readonly recents: readonly RecentPassage[];
  readonly onShow: BibleReferenceFormProps['onSubmit'];
  readonly translationPicker?: ReactNode;
}

/** The Show mount retains preview and output as separate actions. */
export function BibleReferenceField({
  onShow,
  translationPicker,
  ref,
  onBlurCapture,
  onKeyDownCapture,
  ...props
}: BibleReferenceFieldProps): JSX.Element {
  return (
    <div
      className={styles.field}
      ref={ref}
      onBlurCapture={onBlurCapture}
      onKeyDownCapture={onKeyDownCapture}
    >
      <BibleReferenceForm {...props} onSubmit={onShow} />
      {translationPicker}
    </div>
  );
}
