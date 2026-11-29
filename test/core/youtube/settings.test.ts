import {describe, expect, it} from 'vitest';
import * as v from 'valibot';
import {broadcastSettingsSchema} from '@core/schema/services/youtube';
import {templateSchema} from '@core/schema/services/service';
import {parseYoutubeCommand} from '@core/schema/services/youtubeIpc';
import {
  preferencesSchema,
  withPreferenceDefaults,
} from '@core/schema/app/preferences';

const SETTINGS = {
  title: '예배',
  description: '',
  privacy: 'public',
  category: '22',
  madeForKids: false,
  latency: 'low',
  autoStart: false,
  autoStop: false,
  dvr: true,
  scheduleTime: '2026-11-29T01:00:00Z',
};

describe('broadcast settings', () => {
  it('stores a bounded selected stream in preferences', () => {
    const input = {
      format: 'llsettings.preferences',
      schemaVersion: 1,
      youtubeStreamId: 'stream',
    };
    const parsed = v.safeParse(preferencesSchema, input);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(withPreferenceDefaults(parsed.output).youtubeStreamId).toBe(
        'stream',
      );
    }
    expect(
      v.safeParse(preferencesSchema, {
        ...input,
        youtubeStreamId: 'x'.repeat(257),
      }).success,
    ).toBe(false);
  });
  it('stores bounded optional template fields and validates IPC commands', () => {
    const template = {
      format: 'llservice',
      schemaVersion: 1,
      id: 'a41e0c52-7e1f-4a2b-8c3d-4e5f60718293',
      name: '예배',
      order: [],
      youtube: {
        titleTemplate: '{예배}',
        descriptionTemplate: '{본문}',
        settings: SETTINGS,
      },
    };
    expect(v.safeParse(templateSchema, template).success).toBe(true);
    expect(
      v.safeParse(templateSchema, {
        ...template,
        youtube: {
          ...template.youtube,
          titleTemplate: '',
          descriptionTemplate: '',
        },
      }).success,
    ).toBe(true);
    expect(
      v.safeParse(templateSchema, {
        ...template,
        youtube: {...template.youtube, titleTemplate: 'a'.repeat(1001)},
      }).success,
    ).toBe(false);
    expect(
      parseYoutubeCommand({
        kind: 'create',
        serviceId: 'service',
        settings: SETTINGS,
      }).ok,
    ).toBe(true);
    expect(
      parseYoutubeCommand({
        kind: 'signIn',
        clientId: '',
        clientSecret: 'secret',
      }).ok,
    ).toBe(false);
  });
  it('accepts valid settings and enforces YouTube length limits', () => {
    expect(v.safeParse(broadcastSettingsSchema, SETTINGS).success).toBe(true);
    expect(
      v.safeParse(broadcastSettingsSchema, {
        ...SETTINGS,
        title: 'a'.repeat(101),
      }).success,
    ).toBe(false);
    expect(
      v.safeParse(broadcastSettingsSchema, {
        ...SETTINGS,
        description: 'a'.repeat(5001),
      }).success,
    ).toBe(false);
    expect(
      v.safeParse(broadcastSettingsSchema, {...SETTINGS, privacy: 'other'})
        .success,
    ).toBe(false);
  });
});
