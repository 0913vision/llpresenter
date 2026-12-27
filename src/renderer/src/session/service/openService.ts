import {logFailure} from '@renderer/platform/logFailure';
import {create} from 'zustand';
import type {LlpApi} from '@contracts/ipc/api';
import type {Result} from '@core/common/result';
import {sameJson} from '@core/common/sameJson';
import {
  recordSelection,
  restoreSelection,
  withTypedUndoStep,
  type ListSelection,
} from '@core/common/undoHistory';
import type {ServiceDocument} from '@core/schema/services/contentDocuments';
import type {EditFailure} from '@core/schema/services/contentEdit';
import {
  SERVICE_LIMITS,
  hasSlides,
  type Service,
  type ServiceItem,
  type SlidesItem,
} from '@core/schema/services/service';
import type {Slide} from '@core/schema/slides/slide';
import {withOneSermonTitle} from '@core/slides';
import {pendingWritesOf} from '@renderer/platform/documents/pendingWrites';
import type {Notice} from '@renderer/ui/popups/notices';
import {useShow} from '../show/showStore';
import {orderSelection} from './orderHistorySelection';
import {serviceEditNotice} from './serviceProblem';
import {
  undoTimeline,
  type UndoOwner,
  type UndoPlace,
} from '@renderer/platform/undo/undoTimeline';
import {createServiceItemId} from '@core/schema/common/ids';
import {limitReason} from '@core/common/limitReason';
import {changedPlace, pickedItems} from '@core/services';

type Order = Service['order'];
type EditApi = Pick<LlpApi, 'services' | 'content' | 'log'>;

interface OrderSelection extends ListSelection {
  readonly slides?: ListSelection | undefined;
}

interface Step {
  readonly serviceId: Service['id'];
  readonly before: Order;
  readonly after: Order;
  readonly key?: string | undefined;
  readonly time: number;
  readonly movedIds?: readonly string[] | undefined;
  readonly beforeSelection: OrderSelection;
  readonly afterSelection: OrderSelection;
  readonly deckId?: string | undefined;
}

/** The open 예배 순서 as this window edits it, with what it has not sent yet. */
export interface OpenServiceView {
  readonly service: Service | null;
  readonly readOnly: boolean;
  readonly past: readonly Step[];
  readonly future: readonly Step[];
}

/** The 예배 순서 open in this window, with its undo and redo steps. */
export const useOpenService = create<OpenServiceView>(() => ({
  service: null,
  readOnly: false,
  past: [],
  future: [],
}));

interface LocalFailure {
  readonly reason: 'busy' | 'request-failed' | 'full';
  readonly message: string;
}
/** Whether an edit of the open 예배 순서 was saved, or why it was refused. */
export type OpenServiceResult = Result<boolean, EditFailure | LocalFailure>;

/** Changes the order, or says why it can't. */
export type OrderChange = (
  service: Service,
) => Result<Order, EditFailure | LocalFailure>;

interface Waiting {
  change: OrderChange;
  readonly key: string | undefined;
  readonly done: Array<(result: OpenServiceResult) => void>;
}

/** How an edit of the open 예배 순서 joins the undo history. */
export interface EditOptions {
  readonly beforeSelection?: ListSelection | undefined;
  readonly afterSelection?: ListSelection | undefined;
  readonly deckId?: string | undefined;
  readonly selectInserted?: boolean;
  /** The rows moved together, since the two orders alone can be ambiguous. */
  readonly movedIds?: readonly string[] | undefined;
  /** Edits with the same key right after another count as one. */
  readonly key?: string | undefined;
  /** An undo or a redo makes no step of its own. */
  readonly replay?: boolean;
}

function refuse(
  reason: 'invalid' | 'not-found' | 'read-only' | 'stale',
  message: string,
): {readonly ok: false; readonly error: EditFailure} {
  return {ok: false, error: {reason, message}};
}

