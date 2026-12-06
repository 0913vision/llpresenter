import type {JSX} from 'react';
import type {BroadcastSettings} from '@core/schema/youtube/youtube';
import type {YoutubeState} from '@core/schema/youtube/youtubeIpc';
import {YoutubeDraftForm} from '@renderer/features/preferences/pages/YoutubeDraftForm';
import {YoutubeDraftSelect} from '@renderer/features/preferences/pages/YoutubeDraftSelect';
import type {YoutubeDraftMode} from '@renderer/features/preferences/pages/youtubeDraftMode';
import {TextArea} from '@renderer/ui/fields/TextArea';
import {TextField} from '@renderer/ui/fields/TextField';
import {broadcastMetadataReason} from './broadcastMetadata';

interface MetadataValues {
  readonly title: string;
  readonly description: string;
  readonly privacy: BroadcastSettings['privacy'];
}

const VISIBILITIES = [
  {value: 'public', label: '공개'},
  {value: 'unlisted', label: '일부 공개'},
  {value: 'private', label: '비공개'},
] as const;

export function BroadcastEditDraft({
  mode,
  state,
  disabled,
  onTitleSaved,
}: {
  readonly mode: YoutubeDraftMode;
  readonly state: YoutubeState;
  readonly disabled: boolean;
  readonly onTitleSaved: (title: string) => void;
}): JSX.Element {
  const initialValues: MetadataValues = {
    title: state.title ?? '',
    description: state.description ?? '',
    privacy: state.privacy ?? 'unlisted',
  };
  return (
    <YoutubeDraftForm
      mode={mode}
      initialValues={initialValues}
      disabled={disabled}
      size="sm"
      commit={(values, saved) => {
        const reason = broadcastMetadataReason(
          values.title,
          values.description,
        );
        if (reason) return {reason};
        const title = values.title.trim();
        if (title !== saved.title) onTitleSaved(title);
        return {values: {...values, title}};
      }}
    >
      {({values, change, finish, row}) => (
        <>
          {row('title', {label: '방송 제목'}, ({controlId}) => (
            <TextField
              id={controlId}
              size="sm"
              value={values.title}
              maxLength={100}
              block
              disabled={disabled}
              onChange={value => change('title', value)}
              onBlur={() => finish('title')}
            />
          ))}
          {row(
            'description',
            {label: '방송 설명', alignTop: true},
            ({controlId}) => (
              <TextArea
                id={controlId}
                rows={2}
                value={values.description}
                maxLength={5000}
                disabled={disabled}
                onChange={value => change('description', value)}
                onBlur={() => finish('description')}
              />
            ),
          )}
          {row('privacy', {label: '공개 범위'}, ids => (
            <YoutubeDraftSelect
              ids={ids}
              label="공개 범위"
              options={VISIBILITIES}
              value={values.privacy}
              size="sm"
              disabled={disabled}
              onChange={value => change('privacy', value)}
              onFinish={() => finish('privacy')}
            />
          ))}
        </>
      )}
    </YoutubeDraftForm>
  );
}
