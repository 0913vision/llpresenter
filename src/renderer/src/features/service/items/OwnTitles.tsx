import {Button} from '@renderer/ui/buttons/Button';
import {usePaletteFocus} from './usePaletteFocus';
import {useState, type JSX} from 'react';
import {THEMES_LIMITS, type SavedTitle} from '@core/schema/screens/themes';
import {TruncatedText} from '@renderer/ui/text/TruncatedText';
import {useThemes} from '@renderer/platform/documents/themes';
import {Dialog, DialogField} from '@renderer/ui/popups/Dialog';
import {TextField} from '@renderer/ui/fields/TextField';
import {Menu} from '@renderer/ui/menus/Menu';
import {
  contextMenuAnchor,
  openMenuFromKey,
} from '@renderer/ui/menus/contextMenu';
import {editorTask} from '@renderer/platform/editorTask';
import {ELEMENT_DRAG_MIME, ownTitleKey} from './newItems';
import {titlesAfter} from './ownTitleList';
import {logFailure} from '@renderer/platform/logFailure';
import {failureReasonLines} from '@renderer/platform/problemReasons';
import styles from './PrepPalette.module.css';
import {type MenuAnchor} from '@renderer/ui/menus/menuModel';

const NO_TITLES: readonly SavedTitle[] = [];

/** What the title dialog says when a save failed, and why when main said. */
function saveFailure(reason?: string): string {
  return [
    '타이틀을 저장할 수 없습니다.',
    ...(reason === undefined ? [] : failureReasonLines(reason)),
  ].join(' ');
}

/** The titles the operator keeps, stored with the themes. */
export function OwnTitles({
  disabled,
  insert,
}: {
  readonly disabled: boolean;
  readonly insert: (key: string) => void;
}): JSX.Element {
  const ready = useThemes(view => view.themes !== null);
  const sections = useThemes(view => view.themes?.titles ?? NO_TITLES);
  const focus = usePaletteFocus(sections);
  const [editing, setEditing] = useState<SavedTitle | null>(null);
  const existing = sections.some(section => section.id === editing?.id);
  const [menu, setMenu] = useState<{
    section: SavedTitle;
    anchor: MenuAnchor;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async (
    section: SavedTitle | null,
    id: string,
  ): Promise<void> => {
    const api = window.llp;
    if (api === undefined || busy) return;
    setBusy(true);
    setError('');
    try {
      const latest = await api.settings.get({name: 'themes'});
      if (latest.name !== 'themes') throw new Error('Unexpected settings');
      const result = await api.settings.edit({
        type: 'settings.update',
        name: 'themes',
        baseRevision: latest.revision,
        value: {
          ...latest.value,
          titles: titlesAfter(latest.value.titles, id, section),
        },
      });
      if (!result.ok) {
        logFailure(
          api,
          'Saving the kept titles was refused',
          new Error(result.error.message),
        );
        setError(saveFailure(result.error.reason));
        return;
      }
      setEditing(null);
      setMenu(null);
    } catch (error) {
      logFailure(api, 'Could not save the kept titles', error);
      setError(saveFailure());
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {sections.map((section, index) => (
        <button
          key={section.id}
          {...focus(index)}
          type="button"
          className={styles.chip}
          aria-disabled={disabled}
          draggable={!disabled}
          onDragStart={event => {
            event.dataTransfer.setData(
              ELEMENT_DRAG_MIME,
              ownTitleKey(section.id),
            );
            event.dataTransfer.effectAllowed = 'copy';
          }}
          onDoubleClick={() => {
            if (!disabled) insert(ownTitleKey(section.id));
          }}
          onContextMenu={event => {
            event.preventDefault();
            setMenu({section, anchor: contextMenuAnchor(event)});
          }}
          onKeyDown={event => {
            focus(index).onKeyDown(event);
            if (openMenuFromKey(event, anchor => setMenu({section, anchor}))) {
              return;
            }
            if ((event.key === 'Enter' || event.key === ' ') && !disabled) {
              event.preventDefault();
              insert(ownTitleKey(section.id));
            }
          }}
        >
          <TruncatedText className={styles.titleName} text={section.name} />
        </button>
      ))}
      <Button
        variant="ghost"
        icon="plus"
        disabled={!ready || sections.length >= THEMES_LIMITS.titles}
        onClick={() => {
          setError('');
          setEditing({id: crypto.randomUUID(), name: '', english: ''});
        }}
      >
        타이틀…
      </Button>
      {error && editing === null ? <span role="alert">{error}</span> : null}
      {menu ? (
        <Menu
          context
          label="타이틀 관리"
          anchor={menu.anchor}
          onClose={() => setMenu(null)}
          entries={[
            {
              kind: 'item',
              id: 'edit',
              label: '수정…',
              onSelect: () => {
                setEditing(menu.section);
                setMenu(null);
              },
            },
            {
              kind: 'item',
              id: 'delete',
              label: '삭제',
              onSelect: () => {
                editorTask(save(null, menu.section.id));
              },
            },
          ]}
        />
      ) : null}
      {editing ? (
        <Dialog
          title={existing ? '타이틀 수정' : '새 타이틀'}
          size="s"
          onCancel={() => setEditing(null)}
          primary={{
            label: existing ? '확인' : '만들기',
            disabled: busy || editing.name.trim() === '',
            onSelect: () => {
              editorTask(
                save(
                  {
                    ...editing,
                    name: editing.name.trim(),
                    english: editing.english.trim(),
                  },
                  editing.id,
                ),
              );
            },
          }}
        >
          <div className={styles.titleFields}>
            <DialogField label="이름">
              <TextField
                aria-label="이름"
                block
                maxLength={THEMES_LIMITS.title}
                value={editing.name}
                onChange={name => setEditing({...editing, name})}
              />
            </DialogField>
            <DialogField label="영어">
              <TextField
                aria-label="영어"
                block
                maxLength={THEMES_LIMITS.title}
                value={editing.english}
                onChange={english => setEditing({...editing, english})}
              />
            </DialogField>
          </div>
          {error ? <p role="alert">{error}</p> : null}
        </Dialog>
      ) : null}
    </>
  );
}
