import {useState, type KeyboardEvent} from 'react';
import {useRovingSelection} from '@renderer/ui/lists/selection/roving';

export function usePaletteFocus(items: ReadonlyArray<{id: string}>) {
  const [current, setCurrent] = useState('');
  const roving = useRovingSelection({
    items: items.map(item => ({value: item.id})),
    value: current,
    onChange: setCurrent,
    disabled: false,
    vertical: true,
  });
  return (index: number) => ({
    ref: roving.refOf(index),
    tabIndex: roving.tabIndexOf(index),
    onFocus: () => setCurrent(items[index]?.id ?? ''),
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) =>
      roving.onKeyDown(index, event),
  });
}
