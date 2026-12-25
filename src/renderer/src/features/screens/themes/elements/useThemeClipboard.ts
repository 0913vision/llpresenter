import {useLayoutEffect, useRef, type HTMLAttributes} from 'react';
import {useWindowShortcuts} from '@renderer/platform/shortcuts/windowShortcuts';
import {FIXED_KEYS} from '@renderer/ui/keys/fixedKeys';
import {parseElements, pasteElements, serializeElements} from '@core/theme';
import {textBoxHasKey} from '@renderer/ui/fields/textEntry';
import type {ThemeModel} from '../useThemeEditor';

/**
 * The key, copy and paste handlers to put on the part of the editor that has
 * the focus.
 */
export type ThemeEditorEvents = Pick<
  HTMLAttributes<HTMLDivElement>,
  'onKeyDownCapture' | 'onCopy' | 'onCut' | 'onPaste'
>;

/** Copies and pastes elements while the canvas or the list has the focus. */
export function useThemeClipboard(
  model: ThemeModel,
  requestDelete: ThemeModel['remove'],
) {
  const current = useRef(model);
  useLayoutEffect(() => {
    current.current = model;
  });
  const copyReason =
    model.selectedIds.length === 0 ? '선택한 요소 없음' : undefined;
  const cutReason = model.elementReason ?? copyReason;
  const copied = (): string =>
    serializeElements(
      (model.layout?.elements ?? []).filter(element =>
        model.selectedIds.includes(element.id),
      ),
    );
  const cut = (): void => {
    if (cutReason !== undefined) return;
    const unchanged = model.guardSelection();
    navigator.clipboard.writeText(copied()).then(() => {
      if (
        unchanged() &&
        current.current.layout === model.layout &&
        current.current.elementReason === undefined
      ) {
        model.cut();
      }
    }, model.reportError);
  };
  useWindowShortcuts([
    {
      id: 'edit.cut',
      context: 'screens',
      fixedBindings: [FIXED_KEYS.cut],
      when: event =>
        event.target instanceof Element &&
        !textBoxHasKey(event.target) &&
        event.target.closest('[data-theme-elements]') !== null,
      unavailable: () => cutReason,
      run: cut,
    },
  ]);
  const pasteText = (text: string): void => {
    if (model.elementReason !== undefined) return;
    const elements = parseElements(text);
    let ids: readonly string[] = [];
    const pasted =
      elements !== null &&
      model.elements(screen => {
        const result = pasteElements(screen, elements);
        ids = result?.ids ?? [];
        return result?.screen;
      });
    if (pasted) model.selectMany(ids);
    else {
      model.report(
        '요소를 붙여넣지 못했습니다. 테마 요소를 복사한 뒤 다시 붙여넣으십시오.',
      );
    }
  };
  const events: ThemeEditorEvents = {
    onKeyDownCapture: event => {
      if (
        textBoxHasKey(event.target) ||
        event.nativeEvent.isComposing ||
        event.altKey ||
        event.metaKey
      ) {
        return;
      }
      if (event.ctrlKey && event.code === 'KeyA') {
        event.preventDefault();
        event.stopPropagation();
        model.selectAll();
      }
      if (
        event.key === 'Delete' &&
        !event.ctrlKey &&
        model.selectedIds.length > 0 &&
        model.elementReason === undefined
      ) {
        event.preventDefault();
        event.stopPropagation();
        requestDelete(model.selectedIds);
      }
    },
    onCopy: event => {
      if (textBoxHasKey(event.target) || model.selectedIds.length === 0) return;
      event.preventDefault();
      event.stopPropagation();
      event.clipboardData.setData('text/plain', copied());
    },
    onCut: event => {
      if (textBoxHasKey(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      if (cutReason !== undefined) return;
      event.clipboardData.setData('text/plain', copied());
      model.cut();
    },
    onPaste: event => {
      if (textBoxHasKey(event.target) || model.elementReason !== undefined) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      pasteText(event.clipboardData.getData('text/plain'));
    },
  };
  return {
    events,
    cut,
    cutReason,
    copyReason,
    copy: () => {
      navigator.clipboard.writeText(copied()).catch(model.reportError);
    },
    paste: () => {
      navigator.clipboard.readText().then(pasteText).catch(model.reportError);
    },
  };
}
