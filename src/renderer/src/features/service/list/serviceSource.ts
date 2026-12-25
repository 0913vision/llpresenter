import type {SourceDocument} from './useServiceSources';
import type {ServiceId, TemplateId} from '@core/schema/common/ids';

/** Where a new service's items come from. */
export type ServiceSource =
  | {readonly kind: 'empty'}
  | {readonly kind: 'template'; readonly id: TemplateId}
  | {readonly kind: 'service'; readonly id: ServiceId};

/** The list labels also identify the source in the preview. */
export const SOURCE_LABELS = {
  empty: '빈 예배',
  template: '템플릿',
  service: '지난 예배',
};

export function sourceTitle(document: SourceDocument | null): string {
  if (document === null) return '예배 순서';
  const {kind} = document.source;
  return kind === 'empty'
    ? SOURCE_LABELS.empty
    : `${SOURCE_LABELS[kind]} ${document.name}`;
}
