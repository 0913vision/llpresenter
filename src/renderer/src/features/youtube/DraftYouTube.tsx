import {useState, type JSX} from 'react';
import {create} from 'zustand';
import {Button} from '@renderer/ui/buttons/Button';
import {TextField} from '@renderer/ui/fields/TextField';
import {
  Properties,
  PropertyGroup,
  PropertyRow,
  PropertyValue,
} from '@renderer/ui/panels/PropertyRow';
import {AlertDialog} from '@renderer/ui/popups/AlertDialog';
import styles from './DraftYouTube.module.css';

/** Build-time switch for the temporary capture-only interface. */
declare global {
  interface Window {
    readonly llpDraftYouTube?: string;
  }
}
export const draftVariant = window.llpDraftYouTube ?? '';

type Phase = 'before' | 'ready' | 'live' | 'ended';
interface DraftState {
  phase: Phase;
  title: string;
  description: string;
  visibility: string;
  set: (patch: Partial<DraftState>) => void;
}
const useDraft = create<DraftState>(set => ({
  phase: 'before',
  title: '주일 예배 | 2026.11.29',
  description: '주일 예배\n\n찬양과 말씀',
  visibility: '일부 공개',
  set,
}));

function Visibility(): JSX.Element {
  const visibility = useDraft(s => s.visibility);
  const set = useDraft(s => s.set);
  return (
    <PropertyRow label="공개 범위">
      {({controlId}) => (
        <select
          id={controlId}
          className={styles.select}
          value={visibility}
          onChange={e => set({visibility: e.target.value})}
        >
          <option>공개</option>
          <option>일부 공개</option>
          <option>비공개</option>
        </select>
      )}
    </PropertyRow>
  );
}

function LiveControls({
  visibility = true,
}: {
  readonly visibility?: boolean;
}): JSX.Element {
  const phase = useDraft(s => s.phase);
  const set = useDraft(s => s.set);
  const [confirm, setConfirm] = useState(false);
  return (
    <>
      <PropertyValue
        label="상태"
        value={
          phase === 'live' ? '라이브' : phase === 'ended' ? '종료' : '준비'
        }
      />
      <PropertyValue
        label="스트림 상태"
        value={phase === 'live' ? '좋음' : '신호 없음'}
      />
      {visibility ? <Visibility /> : null}
      <PropertyRow label="방송">
        {() => (
          <div className={styles.actions}>
            <Button
              variant="primary"
              disabled={phase !== 'ready'}
              onClick={() => set({phase: 'live'})}
            >
              방송 시작
            </Button>
            <Button
              disabled={phase !== 'live'}
              onClick={() => setConfirm(true)}
            >
              방송 중단
            </Button>
          </div>
        )}
      </PropertyRow>
      {confirm ? (
        <AlertDialog
          icon="warning"
          title="방송을 중단하시겠습니까?"
          actions={[
            {label: '취소', escape: true, onSelect: () => setConfirm(false)},
            {
              label: '방송 중단',
              primary: true,
              onSelect: () => {
                set({phase: 'ended'});
                setConfirm(false);
              },
            },
          ]}
        />
      ) : null}
    </>
  );
}

function TemplateFields(): JSX.Element {
  const [title, setTitle] = useState('{예배} | {날짜}');
  const [description, setDescription] = useState(
    '{찬양 목록}\n\n{설교 제목}\n{본문}',
  );
  return (
    <PropertyGroup title="템플릿">
      <PropertyRow label="방송 제목">
        {({controlId}) => (
          <TextField id={controlId} value={title} onChange={setTitle} block />
        )}
      </PropertyRow>
      <PropertyRow label="방송 설명" alignTop>
        {({controlId}) => (
          <textarea
            id={controlId}
            className={styles.textarea}
            value={description}
            onChange={e => setDescription(e.target.value)}
          />
        )}
      </PropertyRow>
      <PropertyRow label="변수">
        {() => (
          <div className={styles.variables}>
            {[
              '{날짜}',
              '{예배}',
              '{설교 제목}',
              '{본문}',
              '{설교자}',
              '{찬양 목록}',
              '{마지막 찬양}',
            ].map(v => (
              <Button key={v} onClick={() => setDescription(description + v)}>
                {v}
              </Button>
            ))}
          </div>
        )}
      </PropertyRow>
      <Visibility />
    </PropertyGroup>
  );
}

