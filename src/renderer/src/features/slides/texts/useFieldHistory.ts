import {useLayoutEffect, useRef, type RefObject} from 'react';
import type {ListSelection, FieldPositions} from '@core/common/undoHistory';
import {clearTextFocus, useTextFocus} from '../deckSelection';

type Field = HTMLInputElement | HTMLTextAreaElement;
type Surface = NonNullable<ListSelection['field']>['surface'];

/** Records the browser's caret before a mutation and after its input event. */
export function useFieldHistory(
  input: RefObject<Field | null>,
  deckId: string,
  identity: {id: string | undefined; box: string; surface: Surface},
) {
  const {id, box, surface} = identity;
  const before = useRef<number | undefined>(undefined);
  const wanted = useTextFocus(deckId);
  useLayoutEffect(() => {
    const node = input.current;
    if (node === null) return;
    const capture = (): void => {
      before.current =
        node.selectionDirection === 'backward'
          ? (node.selectionStart ?? 0)
          : (node.selectionEnd ?? 0);
    };
    node.addEventListener('beforeinput', capture);
    node.addEventListener('keydown', capture, true);
    return () => {
      node.removeEventListener('beforeinput', capture);
      node.removeEventListener('keydown', capture, true);
    };
  }, [input]);
  useLayoutEffect(() => {
    const node = input.current;
    if (
      node === null ||
      wanted === null ||
      (wanted.surface ?? 'list') !== surface ||
      wanted.box !== box ||
      (surface !== 'title' && wanted.id !== id)
    ) {
      return;
    }
    node.focus({preventScroll: true});
    node.setSelectionRange(wanted.at, wanted.at);
    clearTextFocus();
  }, [input, wanted, id, box, surface]);
  return {
    attributes: {'data-field-deck': deckId, 'data-field-surface': surface},
    positions: (
      ids: readonly string[] = id === undefined ? [] : [id],
    ): FieldPositions => {
      const after = input.current?.selectionEnd ?? 0;
      const position = (at: number): ListSelection => ({
        ids,
        focus: id,
        field: {surface, box, at},
      });
      const start = before.current ?? after;
      before.current = undefined;
      return {before: position(start), after: position(after)};
    },
  };
}
