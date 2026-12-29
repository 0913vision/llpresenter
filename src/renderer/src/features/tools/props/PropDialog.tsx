import type {Timer} from '@core/schema/tools/timers';
import {ValueButton, textWithValue} from '@renderer/ui/fields/ValueButton';
import field from '@renderer/ui/fields/ValueField.module.css';
import {timerNames} from './timerNames';
import {useRef, useLayoutEffect, useState, type JSX} from 'react';
import {createPropId} from '@core/schema/common/ids';
import type {MediaItem} from '@core/schema/media/mediaList';
import type {Prop} from '@core/schema/tools/props';
import {
  COLOR_CODE_REASON,
  isLyricTextColor,
} from '@core/schema/slides/textStyle';
import type {Screen} from '@core/schema/screens/screens';
import {Dialog} from '@renderer/ui/popups/Dialog';
import {FontPicker} from '@renderer/features/screens/fonts/FontPicker';
import {missingFontReason} from '@renderer/features/screens/fonts/fontAvailability';
import {useFontCatalog} from '@renderer/features/screens/fonts/useFontCatalog';
import {ColorProperty} from '@renderer/ui/panels/ColorProperty';
import {Properties, PropertyRow} from '@renderer/ui/panels/PropertyRow';
import {NumberField} from '@renderer/ui/fields/NumberField';
import {SelectMenu} from '@renderer/ui/choices/SelectMenu';
import {TextArea} from '@renderer/ui/fields/TextArea';
import {TextField} from '@renderer/ui/fields/TextField';
import {NAME_LIMIT} from '@core/schema/common/primitives';
import {MISSING_TARGET_REASON, selectedScreens} from '@core/overlays';
import {propReason} from './propEdits';
import {toolMenuReason} from '../toolMenuEntries';
import {initialTargets} from '../initialTargets';
import {ScreenTargetsRow} from '../ScreenTargetsRow';
import {LIVE_STATE_LIMITS} from '@core/schema/live/liveLimits';

const DEFAULT_STYLE = {
  font: 'Pretendard',
  weight: 600,
  color: '#FFFFFF',
  size: 64,
  lineHeight: 1.2,
  align: 'center',
  vAlign: 'middle',
  maxLines: 2,
  margin: 4,
  shadow: true,
  outline: false,
} as const;

/**
 * The dialog that makes or changes a 그래픽; `initial` is the one to change, and
 * `onSave` takes the result.
 */
