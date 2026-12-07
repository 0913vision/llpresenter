import {useState, type JSX} from 'react';
import {create} from 'zustand';
import {hymnTitle} from '@core/hymns';
import {HYMN_COUNTS, type Hymnal} from '@core/schema/songs/hymn';
import {openInLibrary} from '@renderer/session/prepTarget';
import {Dialog} from '@renderer/ui/popups/Dialog';
import {SegmentedControl} from '@renderer/ui/choices/SegmentedControl';
import {TextField} from '@renderer/ui/fields/TextField';
import {
  Properties,
  PropertyRow,
  PropertyValue,
} from '@renderer/ui/panels/PropertyRow';
import {editSong, openNewSong, requestLeaveSong} from './draft';
import {withDraftHymn} from './HymnDraft';
import styles from './NewHymnDraft.module.css';

const useHymnPrompt = create<{open: boolean}>(() => ({open: false}));
const OPTIONS = [
  {value: 'new', label: '새찬송가'},
  {value: 'unified', label: '통일찬송가'},
] as const;

/** Opens the temporary new-hymn prompt. */
export function requestNewHymn(): void {
  useHymnPrompt.setState({open: true});
}

function HymnPrompt(): JSX.Element {
  const [hymnal, setHymnal] = useState<Hymnal>('new');
  const [text, setText] = useState('');
  const number = Number(text);
  const valid =
    /^\d+$/u.test(text) && number >= 1 && number <= HYMN_COUNTS[hymnal];
  const title = valid ? hymnTitle({hymnal, number}) : '';
  const close = (): void => useHymnPrompt.setState({open: false});
  const createHymn = (): void => {
    if (!valid) return;
    close();
    requestLeaveSong(() => {
      openNewSong();
      editSong(song => withDraftHymn(song, hymnal, number));
      openInLibrary();
    });
  };
  return (
    <Dialog
      title="새 찬송가"
      size="s"
      onCancel={close}
      primary={{label: '만들기', disabled: !valid, onSelect: createHymn}}
    >
      <Properties>
        <PropertyRow label="종류">
          {({controlId, labelId}) => (
            <SegmentedControl
              id={controlId}
              labelledBy={labelId}
              options={OPTIONS}
              value={hymnal}
              onChange={setHymnal}
              fill
            />
          )}
        </PropertyRow>
        <PropertyRow label="장 번호" alignTop>
          {({controlId}) => (
            <div className={styles.numberGroup}>
              <div className={styles.numberRow}>
                <TextField
                  id={controlId}
                  className={styles.number}
                  value={text}
                  onChange={setText}
                  inputMode="numeric"
                  autoFocus
                  invalid={text !== '' && !valid}
                />
                <span>장</span>
              </div>
              {text !== '' && !valid ? (
                <span className={styles.reason} role="alert">
                  없는 장 번호입니다.
                </span>
              ) : null}
            </div>
          )}
        </PropertyRow>
        <PropertyValue label="제목" value={title} />
      </Properties>
    </Dialog>
  );
}

/** Hosts the temporary prompt while requested. */
export function NewHymnDraft(): JSX.Element | null {
  const open = useHymnPrompt(view => view.open);
  return open ? <HymnPrompt /> : null;
}