/** Capture-only broadcast controls, with no network calls. */
export function DraftYouTube({
  mode,
}: {
  readonly mode: 'all' | 'before';
}): JSX.Element {
  const {phase, title, description, set} = useDraft();
  const [template, setTemplate] = useState(false);
  return (
    <div className={styles.content}>
      <Properties>
        <PropertyGroup
          title="방송 정보"
          action={
            <Button onClick={() => setTemplate(!template)}>템플릿 설정</Button>
          }
        >
          <PropertyRow label="방송 제목">
            {({controlId}) => (
              <TextField
                id={controlId}
                value={title}
                onChange={value => set({title: value})}
                block
              />
            )}
          </PropertyRow>
          <PropertyRow label="방송 설명" alignTop>
            {({controlId}) => (
              <textarea
                id={controlId}
                className={styles.textarea}
                value={description}
                onChange={e => set({description: e.target.value})}
              />
            )}
          </PropertyRow>
          <Visibility />
          {phase === 'before' ? (
            <PropertyRow label="방송">
              {() => (
                <Button variant="primary" onClick={() => set({phase: 'ready'})}>
                  방송 생성
                </Button>
              )}
            </PropertyRow>
          ) : (
            <PropertyValue label="방송 링크" value="youtube.com/live/example" />
          )}
        </PropertyGroup>
        {mode === 'all' && phase !== 'before' ? (
          <PropertyGroup title="방송 상태">
            <LiveControls visibility={false} />
          </PropertyGroup>
        ) : null}
        {template ? <TemplateFields /> : null}
      </Properties>
    </div>
  );
}

/** Compact live status and controls for draft B. */
export function DraftYouTubeChip(): JSX.Element {
  const phase = useDraft(s => s.phase);
  const [open, setOpen] = useState(false);
  return (
    <div className={styles.chipRoot}>
      <button
        type="button"
        className={styles.chip}
        onClick={() => setOpen(!open)}
      >
        ● {phase === 'live' ? '라이브' : phase === 'ended' ? '종료' : '준비'}{' '}
        {phase === 'live' ? '좋음' : '신호 없음'}
      </button>
      {open ? (
        <div className={styles.popover}>
          <Properties>
            <PropertyGroup title="유튜브">
              <LiveControls />
            </PropertyGroup>
          </Properties>
        </div>
      ) : null}
    </div>
  );
}

/** Fake account fields for the draft preferences. */
export function DraftYouTubeAccount(): JSX.Element {
  const [id, setId] = useState('');
  const [secret, setSecret] = useState('');
  const [signedIn, setSignedIn] = useState(false);
  return (
    <PropertyGroup title="유튜브">
      <PropertyRow label="클라이언트 ID">
        {({controlId}) => (
          <TextField id={controlId} value={id} onChange={setId} block />
        )}
      </PropertyRow>
      <PropertyRow label="클라이언트 보안 비밀번호">
        {({controlId}) => (
          <TextField id={controlId} value={secret} onChange={setSecret} block />
        )}
      </PropertyRow>
      <PropertyRow label="Google 계정">
        {() => (
          <Button onClick={() => setSignedIn(!signedIn)}>
            {signedIn ? '로그아웃' : '로그인'}
          </Button>
        )}
      </PropertyRow>
      <PropertyRow label="스트림">
        {({controlId}) => (
          <select id={controlId} className={styles.select}>
            <option>기본 스트림</option>
          </select>
        )}
      </PropertyRow>
    </PropertyGroup>
  );
}