export function PropDialog({
  initial,
  timers = [],
  screens,
  media,
  locked,
  onCancel,
  onSave,
}: {
  readonly timers?: readonly Timer[];
  readonly initial?: Prop | undefined;
  readonly screens: readonly Screen[];
  readonly media: readonly MediaItem[];
  readonly locked: boolean;
  readonly onCancel: () => void;
  readonly onSave: (prop: Prop) => void;
}): JSX.Element {
  const fonts = useFontCatalog();
  const lockReason = toolMenuReason(locked);
  const [id] = useState(() => initial?.id ?? createPropId(crypto.randomUUID()));
  const [name, setName] = useState(initial?.name ?? '');
  const [kind, setKind] = useState<'text' | 'image'>(
    initial?.content.kind ?? 'text',
  );
  /** Keep the same aliases once editing begins, even if a timer is renamed. */
  const [draft, setDraft] = useState<{
    names: ReturnType<typeof timerNames>;
    text: string;
  }>();
  const names = draft?.names ?? timerNames(timers);
  const area = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<number | null>(null);
  const text =
    draft?.text ??
    (initial?.content.kind === 'text'
      ? names.display(initial.content.text)
      : '');
  const setText = (value: string): void => setDraft({names, text: value});
  useLayoutEffect(() => {
    if (caret.current === null) return;
    area.current?.focus();
    area.current?.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  }, [text]);
  const insert = (value: string): void => {
    const next = textWithValue(text, area.current, value);
    if (names.store(next).length > LIVE_STATE_LIMITS.textCharacters) return;
    const end = (area.current?.selectionStart ?? text.length) + value.length;
    if (next === text) {
      area.current?.setSelectionRange(end, end);
      return;
    }
    caret.current = end;
    setText(next);
  };
  const [textStyle, setTextStyle] = useState(() =>
    initial?.content.kind === 'text' ? initial.content.style : DEFAULT_STYLE,
  );
  const [mediaId, setMediaId] = useState(
    initial?.content.kind === 'image' ? initial.content.media : undefined,
  );
  const [targets, setTargets] = useState(
    () => initial?.targets ?? initialTargets('graphic', screens),
  );
  const images = media.filter(
    item => item.kind === 'image' && item.internal !== true,
  );
  const selectedMedia = images.find(item => item.id === mediaId);
  const content: Prop['content'] | undefined =
    kind === 'text'
      ? {
          kind: 'text',
          text: names.store(text),
          style: textStyle,
        }
      : selectedMedia
        ? {kind: 'image', media: selectedMedia.id}
        : undefined;
  const prop = content ? {id, name, content, targets} : undefined;
  const reason =
    lockReason ??
    (selectedScreens(targets, screens).length === 0
      ? MISSING_TARGET_REASON
      : kind === 'text' && !textStyle.font.trim()
        ? '그래픽에 사용할 글꼴을 선택하십시오.'
        : kind === 'text' && !isLyricTextColor(textStyle.color)
          ? COLOR_CODE_REASON
          : prop
            ? propReason(prop)
            : '그래픽에 사용할 이미지를 선택하십시오.');
  return (
    <Dialog
      title={initial ? '그래픽 수정' : '새 그래픽'}
      size="m"
      onCancel={onCancel}
      primary={{
        label: initial ? '확인' : '만들기',
        disabled: reason !== undefined,
        title: reason,
        onSelect: () => {
          if (prop) onSave(prop);
        },
      }}
    >
      <Properties placement="window">
        <PropertyRow label="이름">
          {({controlId}) => (
            <TextField
              id={controlId}
              block
              value={name}
              onChange={setName}
              maxLength={NAME_LIMIT}
              readOnly={locked}
            />
          )}
        </PropertyRow>
        <PropertyRow label="내용">
          {({controlId}) => (
            <SelectMenu
              id={controlId}
              block
              value={kind}
              disabled={locked}
              options={[
                {value: 'text', label: '글자'},
                {value: 'image', label: '이미지'},
              ]}
              onChange={value => setKind(value === 'image' ? 'image' : 'text')}
            />
          )}
        </PropertyRow>
        {kind === 'text' ? (
          <PropertyRow label="문구" alignTop>
            {({controlId}) => (
              <div className={field.template}>
                <TextArea
                  ref={area}
                  id={controlId}
                  value={text}
                  onChange={setText}
                  readOnly={locked}
                />
                <div className={field.templateTools}>
                  <ValueButton
                    values={names.values}
                    returnTo={area.current}
                    reason={
                      lockReason ??
                      (names.values.length === 0
                        ? '타이머가 없습니다.'
                        : undefined)
                    }
                    onPick={insert}
                  />
                </div>
              </div>
            )}
          </PropertyRow>
        ) : (
          <PropertyRow label="이미지">
            {({controlId}) => (
              <SelectMenu
                id={controlId}
                block
                value={selectedMedia?.id}
                disabled={locked}
                valueText={
                  mediaId && !selectedMedia
                    ? '이미지를 찾을 수 없습니다.'
                    : undefined
                }
                options={images.map(item => ({
                  value: item.id,
                  label: item.name,
                }))}
                onChange={value =>
                  setMediaId(images.find(item => item.id === value)?.id)
                }
              />
            )}
          </PropertyRow>
        )}
        {kind === 'text' ? (
          <>
            <PropertyRow label="글꼴">
              {({controlId}) => (
                <FontPicker
                  id={controlId}
                  font={textStyle.font}
                  state={fonts}
                  reason={lockReason}
                  problem={missingFontReason(textStyle.font, fonts)}
                  onChange={font =>
                    setTextStyle(current => ({...current, font}))
                  }
                />
              )}
            </PropertyRow>
            <PropertyRow label="크기">
              {({controlId}) => (
                <NumberField
                  id={controlId}
                  value={textStyle.size}
                  min={1}
                  max={1000}
                  step={1}
                  unit="px"
                  disabled={locked}
                  updateOn="commit"
                  onChange={size =>
                    setTextStyle(current => ({...current, size}))
                  }
                />
              )}
            </PropertyRow>
            <ColorProperty
              label="글자색"
              value={textStyle.color}
              reason={lockReason}
              commit={color => setTextStyle(current => ({...current, color}))}
            />
          </>
        ) : null}
        <ScreenTargetsRow
          screens={screens}
          targets={targets}
          locked={locked}
          onChange={setTargets}
        />
      </Properties>
    </Dialog>
  );
}
