import type {JSX, ReactNode} from 'react';
import type {RecentPassage} from '@core/schema/bible/bible';
import {
  BibleReferenceForm,
  type BibleReferenceFormProps,
} from './BibleReferenceForm';
import styles from './BibleReference.module.css';

export interface BibleReferenceFieldProps extends Omit<
  BibleReferenceFormProps,
  'onSubmit'
> {
  readonly recents: readonly RecentPassage[];
  readonly onShow: BibleReferenceFormProps['onSubmit'];
  readonly translationPicker?: ReactNode;
}

/** The Show mount retains preview and output as separate actions. */
export function BibleReferenceField({
  onShow,
  translationPicker,
  ...props
}: BibleReferenceFieldProps): JSX.Element {
  return (
    <div className={styles.field}>
      <BibleReferenceForm {...props} onSubmit={onShow} />
      {translationPicker}
    </div>
  );
}
