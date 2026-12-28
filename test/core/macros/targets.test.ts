import {expect, it} from 'vitest';
import {parseProps} from '@core/schema/tools/props';
import {parseMediaList} from '@core/schema/media/mediaList';
import {parseMacroId} from '@core/schema/common/ids';
import {parseKnownMacroAction, type Macro} from '@core/schema/tools/macros';
import {expectSuccess} from '@fixtures/core/schema/testHelpers';
import {macroTargetProblems, type MacroTargets} from '@core/macros';

const id = '00000000-0000-4000-8000-000000000001';
const childId = '00000000-0000-4000-8000-000000000002';
function macro(actions: readonly object[], key = id): Macro {
  return {
    id: expectSuccess(parseMacroId(key)),
    name: 'Run',
    icon: 'macro',
    color: 'teal',
    actions: actions.map(action =>
      expectSuccess(parseKnownMacroAction(action)),
    ),
  };
}
const catalog: MacroTargets = {
  props: {props: []},
  messages: {templates: []},
  screens: {screens: []},
  timers: {timers: []},
  macros: {macros: []},
  media: {
    format: 'llmedia',
    schemaVersion: 1,
    items: [],
    playlists: [],
    audioPlaylists: [],
  },
};
const message = {
  kind: 'message',
  template: id,
  targets: 'all',
  values: {},
  duration: null,
};
const media = expectSuccess(
  parseMediaList(
    JSON.stringify({
      ...catalog.media,
      items: [
        {id, name: 'Video', kind: 'video', file: 'video.mp4', size: 1},
        {id: childId, name: 'Music', kind: 'audio', file: 'music.mp3', size: 1},
      ],
      audioPlaylists: [{id, name: 'Tracks', items: [childId], loop: false}],
    }),
    'media.json',
  ),
).data;
const props = expectSuccess(
  parseProps(
    JSON.stringify({
      format: 'llsettings.props',
      schemaVersion: 1,
      props: [
        {id, name: 'Graphic', content: {kind: 'image', media: id}, targets: []},
      ],
    }),
    'props.json',
  ),
).data;
const restored: MacroTargets = {
  ...catalog,
  media,
  props,
  macros: {macros: [macro([], childId)]},
  messages: {templates: [{id}]},
  timers: {timers: [{id}]},
};
it.each([
  [{kind: 'prop', prop: id}, 'prop'],
  [{kind: 'clearLayer', prop: id}, 'prop'],
  [message, 'message-template'],
  [{kind: 'timer', timer: id}, 'timer'],
  [{kind: 'media', media: id}, 'media'],
  [{kind: 'audio', operation: 'play', media: childId}, 'audio'],
  [{kind: 'audioPlaylist', playlist: id}, 'audio-playlist'],
  [{kind: 'macro', macro: childId}, 'macro'],
])('reports the missing target of %j', (action, kind) => {
  const item = macro([action]);
  expect(macroTargetProblems(item, restored, [])).toEqual([[]]);
  expect(macroTargetProblems(item, catalog, [])).toEqual([[kind]]);
  expect(macroTargetProblems(item, restored, [])).toEqual([[]]);
});
it('reports a missing screen once on the calling row and clears it when restored', () => {
  const child = macro(
    [
      {...message, targets: [id]},
      {...message, targets: [id]},
      {kind: 'macro', macro: id},
    ],
    childId,
  );
  const root = macro([{kind: 'macro', macro: childId}, {kind: 'clearAll'}]);
  const source = {
    ...catalog,
    macros: {macros: [child, root]},
    messages: {templates: [{id}]},
  };
  expect(macroTargetProblems(root, source, [])).toEqual([['screen'], []]);
  expect(
    macroTargetProblems(root, {...source, screens: {screens: [{id}]}}, []),
  ).toEqual([[], []]);
});

it('checks a graphic image only when the action needs to show it', () => {
  const item = macro([
    {kind: 'prop', prop: id, mode: 'toggle'},
    {kind: 'prop', prop: id, mode: 'on'},
    {kind: 'prop', prop: id, mode: 'off'},
  ]);
  expect(
    macroTargetProblems(item, {...restored, media: catalog.media}, [id]),
  ).toEqual([[], ['media'], []]);
  expect(macroTargetProblems(item, restored, [id])).toEqual([[], [], []]);
});
