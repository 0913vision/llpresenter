import type {JSX} from 'react';
import type {Translation} from '@core/schema/bible/bible';
import type {TranslationId} from '@core/schema/common/ids';
import {SelectMenu} from '@renderer/ui/choices/SelectMenu';

/** Chooses the edition for a lookup without changing the default edition. */
export function BibleTranslationMenu({
  translations,
  value,
  shown = value,
  onChange,
}: {
  readonly translations: readonly Translation[];
  readonly value: TranslationId | undefined;
  readonly shown?: TranslationId | undefined;
  readonly onChange: (id: TranslationId) => void;
}): JSX.Element {
  return (
    <SelectMenu
      size="sm"
      popup="menu"
      aria-label="역본"
      value={value}
      valueText={translations.find(item => item.id === shown)?.name}
      options={translations.map(({id, name}) => ({value: id, label: name}))}
      onChange={onChange}
    />
  );
}
