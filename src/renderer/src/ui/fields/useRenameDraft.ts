import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type FocusEvent,
} from 'react';
import {isComposing} from './ime';
import {hasModifier} from '../keys/modifierKeys';
import {useAlive} from '@renderer/ui/useAlive';
import {nameReason} from './nameReason';
import type {RenameContract} from './renameContract';

const FIELD_COMMANDS = new Set([
  'KeyA',
  'KeyC',
  'KeyV',
  'KeyX',
  'KeyZ',
  'KeyY',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'Backspace',
  'Delete',
]);

function focusRenameTarget(target: HTMLElement): void {
  const hadTabIndex = target.hasAttribute('tabindex');
  if (!hadTabIndex) target.tabIndex = -1;
  target.focus({preventScroll: true});
  if (!hadTabIndex) target.removeAttribute('tabindex');
}

/** Keeps a recoverable name draft until its owner accepts the save. */
export function useRenameDraft(
  original: string,
  contract: RenameContract,
  locked = false,
) {
  const [initialName] = useState(() =>
    contract.preserveWhitespace ? original : original.trim(),
  );
  const [previousFocus] = useState(() =>
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
  const [value, setValue] = useState(original);
  const [needsPersistence, setNeedsPersistence] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string>();
  const pending = useRef(false);
  const finished = useRef(false);
  const mounted = useAlive();
  const keyboardFocus = useRef<{
    field: HTMLInputElement;
    row: HTMLElement | null;
    list: HTMLElement | null;
    related: EventTarget | null;
    blurred: boolean;
  } | null>(null);
  useEffect(() => {
    const clearKeyboardFocus = (): void => {
      keyboardFocus.current = null;
    };
    document.addEventListener('pointerdown', clearKeyboardFocus, true);
    return () =>
      document.removeEventListener('pointerdown', clearKeyboardFocus, true);
  }, []);
  const name = contract.preserveWhitespace ? value : value.trim();
  const unchanged =
    name === initialName &&
    !needsPersistence &&
    contract.commitsUnchanged !== true;
  const validation =
    contract.validate?.(name) ?? nameReason(name, contract.maxLength);
  const problem = validation ?? failure;
  const close = (result: string): void => {
    const focus = keyboardFocus.current;
    const restore =
      focus !== null &&
      (focus.field === document.activeElement ||
        (focus.blurred &&
          (document.activeElement === document.body ||
            focus.related === document.activeElement)));
    finished.current = true;
    if (restore) contract.onKeyboardClose?.(result);
    contract.onClose();
    if (restore && !contract.onKeyboardClose) {
      if (!focus.blurred && focus.row?.isConnected) {
        focusRenameTarget(focus.row);
      }
      setTimeout(() => {
        if (
          document.activeElement !== document.body &&
          document.activeElement !== focus.field &&
          document.activeElement !== focus.related
        ) {
          return;
        }
        const row = focus.row?.isConnected
          ? focus.row
          : focus.row?.id
            ? document.getElementById(focus.row.id)
            : null;
        const previous =
          previousFocus?.isConnected &&
          (previousFocus === focus.list || row?.contains(previousFocus))
            ? previousFocus
            : null;
        const target =
          previous ??
          row?.querySelector<HTMLElement>('[data-rename-target]') ??
          row ??
          (focus.list?.isConnected ? focus.list : null);
        if (!target) return;
        focusRenameTarget(target);
      }, 0);
    }
  };
  const cancel = (): void => {
    if (pending.current || finished.current) return;
    close(initialName);
  };
  const save = async (): Promise<boolean> => {
    if (locked || pending.current || finished.current) return false;
    if (unchanged) {
      cancel();
      return true;
    }
    if (validation !== undefined) return false;
    pending.current = true;
    setNeedsPersistence(true);
    setSaving(true);
    setFailure(undefined);
    try {
      const saved = await contract.onCommit(name);
      if (!mounted.current) return saved;
      if (!saved) setFailure('이름을 저장할 수 없습니다.');
      else {
        setNeedsPersistence(false);
        close(name);
      }
      return saved;
    } catch (cause: unknown) {
      console.error('Could not save a renamed item:', cause);
      if (mounted.current) setFailure('이름을 저장할 수 없습니다.');
      return false;
    } finally {
      pending.current = false;
      if (mounted.current) setSaving(false);
    }
  };
  const commit = (): void => {
    save().catch((cause: unknown) =>
      console.error('Could not finish renaming:', cause),
    );
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (contract.ownKeys) event.stopPropagation();
    if (
      hasModifier(event) &&
      (event.key === 'Enter' || event.key === 'Escape')
    ) {
      return;
    }
    if (
      !/^F\d{1,2}$/.test(event.key) &&
      !event.altKey &&
      (!(event.ctrlKey || event.metaKey) || FIELD_COMMANDS.has(event.code))
    ) {
      event.stopPropagation();
    }
    if (isComposing(event)) return;
    const row = event.currentTarget.closest<HTMLElement>(
      '[role="option"], [data-rename-row]',
    );
    keyboardFocus.current = {
      field: event.currentTarget,
      row,
      list: event.currentTarget.closest<HTMLElement>('[role="listbox"]'),
      related: null,
      blurred: false,
    };
    if (event.key === 'Enter' && name.trim() === '' && contract.cancelBlank) {
      cancel();
    } else if (event.key === 'Enter') commit();
    else if (event.key === 'Escape') cancel();
    else return;
    event.preventDefault();
  };
  return {
    commit,
    save,
    changed: !unchanged,
    cancel,
    busy: locked || saving,
    valid: validation === undefined || unchanged,
    problem,
    field: {
      value,
      maxLength: contract.maxLength,
      onChange: (next: string): void => {
        if (locked || pending.current) return;
        setValue(next);
        setFailure(undefined);
      },
      readOnly: locked || saving,
      invalid: problem !== undefined,
      invalidReason: problem,
      onKeyDown,
      onBlur: (event?: FocusEvent<HTMLInputElement>): void => {
        if (
          !contract.ownKeys &&
          event?.relatedTarget instanceof Element &&
          event.relatedTarget.closest('button') &&
          event.currentTarget
            .closest('[role="dialog"]')
            ?.contains(event.relatedTarget)
        ) {
          return;
        }
        if (keyboardFocus.current && event) {
          keyboardFocus.current.related = event.relatedTarget;
          keyboardFocus.current.blurred = true;
        }
        if (locked || pending.current) return;
        if (contract.cancelBlank && name.trim() === '') cancel();
        else if (validation === undefined || unchanged) commit();
        else cancel();
      },
    },
  };
}
