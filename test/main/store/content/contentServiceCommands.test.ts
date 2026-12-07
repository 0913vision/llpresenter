import {
  serviceIdSchema,
  serviceItemIdSchema,
  templateIdSchema,
} from '@core/schema/common/ids';
import {SERVICE_LIMITS} from '@core/schema/services/service';
import {testId} from '@fixtures/core/schema/testHelpers';
import {describe, expect, it} from 'vitest';
import {
  EVENING_ID,
  HYMN_ONE_ID,
  SUNDAY_ID,
  itemId,
} from '@fixtures/main/store/testFiles';
import {
  EVENING,
  SUNDAY,
  TEMPLATE,
  serviceFile,
  setUp,
  templateFile,
} from '@fixtures/main/store/contentStoreFixtures';

describe('ContentStore 예배 순서 and 템플릿 edits', () => {
  it('creates a 예배 순서 from a 템플릿 with new item ids, or empty', async () => {
    const {store} = setUp();

    const fromTemplate = await store.apply({
      type: 'service.create',
      name: '주일 예배',

      templateId: TEMPLATE,
    });
    const empty = await store.apply({
      type: 'service.create',
      name: '',

      templateId: null,
    });

    const id = fromTemplate.ok ? fromTemplate.value.id : '';
    const order = store.service(id)?.service.order ?? [];
    expect(
      order.map(item => (item.kind === 'header' ? item.name : 'slot')),
    ).toEqual(['찬양', '찬양']);
    expect(order.map(({id: itemIdOf}) => itemIdOf)).not.toContain(itemId(21));
    const emptyId = empty.ok ? empty.value.id : '';
    expect(store.service(emptyId)?.service.order).toEqual([]);
    expect(store.service(emptyId)?.service.youtube).toBeUndefined();
  });

  it('copies the broadcast template to a saved template and a new service', async () => {
    const {store} = setUp([serviceFile(SUNDAY_ID, [])]);
    const source = store.service(SUNDAY);
    if (!source) throw new Error('Expected the existing service');
    const youtube = {
      title: '{예배} {년}.{월}.{일}',
      description: '{본문}',
      privacy: 'unlisted',
    } as const;
    const updated = await store.apply({
      type: 'service.update',
      baseRevision: source.revision,
      service: {...source.service, youtube},
    });
    expect(updated.ok).toBe(true);
    const saved = await store.apply({
      type: 'service.saveAsTemplate',
      serviceId: SUNDAY,
      name: 'Broadcast',
    });
    if (!saved.ok) throw new Error('Expected the saved template');
    expect(store.template(saved.value.id)?.template.youtube).toEqual(youtube);
    const created = await store.apply({
      type: 'service.create',
      name: 'Service B',
      templateId: testId(templateIdSchema, saved.value.id),
    });
    if (!created.ok) throw new Error('Expected the new service');
    expect(store.service(created.value.id)?.service.youtube).toEqual(youtube);
  });

  it('appends imported items in source order with new ids, from a 예배 순서 or a 템플릿', async () => {
    const {store} = setUp([
      serviceFile(SUNDAY_ID, [{id: itemId(1), kind: 'header', name: '말씀'}]),
      serviceFile(EVENING_ID, [
        {id: itemId(2), kind: 'header', name: '찬양'},
        {
          id: itemId(3),
          kind: 'song',
          name: '곡',
          song: HYMN_ONE_ID,
          slides: [],
        },
      ]),
    ]);

    await store.apply({
      type: 'service.importItems',
      serviceId: SUNDAY,
      from: {kind: 'service', id: EVENING},
      itemIds: [
        testId(serviceItemIdSchema, itemId(3)),
        testId(serviceItemIdSchema, itemId(2)),
      ],
    });
    await store.apply({
      type: 'service.importItems',
      serviceId: SUNDAY,
      from: {kind: 'template', id: TEMPLATE},
      itemIds: [testId(serviceItemIdSchema, itemId(22))],
    });

    const order = store.service(SUNDAY)?.service.order ?? [];
    expect(order.map(item => item.kind)).toEqual([
      'header',
      'header',
      'song',
      'header',
    ]);
    expect(new Set(order.map(({id}) => id)).size).toBe(4);
  });

  it('refuses an import that would pass the item limit and leaves the target unchanged', async () => {
    const full = Array.from({length: SERVICE_LIMITS.items - 1}, (_, index) => ({
      id: itemId(1000 + index),
      kind: 'header',
      name: '구역',
    }));
    const {store} = setUp([
      serviceFile(SUNDAY_ID, full),
      serviceFile(EVENING_ID, [
        {id: itemId(2), kind: 'header', name: '찬양'},
        {
          id: itemId(3),
          kind: 'song',
          name: '곡',
          song: HYMN_ONE_ID,
          slides: [],
        },
      ]),
    ]);
    const edit = (ids: readonly string[]) =>
      store.apply({
        type: 'service.importItems',
        serviceId: SUNDAY,
        from: {kind: 'service', id: EVENING},
        itemIds: ids.map(id => testId(serviceItemIdSchema, id)),
      });

    const refused = await edit([itemId(2), itemId(3)]);
    expect(refused).toMatchObject({ok: false, error: {reason: 'invalid'}});
    expect(store.service(SUNDAY)?.service.order).toHaveLength(full.length);

    expect((await edit([itemId(2)])).ok).toBe(true);
    expect(store.service(SUNDAY)?.service.order).toHaveLength(
      SERVICE_LIMITS.items,
    );
  });

  it('refuses an import of an item the source lacks', async () => {
    const {store} = setUp([serviceFile(SUNDAY_ID, [])]);

    const answer = await store.apply({
      type: 'service.importItems',
      serviceId: SUNDAY,
      from: {kind: 'template', id: TEMPLATE},
      itemIds: [testId(serviceItemIdSchema, itemId(99))],
    });

    expect(answer).toMatchObject({ok: false, error: {reason: 'invalid'}});
    expect(store.service(SUNDAY)?.service.order).toEqual([]);
  });

  it('saves a 예배 순서 as a 템플릿 with new item ids and no time', async () => {
    const {store, events} = setUp([
      serviceFile(SUNDAY_ID, [{id: itemId(1), kind: 'header', name: '찬양'}]),
    ]);

    const answer = await store.apply({
      type: 'service.saveAsTemplate',
      serviceId: SUNDAY,
      name: '주일 오전',
    });

    const id = answer.ok ? answer.value.id : '';
    expect(store.template(id)?.template).toMatchObject({
      name: '주일 오전',
      order: [{kind: 'header', name: '찬양'}],
    });
    expect(store.template(id)?.template).not.toHaveProperty('time');
    expect(store.template(id)?.template.order[0]?.id).not.toBe(itemId(1));
    expect(events.templatesListChanged).toHaveBeenCalledTimes(1);
  });

  it('updates and deletes a 예배 순서 and a 템플릿', async () => {
    const {store, files} = setUp([serviceFile(SUNDAY_ID, [])]);
    const sunday = store.service(SUNDAY);
    const template = store.template(TEMPLATE);

    expect(
      await store.apply({
        type: 'service.update',
        service: {
          ...(sunday?.service ?? serviceFile(SUNDAY_ID, []).data),
          name: '새 이름',
        },
        baseRevision: 1,
      }),
    ).toEqual({ok: true, value: {id: SUNDAY, revision: 2}});
    expect(
      await store.apply({
        type: 'template.update',
        template: {
          ...(template?.template ?? templateFile().data),
          name: '새 템플릿',
        },
        baseRevision: 1,
      }),
    ).toEqual({ok: true, value: {id: TEMPLATE, revision: 2}});
    await store.apply({type: 'service.delete', serviceId: SUNDAY});
    await store.apply({type: 'template.delete', templateId: TEMPLATE});

    expect(store.serviceList()).toEqual([]);
    expect(store.templateList()).toEqual([]);
    expect(files.removed).toHaveLength(2);
  });

  describe('refusals', () => {
    const MISSING_TEMPLATE = testId(
      templateIdSchema,
      '00000000-0000-4000-8000-000000000f01',
    );
    const MISSING_SERVICE = testId(
      serviceIdSchema,
      '00000000-0000-4000-8000-000000000f02',
    );

    it('refuses a 예배 순서 from a 템플릿 that does not exist and creates nothing', async () => {
      const {store} = setUp();
      const before = store.serviceList().length;
      expect(
        await store.apply({
          type: 'service.create',
          name: '주일 예배',

          templateId: MISSING_TEMPLATE,
        }),
      ).toMatchObject({ok: false, error: {reason: 'not-found'}});
      expect(store.serviceList()).toHaveLength(before);
    });

    it('refuses to delete the open 예배 순서 and keeps it', async () => {
      const {store} = setUp([serviceFile(SUNDAY_ID, [])], {
        openServiceId: SUNDAY_ID,
      });
      expect(
        await store.apply({type: 'service.delete', serviceId: SUNDAY}),
      ).toMatchObject({ok: false, error: {reason: 'invalid'}});
      expect(store.service(SUNDAY)).toBeDefined();
    });

    it('refuses to delete a 예배 순서 that does not exist', async () => {
      const {store} = setUp();
      expect(
        await store.apply({
          type: 'service.delete',
          serviceId: MISSING_SERVICE,
        }),
      ).toMatchObject({ok: false, error: {reason: 'not-found'}});
    });

    it.each([
      {from: {kind: 'service', id: MISSING_SERVICE}},
      {from: {kind: 'template', id: MISSING_TEMPLATE}},
    ] as const)(
      'refuses an import from a missing $from.kind',
      async ({from}) => {
        const {store} = setUp([serviceFile(SUNDAY_ID, [])]);
        expect(
          await store.apply({
            type: 'service.importItems',
            serviceId: SUNDAY,
            from,
            itemIds: [],
          }),
        ).toMatchObject({ok: false, error: {reason: 'not-found'}});
      },
    );

    it('refuses an import into a 예배 순서 that does not exist', async () => {
      const {store} = setUp([serviceFile(EVENING_ID, [])]);
      expect(
        await store.apply({
          type: 'service.importItems',
          serviceId: MISSING_SERVICE,
          from: {kind: 'service', id: EVENING},
          itemIds: [],
        }),
      ).toMatchObject({ok: false, error: {reason: 'not-found'}});
    });
  });
});