/** The one editor of the open 예배 순서: every change goes through it, in order. */
class OpenServiceEditor {
  private base: ServiceDocument | null = null;
  private readonly waiting: Waiting[] = [];
  private sending = false;

  constructor(private readonly api: EditApi) {}

  /** Follows a document the main process has, unless it is older. */
  accept(document: ServiceDocument | null): void {
    if (
      document !== null &&
      this.base?.service.id === document.service.id &&
      document.revision < this.base.revision
    ) {
      return;
    }
    const sameService = document?.service.id === this.base?.service.id;
    if (!sameService) {
      for (const {done} of this.waiting.splice(0)) {
        for (const answer of done) {
          answer(refuse('not-found', 'Another service opened'));
        }
      }
      useOpenService.setState({past: [], future: []});
      undoTimeline.forget(serviceHistory);
    }
    this.base = document;
    // NOTE(0913vision): Main sends its new document before it answers the
    // change on its way, so the document may already hold that change: shown
    // with the change applied again, an added slide would be in twice. The
    // answer shows the document.
    if (sameService && this.sending) return;
    this.show();
  }

  edit(change: OrderChange, options: EditOptions): Promise<OpenServiceResult> {
    const {service, readOnly} = useOpenService.getState();
    if (service === null) {
      return Promise.resolve(refuse('not-found', 'No service is open'));
    }
    if (readOnly) {
      return Promise.resolve(refuse('read-only', 'The service is read-only'));
    }
    const result = change(service);
    if (!result.ok) return Promise.resolve(result);
    if (sameJson(service.order, result.value)) {
      return Promise.resolve({ok: true, value: false});
    }
    const previous = useOpenService.getState();
    if (options.replay !== true) {
      this.record(service, result.value, options);
    }
    const recorded = useOpenService.getState().past;
    const last = this.waiting.at(-1);
    const joins =
      options.key !== undefined &&
      last?.key === options.key &&
      !(this.sending && this.waiting.length === 1);
    return new Promise(resolve => {
      if (joins) {
        last.change = change;
        last.done.push(resolve);
      } else {
        this.waiting.push({
          change,
          key: options.key,
          done: [
            result => {
              if (
                !result.ok &&
                recorded !== previous.past &&
                options.key === undefined &&
                useOpenService.getState().past === recorded &&
                result.error.reason !== 'write-failed'
              ) {
                useOpenService.setState({
                  past: previous.past,
                  future: previous.future,
                });
                undoTimeline.drop(serviceHistory);
              }
              resolve(result);
            },
          ],
        });
      }
      this.show();
      this.send().catch((error: unknown) => this.fail(error));
    });
  }

  private record(service: Service, after: Order, options: EditOptions) {
    const order = orderSelection(service.order);
    const beforeSelection =
      options.deckId === undefined
        ? (options.beforeSelection ?? order)
        : {...order, slides: options.beforeSelection};
    const existing = new Set(service.order.map(row => row.id));
    const inserted = options.selectInserted
      ? after.filter(row => !existing.has(row.id))
      : [];
    const choice =
      options.deckId !== undefined
        ? order
        : (options.afterSelection ??
          (inserted.length > 0
            ? {ids: inserted.map(row => row.id), focus: inserted.at(-1)?.id}
            : beforeSelection));
    const afterSelection: OrderSelection = {
      ...recordSelection(after, new Set(choice.ids), choice.focus),
      slides:
        options.deckId === undefined
          ? undefined
          : (options.afterSelection ?? options.beforeSelection),
    };
    const {past, joined} = withTypedUndoStep(useOpenService.getState().past, {
      serviceId: service.id,
      before: service.order,
      after,
      key: options.key,
      movedIds: options.movedIds,
      beforeSelection,
      afterSelection,
      deckId: options.deckId,
      time: Date.now(),
    });
    useOpenService.setState({past, future: []});
    if (!joined) undoTimeline.record(serviceHistory);
  }

