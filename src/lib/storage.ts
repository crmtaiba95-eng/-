import type { AuditLogEntry, AuthRecord, EncryptedBlob, ERPDatabase } from '../types/erp';
import { decryptString, encryptString, b64 } from './crypto';
import {
  ALL_CURRENCIES,
  DEFAULT_FX,
  DEFAULT_INVOICE_PRICE_TOLERANCE,
  SCHEMA_VERSION,
  addDays,
  catalogMatchesNameUnit,
  getLocalDateStr,
  getSeedData,
  inventoryItemMatchesNameUnit,
  invoicePriceToleranceValue,
  normalizedText,
  parseDurationDays,
  safeImg,
  uid
} from './utils';

export const IDB_NAME = 'labby_erp_indexeddb';
export const IDB_VERSION = 2;
export const IDB_STATE_STORE = 'app_state';
export const IDB_ATTACHMENTS_STORE = 'attachments';
export const IDB_AUDIT_STORE = 'audit_log_store';

export const AUTH_KEY = 'labby_local_auth_v1';
export const ENC_KEY = 'erp_encrypted_v1';
export const AUDIT_ENC_KEY = 'erp_audit_encrypted_v1';
export const LEGACY_IDB_KEY = 'erp_current_db';
export const LEGACY_LS_KEY = 'labby_procurement_erp_v3';
export const BRAND_CACHE_KEY = 'procurement_brand_name';

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = event => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(IDB_STATE_STORE)) {
        db.createObjectStore(IDB_STATE_STORE);
      }
      if (!db.objectStoreNames.contains(IDB_ATTACHMENTS_STORE)) {
        db.createObjectStore(IDB_ATTACHMENTS_STORE);
      }
      if (!db.objectStoreNames.contains(IDB_AUDIT_STORE)) {
        db.createObjectStore(IDB_AUDIT_STORE);
      }
    };
    let settled = false;
    req.onsuccess = () => {
      const db = req.result;
      if (settled) {
        db.close();
        return;
      }
      settled = true;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => {
      settled = true;
      reject(req.error || new Error('IndexedDB open failed'));
    };
    req.onblocked = () => {
      settled = true;
      reject(new Error('INDEXEDDB_BLOCKED'));
    };
  });
}

export const idb = {
  async get<T = unknown>(key: string, storeName = IDB_STATE_STORE): Promise<T | undefined> {
    const d = await openDB();
    return new Promise((resolve, reject) => {
      try {
        const tx = d.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).get(key);
        tx.oncomplete = () => {
          d.close();
          resolve(req.result as T | undefined);
        };
        tx.onabort = () => {
          d.close();
          reject(tx.error || req.error || new Error('IndexedDB read failed'));
        };
      } catch (err) {
        d.close();
        reject(err);
      }
    });
  },

  async set(key: string, value: unknown, storeName = IDB_STATE_STORE): Promise<void> {
    const d = await openDB();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(storeName, 'readwrite');
      const req = tx.objectStore(storeName).put(value, key);
      tx.oncomplete = () => {
        d.close();
        resolve();
      };
      tx.onabort = tx.onerror = () => {
        d.close();
        reject(tx.error || req.error || new Error('IndexedDB write failed'));
      };
    });
  },

  async setIfRevision(key: string, value: EncryptedBlob, expectedRevision: string | null): Promise<void> {
    const d = await openDB();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(IDB_STATE_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STATE_STORE);
      let conflict = false;
      const req = store.get(key);
      req.onsuccess = () => {
        const current = req.result as EncryptedBlob | undefined;
        let rev: string | null = null;
        try {
          rev = current ? b64.enc(current.iv) : null;
        } catch {
          conflict = true;
          tx.abort();
          return;
        }
        if (rev !== expectedRevision) {
          conflict = true;
          tx.abort();
          return;
        }
        store.put(value, key);
      };
      tx.oncomplete = () => {
        d.close();
        resolve();
      };
      tx.onabort = tx.onerror = () => {
        d.close();
        reject(new Error(conflict ? 'STALE_DATABASE' : 'IndexedDB write failed'));
      };
    });
  },

  async initializeAuth(record: AuthRecord): Promise<void> {
    const d = await openDB();
    return new Promise((resolve, reject) => {
      let conflict = false;
      try {
        const tx = d.transaction(IDB_STATE_STORE, 'readwrite');
        const store = tx.objectStore(IDB_STATE_STORE);
        const authReq = store.get(AUTH_KEY);
        const encReq = store.get(ENC_KEY);
        encReq.onsuccess = () => {
          if (authReq.result || encReq.result) {
            conflict = true;
            tx.abort();
            return;
          }
          store.put(record, AUTH_KEY);
        };
        tx.oncomplete = () => {
          d.close();
          resolve();
        };
        tx.onabort = () => {
          d.close();
          reject(new Error(conflict ? 'ACCOUNT_ALREADY_EXISTS' : 'IndexedDB auth write failed'));
        };
      } catch (err) {
        d.close();
        reject(err);
      }
    });
  },

  async delete(key: string, storeName = IDB_STATE_STORE): Promise<void> {
    const d = await openDB();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => {
        d.close();
        resolve();
      };
      tx.onabort = tx.onerror = () => {
        d.close();
        reject(tx.error || new Error('IndexedDB delete failed'));
      };
    });
  }
};

