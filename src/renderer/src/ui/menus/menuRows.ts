import type {MenuSeparator} from './menuModel';

/** A line between two groups of rows, named by `id`. */
export function menuSeparator(id: string): MenuSeparator {
  return {kind: 'separator', id};
}
