import type {Revision} from '@core/schema/services/contentDocuments';
import type {FileAccess} from '@core/schema/common/fileFormat';
import type {StoredFile} from './library';

const FIRST_REVISION = 1;

/** A document in the main process: its content, revision, access, and file. */
export interface StoredDocument<T> {
  readonly data: T;
  readonly revision: Revision;
  readonly access: FileAccess;
  readonly file: string;
  readonly savedAt?: number;
}

/**
 * The documents of one kind, by id. A document's revision starts at 1 when it
 * is read or created, and grows by one with every change stored here; it
 * lives only in memory.
 */
export class DocumentCollection<T extends {readonly id: string}> {
  private readonly removedRevisions = new Map<string, Revision>();
  private readonly documents = new Map<string, StoredDocument<T>>();

  constructor(loaded: ReadonlyMap<string, StoredFile<T>> = new Map()) {
    for (const [id, stored] of loaded) {
      this.documents.set(id, {...stored, revision: FIRST_REVISION});
    }
  }

  get(id: string): StoredDocument<T> | undefined {
    return this.documents.get(id);
  }

  all(): ReadonlyArray<StoredDocument<T>> {
    return [...this.documents.values()];
  }

  /** Stores a changed document, one revision higher. */
  replace(current: StoredDocument<T>, data: T): StoredDocument<T> {
    const next = {...current, data, revision: current.revision + 1};
    this.documents.set(data.id, next);
    return next;
  }

  /** Stores a new document at the first revision. */
  add(data: T, file: string): StoredDocument<T> {
    const added: StoredDocument<T> = {
      data,
      file,
      access: 'editable',
      revision: (this.removedRevisions.get(data.id) ?? 0) + 1,
    };
    this.removedRevisions.delete(data.id);
    this.documents.set(data.id, added);
    return added;
  }

  reload(stored: StoredFile<T>): void {
    const previous = this.get(stored.data.id);
    const revision =
      (previous?.revision ?? this.removedRevisions.get(stored.data.id) ?? 0) +
      1;
    this.removedRevisions.delete(stored.data.id);
    this.documents.set(stored.data.id, {...stored, revision});
  }

  /** Restores an earlier document with a fresh revision so stale editors cannot write it. */
  restore(previous: StoredDocument<T>, file: string): StoredDocument<T> {
    const restored = {...previous, file, revision: previous.revision + 1};
    this.removedRevisions.delete(previous.data.id);
    this.documents.set(previous.data.id, restored);
    return restored;
  }

  /** Updates a document's location without changing its content revision. */
  relocate(current: StoredDocument<T>, file: string): void {
    this.documents.set(current.data.id, {...current, file});
  }

  /** Records a completed write even if a newer revision is already in memory. */
  markSaved(id: string, file: string): boolean {
    const current = this.get(id);
    if (current?.file !== file) return false;
    this.documents.set(id, {...current, savedAt: Date.now()});
    return true;
  }

  remove(id: string): void {
    const previous = this.get(id);
    if (previous) this.removedRevisions.set(id, previous.revision);
    this.documents.delete(id);
  }
}