// ==================== SPLIT ENCRYPTED ATTACHMENT STORE ====================
export async function saveAttachment(dataUrl: string, key: CryptoKey): Promise<string> {
  const safe = safeImg(dataUrl);
  if (!safe) throw new Error('Invalid image format');
  const id = uid('ATT');
  const enc = await encryptString(safe, key);
  await idb.set(id, enc, IDB_ATTACHMENTS_STORE);
  return id;
}

export async function loadAttachment(id: string | undefined, key: CryptoKey): Promise<string> {
  if (!id) return '';
  try {
    const blob = await idb.get<EncryptedBlob>(id, IDB_ATTACHMENTS_STORE);
    if (!blob) return '';
    const dec = await decryptString(blob, key);
    return safeImg(dec);
  } catch {
    return '';
  }
}

export async function saveAuditLogStore(entries: AuditLogEntry[], key: CryptoKey): Promise<void> {
  const trimmed = entries.slice(-5000);
  const enc = await encryptString(JSON.stringify(trimmed), key);
  await idb.set(AUDIT_ENC_KEY, enc, IDB_AUDIT_STORE);
}

export async function loadAuditLogStore(key: CryptoKey): Promise<AuditLogEntry[]> {
  try {
    const enc = await idb.get<EncryptedBlob>(AUDIT_ENC_KEY, IDB_AUDIT_STORE);
    if (!enc) return [];
    const parsed = JSON.parse(await decryptString(enc, key));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// ==================== MIGRATION & BACKUP NORMALIZATION ====================
function migrateToCatalogOnObject(d: ERPDatabase): void {
  d.catalog = Array.isArray(d.catalog) ? d.catalog : [];
  const nextSku = () => {
    let max = 0;
    for (const c of d.catalog) {
      const m = /^ITM-(\d+)$/i.exec(c.sku || '');
      if (m) max = Math.max(max, Number(m[1]));
    }
    return 'ITM-' + String(max + 1).padStart(4, '0');
  };
  const findCat = (name?: string, unit?: string) =>
    d.catalog.find(c => catalogMatchesNameUnit(c, name, unit)) || null;

  for (const inv of d.inventoryItems || []) {
    if (inv.catalogId && d.catalog.some(c => c.id === inv.catalogId)) continue;
    let c = findCat(inv.name, inv.unit);
    if (!c) {
      c = {
        id: uid('CAT'),
        sku: nextSku(),
        name: String(inv.name || '').trim(),
        category: '',
        unit: String(inv.unit || 'قطعة').trim(),
        notes: '',
        aliases: (inv.aliases || []).map(a => ({ name: a.name, unit: a.unit })),
        active: true,
        createdAt: new Date().toISOString()
      };
      d.catalog.push(c);
    }
    inv.catalogId = c.id;
  }

  const autoLink = <T extends { catalogId?: string; desc?: string; unit?: string }>(items: T[]) =>
    (items || []).map(it => {
      if (it.catalogId && d.catalog.some(c => c.id === it.catalogId)) return it;
      const c = findCat(it.desc, it.unit);
      return c ? { ...it, catalogId: c.id } : it;
    });

  for (const req of d.requests || []) {
    if (Array.isArray(req.items)) req.items = autoLink(req.items);
  }
  for (const q of d.quotes || []) {
    if (Array.isArray(q.items)) q.items = autoLink(q.items);
  }
  for (const po of d.purchaseOrders || []) {
    if (Array.isArray(po.items)) po.items = autoLink(po.items);
  }
}

export function migrateData(d: ERPDatabase): ERPDatabase {
  const today = getLocalDateStr();
  const from = Number(d.schemaVersion) || 3;
  d.auditLog = Array.isArray(d.auditLog) ? d.auditLog : [];
  d.purchaseInvoices = Array.isArray(d.purchaseInvoices) ? d.purchaseInvoices : [];
  d.inventoryStocktakes = Array.isArray(d.inventoryStocktakes) ? d.inventoryStocktakes : [];
  d.catalog = Array.isArray(d.catalog) ? d.catalog : [];
  d.settings = d.settings || ({} as ERPDatabase['settings']);
  d.fx = d.fx && typeof d.fx === 'object' ? d.fx : { ...DEFAULT_FX };
  d.fx.ratesToUSD = { ...DEFAULT_FX.ratesToUSD, ...(d.fx.ratesToUSD || {}) };
  d.fx.base = ALL_CURRENCIES.includes(d.fx.base as any) ? d.fx.base : DEFAULT_FX.base;

  const legacySnap = () => ({
    date: d.fx.updatedAt || today,
    savedAt: new Date().toISOString(),
    ratesToUSD: { ...d.fx.ratesToUSD },
    legacy: true
  });

  if (from < 4 && d.settings.companyName === 'LABBY PROCUREMENT') {
    d.settings.companyName = '';
    d.settings.logo = '';
    if (d.settings.companyWeb === 'https://labby-sy.com') d.settings.companyWeb = '';
    if (d.settings.companyContact === 'قسم المشتريات والعقود · دمشق') d.settings.companyContact = '';
  }
  if (typeof d.settings.operatorName !== 'string') d.settings.operatorName = '';
  d.settings.invoicePriceTolerance = invoicePriceToleranceValue(
    d.settings.invoicePriceTolerance ?? DEFAULT_INVOICE_PRICE_TOLERANCE
  );
  if (typeof d.settings.idleLockMinutes !== 'number' || d.settings.idleLockMinutes < 0) {
    d.settings.idleLockMinutes = 20;
  }

  for (const q of d.quotes || []) {
    if (q.awarded && !q.fxSnapshot) q.fxSnapshot = legacySnap();
    if (q.validUntil === undefined) {
      const n = parseDurationDays(q.validity);
      q.validUntil = n !== null && q.date ? addDays(q.date, n) : '';
    }
    if (q.leadDays === undefined) q.leadDays = parseDurationDays(q.delivery);
  }
  for (const r of d.requests || []) {
    if (!r.approvalStatus) r.approvalStatus = 'معتمد';
  }
  for (const p of d.purchaseOrders || []) {
    if (!p.approvalStatus) p.approvalStatus = 'معتمد';
    if (!p.fxSnapshot) p.fxSnapshot = legacySnap();
    if (p.expectedDate === undefined) {
      const n = parseDurationDays(p.delivery);
      p.expectedDate = n !== null && p.date ? addDays(p.date, n) : '';
    }
  }
  if (from < 4) {
    for (const s of d.suppliers || []) {
      const ev = s.eval;
      if (ev && ev.quality === 4 && ev.price === 4 && ev.delivery === 4 && !String(ev.notes || '').trim()) {
        s.eval = null;
      }
    }
  }
  if (from < 5) {
    migrateToCatalogOnObject(d);
  }
  d.schemaVersion = SCHEMA_VERSION;
  return d;
}

export function normalizeBackupData(data: any): ERPDatabase {
  if (
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data) ||
    !Array.isArray(data.suppliers) ||
    !Array.isArray(data.requests) ||
    !Array.isArray(data.quotes)
  ) {
    throw new Error('صيغة النسخة الاحتياطية غير صالحة.');
  }
  if (Number(data.schemaVersion) > SCHEMA_VERSION) {
    throw new Error('تتطلب هذه النسخة الاحتياطية إصداراً أحدث من التطبيق.');
  }
  const collections = [
    'suppliers',
    'requests',
    'quotes',
    'catalog',
    'purchaseOrders',
    'purchaseInvoices',
    'inventoryItems',
    'inventoryMovements',
    'inventoryReceipts',
    'inventoryIssues',
    'inventoryStocktakes',
    'auditLog'
  ];
  for (const key of collections) {
    if (
      data[key] !== undefined &&
      (!Array.isArray(data[key]) || data[key].some((x: unknown) => !x || typeof x !== 'object' || Array.isArray(x)))
    ) {
      throw new Error(`بيانات المجموعة غير صالحة: ${key}`);
    }
  }

  const seed = getSeedData();
  return migrateData({
    ...seed,
    ...data,
    schemaVersion: Number(data.schemaVersion) || 3,
    suppliers: data.suppliers,
    requests: data.requests,
    quotes: data.quotes,
    catalog: Array.isArray(data.catalog) ? data.catalog : [],
    purchaseOrders: Array.isArray(data.purchaseOrders) ? data.purchaseOrders : [],
    purchaseInvoices: Array.isArray(data.purchaseInvoices) ? data.purchaseInvoices : [],
    inventoryItems: Array.isArray(data.inventoryItems) ? data.inventoryItems : [],
    inventoryMovements: Array.isArray(data.inventoryMovements) ? data.inventoryMovements : [],
    inventoryReceipts: Array.isArray(data.inventoryReceipts) ? data.inventoryReceipts : [],
    inventoryIssues: Array.isArray(data.inventoryIssues) ? data.inventoryIssues : [],
    inventoryStocktakes: Array.isArray(data.inventoryStocktakes) ? data.inventoryStocktakes : [],
    auditLog: Array.isArray(data.auditLog) ? data.auditLog : [],
    settings: { ...seed.settings, ...(data.settings || {}) },
    fx: {
      ...seed.fx,
      ...(data.fx || {}),
      ratesToUSD: { ...seed.fx.ratesToUSD, ...(data.fx?.ratesToUSD || {}) }
    }
  });
}

/** Offloads any inline base64 images into encrypted attachment store so main JSON stays fast & lean */
export async function offloadAttachments(db: ERPDatabase, key: CryptoKey): Promise<ERPDatabase> {
  const clone = structuredClone(db);
  if (clone.settings.logo && safeImg(clone.settings.logo)) {
    const id = await saveAttachment(clone.settings.logo, key);
    clone.settings.logoId = id;
  }
  for (const q of clone.quotes || []) {
    for (const item of q.items || []) {
      if (item.image && safeImg(item.image) && !item.imageId) {
        item.imageId = await saveAttachment(item.image, key);
        delete item.image;
      }
    }
  }
  for (const po of clone.purchaseOrders || []) {
    for (const item of po.items || []) {
      if (item.image && safeImg(item.image) && !item.imageId) {
        item.imageId = await saveAttachment(item.image, key);
        delete item.image;
      }
    }
  }
  for (const rec of clone.inventoryReceipts || []) {
    if (rec.invoiceImage && safeImg(rec.invoiceImage) && !rec.invoiceImageId) {
      rec.invoiceImageId = await saveAttachment(rec.invoiceImage, key);
      delete rec.invoiceImage;
    }
  }
  return clone;
}

/** Rehydrates image attachments into a single backup object for export */
export async function hydrateAttachmentsForBackup(db: ERPDatabase, key: CryptoKey): Promise<ERPDatabase> {
  const clone = structuredClone(db);
  for (const q of clone.quotes || []) {
    for (const item of q.items || []) {
      if (!item.image && item.imageId) {
        const img = await loadAttachment(item.imageId, key);
        if (img) item.image = img;
      }
    }
  }
  for (const po of clone.purchaseOrders || []) {
    for (const item of po.items || []) {
      if (!item.image && item.imageId) {
        const img = await loadAttachment(item.imageId, key);
        if (img) item.image = img;
      }
    }
  }
  for (const rec of clone.inventoryReceipts || []) {
    if (!rec.invoiceImage && rec.invoiceImageId) {
      const img = await loadAttachment(rec.invoiceImageId, key);
      if (img) rec.invoiceImage = img;
    }
  }
  return clone;
}

export function rememberDocumentSequences(db: ERPDatabase): void {
  const map: Record<string, number> =
    db.documentSequences && typeof db.documentSequences === 'object' && !Array.isArray(db.documentSequences)
      ? { ...db.documentSequences }
      : {};
  const mark = (val?: string) => {
    const m = String(val || '').match(/^((?:RFQ|QT|PO|ISS)-\d{4}-)(\d+)$/);
    if (m && Number.isSafeInteger(Number(m[2]))) {
      map[m[1]] = Math.max(Number(map[m[1]]) || 0, Number(m[2]));
    }
  };
  for (const r of [...(db.requests || []), ...(db.quotes || []), ...(db.purchaseOrders || [])]) {
    mark((r as any).rfq);
    mark((r as any).no);
    mark((r as any).poNumber);
  }
  for (const i of db.inventoryIssues || []) mark(i.voucherNo);
  for (const a of db.auditLog || []) mark(a.ref);
  db.documentSequences = map;
}

export function collectUnlinkedLines(db: ERPDatabase) {
  const map = new Map<
    string,
    { key: string; desc: string; unit: string; count: number; sources: string[] }
  >();
  const add = (line: { catalogId?: string; desc?: string; unit?: string }, src: string) => {
    if (!line || !String(line.desc || '').trim()) return;
    if (line.catalogId && (db.catalog || []).some(c => c.id === line.catalogId)) return;
    const key = normalizedText(line.desc) + '|' + normalizedText(line.unit);
    let entry = map.get(key);
    if (!entry) {
      entry = {
        key,
        desc: String(line.desc).trim(),
        unit: String(line.unit || '').trim(),
        count: 0,
        sources: []
      };
      map.set(key, entry);
    }
    entry.count += 1;
    if (!entry.sources.includes(src)) entry.sources.push(src);
  };
  for (const r of db.requests || []) (r.items || []).forEach(l => add(l, `طلب ${r.rfq}`));
  for (const q of db.quotes || []) (q.items || []).forEach(l => add(l, `عرض ${q.no}`));
  for (const p of db.purchaseOrders || []) (p.items || []).forEach(l => add(l, `أمر ${p.poNumber}`));
  return [...map.values()];
}

export function findInventoryByLine(db: ERPDatabase, name?: string, unit?: string, catalogId?: string) {
  if (catalogId) {
    const byCat = (db.inventoryItems || []).find(i => i.catalogId === catalogId);
    if (byCat) return byCat;
  }
  return (db.inventoryItems || []).find(i => inventoryItemMatchesNameUnit(i, name, unit)) || null;
}