  /** What is shown: the document with every change that waits. */
  private show(): void {
    const {base} = this;
    let service = base?.service ?? null;
    if (service !== null) {
      for (const {change} of this.waiting) {
        const result = change(service);
        if (result.ok) service = {...service, order: result.value};
      }
    }
    useOpenService.setState({service, readOnly: base?.access === 'readOnly'});
  }

  private async send(): Promise<void> {
    if (this.sending) return;
    this.sending = true;
    try {
      for (
        let next = this.waiting[0];
        next !== undefined;
        next = this.waiting[0]
      ) {
        const result = await this.sendOne(next.change);
        if (this.waiting[0] !== next) continue;
        this.waiting.shift();
        this.show();
        for (const answer of next.done) answer(result);
      }
    } finally {
      this.sending = false;
    }
  }

  private isCurrent(base: ServiceDocument): boolean {
    return this.base?.service.id === base.service.id;
  }

  private async sendOne(change: OrderChange): Promise<OpenServiceResult> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const {base} = this;
      if (base === null) return refuse('not-found', 'No service is open');
      const result = change(base.service);
      if (!result.ok) return result;
      const service = {...base.service, order: result.value};
      const saved = await this.api.content.edit({
        type: 'service.update',
        baseRevision: base.revision,
        service,
      });
      if (!this.isCurrent(base)) {
        return refuse('not-found', 'Another service opened');
      }
      const applied = saved.ok
        ? saved.value
        : saved.error.reason === 'write-failed'
          ? saved.error.applied
          : undefined;
      if (applied?.revision != null) {
        if ((this.base?.revision ?? 0) <= applied.revision) {
          this.base = {...base, service, revision: applied.revision};
        }
        return saved.ok ? {ok: true, value: true} : saved;
      }
      if (saved.ok) return {ok: true, value: true};
      if (saved.error.reason !== 'stale') return saved;
      const fresh = await this.api.services.get(base.service.id);
      if (fresh === null) return refuse('not-found', 'The service is gone');
      if (!this.isCurrent(base)) {
        return refuse('not-found', 'Another service opened');
      }
      this.base = fresh;
    }
    return refuse('stale', 'The service keeps changing');
  }

  private fail(error: unknown): void {
    logFailure(this.api, 'Could not save an edit of the open service', error);
    const failed: OpenServiceResult = {
      ok: false,
      error: {
        reason: 'request-failed',
        message: error instanceof Error ? error.message : String(error),
      },
    };
    for (const {done} of this.waiting.splice(0)) {
      for (const answer of done) answer(failed);
    }
    this.show();
  }
}

const editors = new WeakMap<EditApi, OpenServiceEditor>();

function editorOf(api: EditApi): OpenServiceEditor {
  let editor = editors.get(api);
  if (editor === undefined) {
    editor = new OpenServiceEditor(api);
    editors.set(api, editor);
  }
  return editor;
}

/**
 * Changes the open 예배 순서. It shows at once, and the promise answers when
 * the main process has it.
 */
export function editOpenService(
  change: OrderChange,
  options: EditOptions = {},
): Promise<OpenServiceResult> {
  const api = window.llp;
  if (api === undefined) {
    return Promise.resolve(refuse('not-found', 'No service is open'));
  }
  return pendingWritesOf(api).run({
    write: () => editorOf(api).edit(change, options),
    refused: {
      ok: false,
      error: {reason: 'busy', message: 'Edits stopped for closing'},
    },
    sent: result => result.ok || result.error.reason === 'write-failed',
  });
}

