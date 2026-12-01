import {
  FirebaseAdminAuthLike,
  FirestoreAdminLike,
  FirestoreCollectionRefLike,
  FirestoreCollectionSnapLike,
  FirestoreDocRefLike,
  FirestoreDocSnapLike,
  FirestoreTransactionLike,
} from '../server/firestoreAuth';

function deepClone<T>(val: T): T {
  if (val === null || val === undefined) return val;
  return JSON.parse(JSON.stringify(val));
}

function getNestedField(obj: Record<string, any>, fieldPath: string): any {
  return fieldPath.split('.').reduce((acc: any, part: string) => (acc ? acc[part] : undefined), obj);
}

function matchesWhere(docData: Record<string, any>, field: string, op: string, value: any): boolean {
  const actual = getNestedField(docData, field);
  switch (op) {
    case '==':
      return actual === value;
    case '!=':
      return actual !== value;
    case 'in':
      return Array.isArray(value) && value.includes(actual);
    case 'not-in':
      return Array.isArray(value) && !value.includes(actual);
    case '>':
      return actual > value;
    case '>=':
      return actual >= value;
    case '<':
      return actual < value;
    case '<=':
      return actual <= value;
    default:
      return false;
  }
}

function mergeObjects(target: Record<string, any>, source: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = deepClone(target);
  for (const [k, v] of Object.entries(source)) {
    if (v === undefined) continue;
    out[k] = deepClone(v);
  }
  return out;
}

export class AcidFirestoreCluster {
  private collections = new Map<string, Map<string, Record<string, any>>>();
  private versions = new Map<string, number>();
  private tokenUidMap = new Map<string, string>();
  private failWriteOnCollection: string | null = null;
  private unavailable = false;
  public transactionAttemptCount = 0;
  public contentionRetryCount = 0;

  seedCollection(collectionName: string, docs: Array<{ id?: string; [k: string]: any }>): void {
    const col = this.ensureCol(collectionName);
    for (const d of docs) {
      const id = String(d.id || d.customerId || d.staffId || d.idempotencyKey || '');
      if (!id) continue;
      col.set(id, deepClone(d));
      const key = `${collectionName}/${id}`;
      this.versions.set(key, (this.versions.get(key) || 0) + 1);
    }
  }

  seedDoc(collectionName: string, docId: string, data: Record<string, any>): void {
    const col = this.ensureCol(collectionName);
    col.set(docId, deepClone(data));
    const key = `${collectionName}/${docId}`;
    this.versions.set(key, (this.versions.get(key) || 0) + 1);
  }

  getDocs(collectionName: string): Record<string, any>[] {
    const col = this.collections.get(collectionName);
    if (!col) return [];
    return Array.from(col.values()).map((d) => deepClone(d));
  }

  getDoc(collectionName: string, docId: string): Record<string, any> | undefined {
    const val = this.collections.get(collectionName)?.get(docId);
    return val ? deepClone(val) : undefined;
  }

  setTokenUid(firebaseIdToken: string, uid: string): void {
    this.tokenUidMap.set(firebaseIdToken, uid);
  }

  failNextWriteOn(collectionName: string): void {
    this.failWriteOnCollection = collectionName;
  }

  setUnavailable(flag: boolean): void {
    this.unavailable = flag;
  }

  private ensureCol(name: string): Map<string, Record<string, any>> {
    let col = this.collections.get(name);
    if (!col) {
      col = new Map();
      this.collections.set(name, col);
    }
    return col;
  }

  private assertAvailable(): void {
    if (this.unavailable) {
      const err: any = new Error('UNAVAILABLE: Simulated Firestore service outage.');
      err.code = 14;
      throw err;
    }
  }

  private makeSnap(docId: string, data: Record<string, any> | undefined): FirestoreDocSnapLike {
    return {
      exists: data !== undefined,
      id: docId,
      data: () => (data !== undefined ? deepClone(data) : undefined),
    };
  }

  readonly adminAuth: FirebaseAdminAuthLike = {
    verifyIdToken: async (token: string) => {
      const uid = this.tokenUidMap.get(token);
      if (!uid) {
        throw new Error('Invalid Firebase ID token');
      }
      return { uid };
    },
  };

