import type {ComponentPropsWithoutRef, KeyboardEvent, ReactNode} from 'react';
import {useButtonPress} from './press';
import {titleTooltip, useTooltip} from '../popups/Tooltip';

/**
 * What every tab button shares, in a panel header or on the toolbar: the tab
 * role, its tooltip, and the press that selects it on release.
 */
export function useTabButton({
  title,
  command,
  disabled,
  selected,
  onSelect,
  onKeyDown,
}: {
  readonly title: string | undefined;
  readonly command?: string | undefined;
  readonly disabled: boolean;
  readonly selected: boolean;
  readonly onSelect: () => void;
  readonly onKeyDown: (event: KeyboardEvent) => void;
}): {
  readonly props: ComponentPropsWithoutRef<'button'>;
  readonly tooltip: ReactNode;
} {
  const content = titleTooltip(title);
  const {targetProps, tooltip} = useTooltip(
    content === undefined ? undefined : {...content, command},
  );
  const press = useButtonPress<HTMLButtonElement>({
    disabled,
    onPress: onSelect,
    onKeyDown,
    onBlur: targetProps.onBlur,
  });
  return {
    props: {
      ...targetProps,
      ...press,
      type: 'button',
      role: 'tab',
      'aria-selected': selected,
      'aria-disabled': disabled ? true : undefined,
    },
    tooltip,
  };
}