/** Reads the source again at confirmation and appends one undoable selection. */
export async function importServiceItems(
  serviceId: Service['id'],
  itemIds: readonly string[],
  read: () => Promise<Order | null>,
): Promise<string | undefined> {
  const source = await read();
  if (source === null || itemIds.length === 0) return undefined;
  const wanted = new Set(itemIds);
  if (source.filter(item => wanted.has(item.id)).length !== wanted.size) {
    return undefined;
  }
  const copies = pickedItems(source, wanted).map(item => ({
    ...item,
    id: createServiceItemId(crypto.randomUUID()),
  }));
  const first = copies[0];
  if (first === undefined) return undefined;
  const result = await editOpenService(
    service => {
      if (
        service.id !== serviceId ||
        useShow.getState().serviceId !== serviceId
      ) {
        return refuse('not-found', 'Another service opened');
      }
      if (service.order.length + copies.length > SERVICE_LIMITS.items) {
        return {
          ok: false,
          error: {
            reason: 'full',
            message: limitReason('예배 순서 항목', SERVICE_LIMITS.items),
          },
        };
      }
      return {ok: true, value: [...service.order, ...copies]};
    },
    {afterSelection: {ids: [first.id], focus: first.id}},
  );
  return (result.ok ? result.value : result.error.reason === 'write-failed') &&
    useShow.getState().serviceId === serviceId
    ? first.id
    : undefined;
}

/** Changes one item of the open 예배 순서; null refuses. */
export function editItem(
  itemId: string,
  change: (item: ServiceItem) => ServiceItem | null,
  options: EditOptions = {},
): Promise<OpenServiceResult> {
  return editOpenService(service => {
    const item = service.order.find(row => row.id === itemId);
    const changed = item === undefined ? null : change(item);
    if (changed === null) {
      return refuse('not-found', 'The item no longer takes this change');
    }
    return {
      ok: true,
      value: service.order.map(row => (row.id === itemId ? changed : row)),
    };
  }, options);
}

/** Changes the slides of an item of the open 예배 순서. */
export function editItemSlides(
  itemId: string,
  change: (slides: readonly Slide[], item: SlidesItem) => readonly Slide[],
  options: EditOptions = {},
): Promise<OpenServiceResult> {
  return editItem(
    itemId,
    item => {
      if (!hasSlides(item)) return null;
      const changed = change(item.slides, item);
      const slides =
        item.kind === 'sermon'
          ? withOneSermonTitle(item.slides, changed)
          : changed;
      return slides === item.slides ? item : {...item, slides};
    },
    options,
  );
}

function replay(direction: 'undo' | 'redo'): Promise<OpenServiceResult> {
  const {past, future} = useOpenService.getState();
  const step = (direction === 'undo' ? past : future).at(-1);
  if (step === undefined) return Promise.resolve({ok: true, value: false});
  const [expected, wanted] =
    direction === 'undo'
      ? [step.after, step.before]
      : [step.before, step.after];
  return editOpenService(
    service => {
      if (!sameJson(service.order, expected)) {
        return refuse('stale', 'The service order changed after this edit');
      }
      return {ok: true, value: wanted};
    },
    {replay: true},
  ).then(result => {
    if (!result.ok) return result;
    const now = useOpenService.getState();
    useOpenService.setState(
      direction === 'undo'
        ? {
            past: now.past.filter(entry => entry !== step),
            future: [...now.future, step],
          }
        : {
            past: [...now.past, step],
            future: now.future.filter(entry => entry !== step),
          },
    );
    return result;
  });
}

/** Takes back the last edit of the open 예배 순서. */
export function undoService(): Promise<OpenServiceResult> {
  return replay('undo');
}

/**
 * A notice can take back its own insertion while it is still the latest
 * service edit. A later edit or a change of service expires the action.
 */
export function insertionUndo(
  itemId: string,
  report: (notice: Notice) => void,
): Notice['actions'] {
  const step = useOpenService.getState().past.at(-1);
  if (
    !step ||
    step.before.some(row => row.id === itemId) ||
    !step.after.some(row => row.id === itemId)
  ) {
    return [];
  }
  const undo = (): void => {
    if (
      useOpenService.getState().past.at(-1) !== step ||
      undoTimeline.get().busy
    ) {
      return;
    }
    undoService()
      .then(result => {
        if (result.ok && result.value) undoTimeline.drop(serviceHistory);
        const notice = serviceEditNotice(result);
        if (notice) report(notice);
      })
      .catch((error: unknown) =>
        console.error('Could not undo the insertion', error),
      );
  };
  return [{icon: 'undo', label: '되돌리기', onSelect: undo}];
}

