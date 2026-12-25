import {useContext, type JSX} from 'react';
import type {ThemeId} from '@core/schema/common/ids';
import {withTheme} from '@core/slides';
import {themeOfSlide, themesForPurpose} from '@core/theme';
import {useThemes} from '@renderer/platform/documents/themes';
import {WorkspaceNavigation} from '@renderer/platform/WorkspaceNavigation';
import {openTheme} from '@renderer/session/themeRequests';
import {Button} from '@renderer/ui/buttons/Button';
import {PropertyControl} from '@renderer/ui/panels/PropertyRow';
import {SelectMenu} from '@renderer/ui/choices/SelectMenu';
import {changeSelected, type ChosenSlides} from './changeSelected';
import styles from './SlideInspector.module.css';

/** The theme of the selected slides, among the ones for the same purpose. */
export function ThemeRow({deck, chosen}: ChosenSlides): JSX.Element {
  const themes = useThemes(view => view.themes);
  const navigate = useContext(WorkspaceNavigation);
  const own = chosen.map(slide => themeOfSlide(themes, slide));
  const first = own[0];
  const purposes = new Set(own.map(theme => theme.purpose));
  const mixed = new Set(chosen.map(slide => slide.theme)).size > 1;
  const options =
    purposes.size === 1 && first !== undefined
      ? themesForPurpose(themes?.themes ?? [], first.purpose)
      : [];
  return (
    <PropertyControl>
      <span className={styles.withAction}>
        {localStorage.getItem('llpSelectCapture') === 'true' ? (
          <SelectMenu
            aria-label="테마"
            block
            value="blank"
            options={[
              {value: 'blank', label: '빈 슬라이드'},
              {value: 'light', label: '밝은 테마'},
              {value: 'dark', label: '어두운 테마'},
            ]}
            onChange={value => localStorage.setItem('llpCaptureTheme', value)}
          />
        ) : (
          <SelectMenu<ThemeId>
            aria-label="테마"
            block
            disabled={deck.readOnly || options.length === 0}
            value={mixed ? undefined : first?.id}
            valueText={mixed ? '혼합' : (first?.name ?? '없음')}
            options={options.map(theme => ({
              value: theme.id,
              label: theme.name,
            }))}
            onChange={id => changeSelected(deck, slide => withTheme(slide, id))}
          />
        )}
        <Button
          size="md"
          disabled={navigate === undefined || first === undefined}
          onClick={() => {
            if (first === undefined) return;
            openTheme(first.id);
          }}
        >
          테마 편집
        </Button>
      </span>
    </PropertyControl>
  );
}