  readonly db: FirestoreAdminLike = {
    collection: (collectionName: string): FirestoreCollectionRefLike => {
      const makeDocRef = (docId: string): FirestoreDocRefLike => ({
        id: docId,
        path: `${collectionName}/${docId}`,
        get: async () => {
          this.assertAvailable();
          const data = this.collections.get(collectionName)?.get(docId);
          return this.makeSnap(docId, data);
        },
      });

      const queryAll = (filters: Array<{ field: string; op: string; val: any }>, max?: number): FirestoreCollectionSnapLike => {
        this.assertAvailable();
        const col = this.collections.get(collectionName);
        if (!col) return { empty: true, docs: [] };
        let entries = Array.from(col.entries()).filter(([, data]) =>
          filters.every((f) => matchesWhere(data, f.field, f.op, f.val))
        );
        if (typeof max === 'number') {
          entries = entries.slice(0, max);
        }
        const docs = entries.map(([id, data]) => this.makeSnap(id, data));
        return { empty: docs.length === 0, docs };
      };

      const makeWhereChain = (filters: Array<{ field: string; op: string; val: any }>) => ({
        limit: (n: number) => ({
          get: async () => queryAll(filters, n),
        }),
        get: async () => queryAll(filters),
      });

      return {
        doc: (docId: string) => makeDocRef(docId),
        limit: (n: number) => ({
          get: async () => queryAll([], n),
        }),
        where: (field: string, op: any, val: any) =>
          makeWhereChain([{ field, op: String(op), val }]),
        get: async () => queryAll([]),
      };
    },

    doc: (pathStr: string): FirestoreDocRefLike => {
      const parts = pathStr.split('/').filter(Boolean);
      const collectionName = parts[0] || '';
      const docId = parts.slice(1).join('/');
      return this.db.collection(collectionName).doc(docId);
    },

    runTransaction: async <T>(fn: (tx: FirestoreTransactionLike) => Promise<T>): Promise<T> => {
      this.assertAvailable();
      const maxAttempts = 6;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        this.transactionAttemptCount += 1;
        const readVersions = new Map<string, number>();
        const stagedWrites: Array<{
          type: 'set' | 'update' | 'delete';
          colName: string;
          docId: string;
          data?: Record<string, any>;
          merge?: boolean;
        }> = [];

        const tx: FirestoreTransactionLike = {
          get: async (ref: FirestoreDocRefLike) => {
            this.assertAvailable();
            const path = ref.path || '';
            const [colName, ...rest] = path.split('/');
            const docId = rest.join('/') || ref.id;
            const fullKey = `${colName}/${docId}`;
            const curVer = this.versions.get(fullKey) || 0;
            if (!readVersions.has(fullKey)) {
              readVersions.set(fullKey, curVer);
            }
            const data = this.collections.get(colName)?.get(docId);
            return this.makeSnap(docId, data);
          },
          set: (ref: FirestoreDocRefLike, data: Record<string, any>, options?: { merge?: boolean }) => {
            const path = ref.path || '';
            const [colName, ...rest] = path.split('/');
            const docId = rest.join('/') || ref.id;
            stagedWrites.push({
              type: 'set',
              colName,
              docId,
              data: deepClone(data),
              merge: options?.merge,
            });
          },
          update: (ref: FirestoreDocRefLike, data: Record<string, any>) => {
            const path = ref.path || '';
            const [colName, ...rest] = path.split('/');
            const docId = rest.join('/') || ref.id;
            stagedWrites.push({
              type: 'update',
              colName,
              docId,
              data: deepClone(data),
            });
          },
          delete: (ref: FirestoreDocRefLike) => {
            const path = ref.path || '';
            const [colName, ...rest] = path.split('/');
            const docId = rest.join('/') || ref.id;
            stagedWrites.push({
              type: 'delete',
              colName,
              docId,
            });
          },
        };

        const result = await fn(tx);

        this.assertAvailable();

        // Optimistic concurrency check: verify every read doc still matches read version
        let conflicted = false;
        for (const [fullKey, expectedVer] of readVersions.entries()) {
          const liveVer = this.versions.get(fullKey) || 0;
          if (liveVer !== expectedVer) {
            conflicted = true;
            break;
          }
        }
        if (conflicted) {
          this.contentionRetryCount += 1;
          await new Promise((r) => setTimeout(r, 2 * (attempt + 1)));
          continue;
        }

        // Failure injection check BEFORE committing any staged mutation -> proves atomic rollback
        if (this.failWriteOnCollection) {
          const targetFailCol = this.failWriteOnCollection;
          const touchesFailCol = stagedWrites.some((w) => w.colName === targetFailCol);
          if (touchesFailCol) {
            this.failWriteOnCollection = null;
            throw new Error(`SIMULATED_TX_COMMIT_FAILURE on collection "${targetFailCol}"`);
          }
        }

        // Commit ALL staged writes atomically
        for (const w of stagedWrites) {
          const col = this.ensureCol(w.colName);
          const fullKey = `${w.colName}/${w.docId}`;
          if (w.type === 'delete') {
            col.delete(w.docId);
          } else if (w.type === 'update') {
            const existing = col.get(w.docId);
            if (!existing) {
              throw new Error(`NOT_FOUND: Document ${fullKey} does not exist for update.`);
            }
            col.set(w.docId, mergeObjects(existing, w.data || {}));
          } else {
            const existing = w.merge ? col.get(w.docId) : undefined;
            col.set(w.docId, existing ? mergeObjects(existing, w.data || {}) : deepClone(w.data || {}));
          }
          this.versions.set(fullKey, (this.versions.get(fullKey) || 0) + 1);
        }

        return result;
      }

      throw new Error('ABORTED: Firestore transaction contention retry limit exceeded.');
    },
  };
}