/** Makes the last undone edit of the open 예배 순서 again. */
export function redoService(): Promise<OpenServiceResult> {
  return replay('redo');
}

let lastPlace: UndoPlace | undefined;

function replayPlace(step: Step, kind: 'undo' | 'redo'): UndoPlace | undefined {
  const [from, to] =
    kind === 'undo' ? [step.after, step.before] : [step.before, step.after];
  const recorded = kind === 'undo' ? step.beforeSelection : step.afterSelection;
  if (step.deckId !== undefined) {
    const item = to.find(row => row.id === step.deckId);
    if (item !== undefined && hasSlides(item)) {
      const selection = restoreSelection(item.slides, recorded.slides);
      if (selection !== undefined) {
        return {
          kind: 'service',
          itemId: item.id,
          slideId: selection.focus,
          selection,
        };
      }
    }
  } else {
    const selection = restoreSelection(to, recorded);
    if (selection?.focus !== undefined) {
      return {
        kind: 'service',
        itemId: selection.focus,
        itemIds: selection.ids,
        orderIds: to.map(row => row.id),
        selection,
      };
    }
  }
  if (step.movedIds !== undefined || to.length > from.length) {
    const moved = new Set(step.movedIds);
    const before = new Set(from.map(item => item.id));
    const itemIds = to
      .filter(item => moved.has(item.id) || !before.has(item.id))
      .map(item => item.id);
    const itemId = itemIds[0];
    if (itemId !== undefined) return {kind: 'service', itemId, itemIds};
  }
  const changed = changedPlace(from, to);
  if (changed !== undefined) {
    return {
      kind: 'service',
      itemId: changed.itemId,
      slideId: step.deckId === undefined ? undefined : changed.slideId,
    };
  }
  return undefined;
}

/** The service edits, as one history of the window's 실행 취소. */
const serviceHistory: UndoOwner = {
  replay: (kind, report) => {
    const {past, future} = useOpenService.getState();
    const step = (kind === 'undo' ? past : future).at(-1);
    return replay(kind).then(result => {
      const notice = serviceEditNotice(result);
      if (notice !== null) report(notice);
      lastPlace =
        result.ok && step !== undefined ? replayPlace(step, kind) : undefined;
      return result.ok;
    });
  },
  place: () => lastPlace,
};

/** The item of the open 예배 순서 with this id, as this window edits it. */
export function useServiceItem(itemId: string | null): ServiceItem | undefined {
  return useOpenService(view =>
    view.service?.order.find(item => item.id === itemId),
  );
}

/** The item of the open 예배 순서 with this id, if it is still there. */
export function serviceItem(itemId: string): ServiceItem | undefined {
  return useOpenService
    .getState()
    .service?.order.find(item => item.id === itemId);
}

/**
 * Follows the document of the open 예배 순서.
 *
 * @returns A function that stops following. Always call it.
 */
export function startOpenServiceSync(): () => void {
  const api = window.llp;
  if (api === undefined) return () => undefined;
  const editor = editorOf(api);
  let stopped = false;
  let open: string | null = null;
  const read = (id: string | null): void => {
    if (open === id) return;
    open = id;
    if (id === null) {
      editor.accept(null);
      return;
    }
    api.services.get(id).then(
      document => {
        if (!stopped && open === id) editor.accept(document);
      },
      () => undefined,
    );
  };
  const stops = [
    useShow.subscribe(view => read(view.serviceId)),
    api.services.subscribe(change => {
      if (change.serviceId === open) editor.accept(change.document);
    }),
  ];
  read(useShow.getState().serviceId);
  return () => {
    stopped = true;
    for (const stop of stops) stop();
  };
}
