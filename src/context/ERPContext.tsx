import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type {
  AuditLogEntry,
  AuthRecord,
  EncryptedBlob,
  ERPDatabase,
  PageId,
  Quote
} from '../types/erp';
import {
  b64,
  buildAuthRecord,
  decryptString,
  encryptString,
  hashesMatch,
  hashPassword,
  importDek,
  normalizeRecoveryKey,
  unwrapDek,
  wrapDek
} from '../lib/crypto';
import {
  AUTH_KEY,
  BRAND_CACHE_KEY,
  ENC_KEY,
  hydrateAttachmentsForBackup,
  idb,
  LEGACY_IDB_KEY,
  LEGACY_LS_KEY,
  loadAttachment,
  loadAuditLogStore,
  normalizeBackupData,
  offloadAttachments,
  rememberDocumentSequences,
  saveAttachment,
  saveAuditLogStore
} from '../lib/storage';
import { getSeedData, safeImg, SCHEMA_VERSION, uid } from '../lib/utils';

export type AuthMode = 'setup' | 'login' | 'recover';

export interface DialogOptions {
  title?: string;
  message: string;
  code?: string;
  input?: { type?: string; placeholder?: string; initialValue?: string };
  okText?: string;
  cancelText?: string;
  danger?: boolean;
  hideCancel?: boolean;
}

interface DialogInternal extends DialogOptions {
  resolve: (result: { ok: boolean; value: string | null }) => void;
}

export interface PageNavState {
  page: PageId;
  searchQuery?: string;
  highlightId?: string;
  quoteDraftId?: string | null;
  compareRfq?: string;
}

interface ERPContextValue {
  isAuthenticated: boolean;
  authMode: AuthMode;
  setAuthMode: (mode: AuthMode) => void;
  authRecord: AuthRecord | null;
  authInitError: string;
  pendingRecoveryKey: string;
  setPendingRecoveryAck: (ack: boolean) => void;
  pendingRecoveryAck: boolean;
  submitAuthForm: (opts: { password: string; confirm: string; recoveryInput: string }) => Promise<void>;
  confirmRecoveryStep: () => Promise<void>;
  db: ERPDatabase;
  auditLog: AuditLogEntry[];
  page: PageId;
  navigate: (page: PageId, opts?: { searchQuery?: string; highlightId?: string; quoteId?: string | null; quotePrefill?: { supplierId?: string; rfq?: string } | null; compareRfq?: string }) => void;
  navFilterOverride: { page: PageId; query: string; highlightId?: string } | null;
  clearNavFilterOverride: () => void;
  editingQuoteId: string | null;
  setEditingQuoteId: (id: string | null) => void;
  quotePrefill: { supplierId?: string; rfq?: string } | null;
  setQuotePrefill: (prefill: { supplierId?: string; rfq?: string } | null) => void;
  compareRfqTarget: string;
  setCompareRfqTarget: (rfq: string) => void;
  mutateDb: (
    actionName: string,
    mutator: (draft: ERPDatabase) => void | Promise<void>,
    auditEntry?: { action: string; entity: string; ref: string; detail: string }
  ) => Promise<boolean>;
  storeImage: (dataUrl: string) => Promise<string>;
  getImage: (imageId?: string, inlineFallback?: string) => Promise<string>;
  imageCache: Record<string, string>;
  lockApp: () => Promise<void>;
  changePassword: (currentPw: string, newPw: string) => Promise<boolean>;
  regenerateRecoveryKey: (currentPw: string) => Promise<string | null>;
  exportEncryptedBackup: () => Promise<void>;
  importEncryptedBackup: (file: File) => Promise<void>;
  wipeOperationalData: () => Promise<void>;
  toastMsg: string;
  toast: (msg: string) => void;
  askConfirm: (message: string, opts?: Partial<DialogOptions>) => Promise<boolean>;
  askText: (message: string, opts?: Partial<DialogOptions>) => Promise<string | null>;
  showCodeDialog: (title: string, message: string, code: string) => Promise<void>;
  dialog: DialogInternal | null;
  closeDialog: (ok: boolean, value?: string | null) => void;
  darkMode: boolean;
  toggleDarkMode: () => void;
  compactSidebar: boolean;
  toggleCompactSidebar: () => void;
  globalSearchOpen: boolean;
  setGlobalSearchOpen: (open: boolean) => void;
  requestModalOpen: boolean;
  openRequestModal: (requestId?: string | null) => void;
  editingRequestId: string | null;
  closeRequestModal: () => void;
  cachedBrand: string;
  staleDatabase: boolean;
  busy: boolean;
}

const ERPContext = createContext<ERPContextValue | null>(null);
const LOCK_FREE_ATTEMPTS = 3;

export function useERP(): ERPContextValue {
  const ctx = useContext(ERPContext);
  if (!ctx) throw new Error('useERP must be used within ERPProvider');
  return ctx;
}

function getInitialHashPage(): PageId {
  const hash = window.location.hash.replace(/^#/, '');
  const valid: PageId[] = [
    'dashboard',
    'suppliers',
    'requests',
    'quote',
    'compare',
    'orders',
    'invoices',
    'inventory',
    'catalog',
    'archive',
    'evaluation',
    'reports',
    'settings'
  ];
  return valid.includes(hash as PageId) ? (hash as PageId) : 'dashboard';
}

export const ERPProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authRecord, setAuthRecord] = useState<AuthRecord | null>(null);
  const [authMode, setAuthMode] = useState<AuthMode>('setup');
  const [authInitError, setAuthInitError] = useState('');
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  const [pendingRecoveryKey, setPendingRecoveryKey] = useState('');
  const [pendingRecoveryAck, setPendingRecoveryAck] = useState(false);
  const pendingAuthRef = useRef<{ record: AuthRecord; key: CryptoKey; raw: Uint8Array } | null>(null);

  const dataKeyRef = useRef<CryptoKey | null>(null);
  const revisionRef = useRef<string | null>(null);
  const persistChainRef = useRef<Promise<void>>(Promise.resolve());
  const writeLockRef = useRef(false);
  const lockingRef = useRef(false);
  const channelRef = useRef<BroadcastChannel | null>(null);

  const [db, setDb] = useState<ERPDatabase>(getSeedData);
  const [auditLog, setAuditLog] = useState<AuditLogEntry[]>([]);
  const [staleDatabase, setStaleDatabase] = useState(false);
  const [busy, setBusy] = useState(false);

  const [page, setPage] = useState<PageId>(getInitialHashPage);
  const [navFilterOverride, setNavFilterOverride] = useState<{
    page: PageId;
    query: string;
    highlightId?: string;
  } | null>(null);
  const [editingQuoteId, setEditingQuoteId] = useState<string | null>(null);
  const [quotePrefill, setQuotePrefill] = useState<{ supplierId?: string; rfq?: string } | null>(null);
  const [compareRfqTarget, setCompareRfqTarget] = useState('');

  const [requestModalOpen, setRequestModalOpen] = useState(false);
  const [editingRequestId, setEditingRequestId] = useState<string | null>(null);

  const [imageCache, setImageCache] = useState<Record<string, string>>({});
  const imageCacheRef = useRef<Record<string, string>>({});

  const [toastMsg, setToastMsg] = useState('');
  const toastTimerRef = useRef<number | undefined>(undefined);

  const [dialog, setDialog] = useState<DialogInternal | null>(null);
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('labby_v6_theme') === 'dark';
    } catch {
      return false;
    }
  });

  const [compactSidebar, setCompactSidebar] = useState<boolean>(() => {
    try {
      return localStorage.getItem('labby_v6_compact') === '1';
    } catch {
      return false;
    }
  });

  const [cachedBrand, setCachedBrand] = useState<string>(() => {
    try {
      return localStorage.getItem(BRAND_CACHE_KEY) || '';
    } catch {
      return '';
    }
  });

  const toast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(''), 3400);
  }, []);

  // Sync dark mode class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem('labby_v6_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [darkMode]);

  const toggleDarkMode = useCallback(() => setDarkMode(d => !d), []);
  const toggleCompactSidebar = useCallback(() => {
    setCompactSidebar(c => {
      const next = !c;
      try {
        localStorage.setItem('labby_v6_compact', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  // Sync document title with company name
  useEffect(() => {
    const name = (db.settings?.companyName || '').trim() || (!isAuthenticated ? cachedBrand : '');
    document.title = name ? `${name} | LABBY ERP` : 'LABBY Procurement ERP';
  }, [db.settings?.companyName, isAuthenticated, cachedBrand]);

  // Dialog system
  const openDialog = useCallback((opts: DialogOptions): Promise<{ ok: boolean; value: string | null }> => {
    return new Promise(resolve => {
      setDialog({ ...opts, resolve });
    });
  }, []);

  const closeDialog = useCallback((ok: boolean, value: string | null = null) => {
    setDialog(prev => {
      if (prev) prev.resolve({ ok, value: ok ? value : null });
      return null;
    });
  }, []);

  const askConfirm = useCallback(
    async (message: string, opts: Partial<DialogOptions> = {}) => {
      const res = await openDialog({ title: 'تأكيد', ...opts, message });
      return res.ok;
    },
    [openDialog]
  );

  const askText = useCallback(
    async (message: string, opts: Partial<DialogOptions> = {}) => {
      const res = await openDialog({
        title: 'إدخال',
        ...opts,
        message,
        input: opts.input || { type: 'text', placeholder: '' }
      });
      return res.ok ? res.value : null;
    },
    [openDialog]
  );

  const showCodeDialog = useCallback(
    async (title: string, message: string, code: string) => {
      await openDialog({ title, message, code, okText: 'حفظته', hideCancel: true });
    },
    [openDialog]
  );

  // Global keyboard shortcuts (Ctrl+K)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isAuthenticated) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setGlobalSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isAuthenticated]);

  // Hash routing sync
  useEffect(() => {
    const onHash = () => {
      if (isAuthenticated) setPage(getInitialHashPage());
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [isAuthenticated]);

  const navigate = useCallback(
    (
      targetPage: PageId,
      opts?: {
        searchQuery?: string;
        highlightId?: string;
        quoteId?: string | null;
        quotePrefill?: { supplierId?: string; rfq?: string } | null;
        compareRfq?: string;
      }
    ) => {
      if (opts?.searchQuery !== undefined) {
        setNavFilterOverride({ page: targetPage, query: opts.searchQuery, highlightId: opts.highlightId });
      }
      if (opts?.quoteId !== undefined) {
        setEditingQuoteId(opts.quoteId);
      }
      if (opts?.quotePrefill !== undefined) {
        setQuotePrefill(opts.quotePrefill);
      }
      if (opts?.compareRfq !== undefined) {
        setCompareRfqTarget(opts.compareRfq);
      }
      setPage(targetPage);
      window.location.hash = targetPage;
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    []
  );

  const clearNavFilterOverride = useCallback(() => setNavFilterOverride(null), []);

  const openRequestModal = useCallback((requestId: string | null = null) => {
    setEditingRequestId(requestId);
    setRequestModalOpen(true);
  }, []);

  const closeRequestModal = useCallback(() => {
    setRequestModalOpen(false);
    setEditingRequestId(null);
  }, []);

  const lockApp = useCallback(async () => {
    if (lockingRef.current) return;
    lockingRef.current = true;
    try {
      await persistChainRef.current.catch(() => {});
      dataKeyRef.current = null;
      revisionRef.current = null;
      setIsAuthenticated(false);
      setDb(getSeedData());
      setAuditLog([]);
      setImageCache({});
      imageCacheRef.current = {};
      setEditingQuoteId(null);
      setGlobalSearchOpen(false);
      setRequestModalOpen(false);
      setStaleDatabase(false);
      setAuthMode('login');
      try {
        channelRef.current?.postMessage({ type: 'LOCK' });
      } catch {
        // ignore
      }
    } finally {
      lockingRef.current = false;
    }
  }, []);

  // BroadcastChannel multi-tab awareness
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel('labby_erp_sync');
    channelRef.current = ch;
    ch.onmessage = ev => {
      if (!isAuthenticated) return;
      if (ev.data?.type === 'DB_UPDATED') {
        setStaleDatabase(true);
        toast('تم تحديث قاعدة البيانات من نافذة أخرى؛ يرجى إعادة تسجيل الدخول لمزامنة أحدث نسخة.');
      } else if (ev.data?.type === 'LOCK') {
        toast('تم تسجيل الخروج من نافذة أخرى.');
        void lockApp();
      }
    };
    return () => {
      ch.close();
      channelRef.current = null;
    };
  }, [isAuthenticated, lockApp, toast]);

  // Idle auto-lock timer
  useEffect(() => {
    if (!isAuthenticated) return;
    const mins = db.settings?.idleLockMinutes ?? 20;
    if (mins <= 0) return;
    let timer: number;
    const resetTimer = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        toast('تم قفل التطبيق تلقائياً بسبب عدم النشاط لحماية بياناتك.');
        void lockApp();
      }, mins * 60 * 1000);
    };
    const events = ['mousedown', 'keydown', 'touchstart', 'scroll'];
    events.forEach(ev => window.addEventListener(ev, resetTimer, { passive: true }));
    resetTimer();
    return () => {
      window.clearTimeout(timer);
      events.forEach(ev => window.removeEventListener(ev, resetTimer));
    };
  }, [isAuthenticated, db.settings?.idleLockMinutes, lockApp, toast]);

  // Initialize auth state on mount
  useEffect(() => {
    (async () => {
      if (!window.crypto || !crypto.subtle) {
        setAuthInitError('هذه البيئة لا تدعم Web Crypto API المطلوب للتشفير. يرجى استخدام متصفح حديث.');
        return;
      }
      try {
        const rec = await idb.get<AuthRecord>(AUTH_KEY);
        if (!rec && (await idb.get(ENC_KEY))) {
          setAuthInitError(
            'توجد بيانات مشفّرة ولكن سجل المصادقة مفقود. لحماية بياناتك لن يتم إنشاء حساب جديد فوقها؛ استعد من نسخة احتياطية.'
          );
          return;
        }
        setAuthRecord(rec || null);
        setAuthMode(rec ? 'login' : 'setup');
      } catch (err: any) {
        setAuthInitError(
          err?.message === 'INDEXEDDB_BLOCKED'
            ? 'قاعدة البيانات مستخدمة في نافذة أخرى. أغلق النوافذ الأخرى ثم أعد المحاولة.'
            : 'تعذر الوصول إلى IndexedDB في هذا المتصفح.'
        );
      }
    })();
  }, []);

  // Internal persist helper
  const persistState = useCallback(
    async (nextDb: ERPDatabase, nextAudit?: AuditLogEntry[]): Promise<boolean> => {
      const key = dataKeyRef.current;
      if (!key) return false;
      nextDb.schemaVersion = SCHEMA_VERSION;
      rememberDocumentSequences(nextDb);

      const snapshotJson = JSON.stringify(nextDb);
      const job = persistChainRef.current.then(async () => {
        const enc = await encryptString(snapshotJson, key);
        await idb.setIfRevision(ENC_KEY, enc, revisionRef.current);
        revisionRef.current = b64.enc(enc.iv);
        if (nextAudit) {
          await saveAuditLogStore(nextAudit, key);
        }
        try {
          channelRef.current?.postMessage({ type: 'DB_UPDATED' });
        } catch {
          // ignore
        }
      });
      persistChainRef.current = job.catch(() => {});

      try {
        await job;
        return true;
      } catch (err: any) {
        if (err?.message === 'STALE_DATABASE') {
          setStaleDatabase(true);
          toast('تغيرت البيانات في نافذة أخرى. أعد تسجيل الدخول لتحميل أحدث نسخة.');
        } else {
          toast('تعذر حفظ التغييرات في قاعدة البيانات المحلية.');
        }
        return false;
      }
    },
    [toast]
  );

  // Load encrypted database after auth
  const loadEncryptedWorkspace = useCallback(
    async (key: CryptoKey) => {
      const enc = await idb.get<EncryptedBlob>(ENC_KEY);
      revisionRef.current = enc ? b64.enc(enc.iv) : null;
      setStaleDatabase(false);

      let loaded: ERPDatabase | null = null;
      let source: 'idb' | 'legacy' | 'new' = 'new';

      if (enc) {
        const plain = await decryptString(enc, key);
        loaded = JSON.parse(plain);
        source = 'idb';
      } else {
        let legacy = await idb.get<any>(LEGACY_IDB_KEY);
        if (!legacy) {
          try {
            const raw = localStorage.getItem(LEGACY_LS_KEY);
            if (raw) legacy = JSON.parse(raw);
          } catch {
            // ignore
          }
        }
        if (legacy) {
          loaded = legacy;
          source = 'legacy';
        }
      }

      let normalized = loaded ? normalizeBackupData(loaded) : getSeedData();
      rememberDocumentSequences(normalized);

      // Load split audit store or migrate inline audit entries
      let storedAudit = await loadAuditLogStore(key);
      if (normalized.auditLog?.length) {
        const existingIds = new Set(storedAudit.map(a => a.id));
        const merged = [...storedAudit, ...normalized.auditLog.filter(a => !existingIds.has(a.id))];
        storedAudit = merged.slice(-5000);
        normalized.auditLog = [];
        await saveAuditLogStore(storedAudit, key);
      }

      // Offload inline base64 images to dedicated attachment store
      const offloaded = await offloadAttachments(normalized, key);
      if (JSON.stringify(offloaded) !== JSON.stringify(normalized) || source !== 'idb' || Number(loaded?.schemaVersion) !== SCHEMA_VERSION) {
        normalized = offloaded;
        const encNew = await encryptString(JSON.stringify(normalized), key);
        await idb.setIfRevision(ENC_KEY, encNew, revisionRef.current);
        revisionRef.current = b64.enc(encNew.iv);
      }

      if (source === 'legacy') {
        await idb.delete(LEGACY_IDB_KEY).catch(() => {});
        try {
          localStorage.removeItem(LEGACY_LS_KEY);
        } catch {
          // ignore
        }
      }

      if (normalized.settings?.companyName) {
        setCachedBrand(normalized.settings.companyName.trim());
        try {
          localStorage.setItem(BRAND_CACHE_KEY, normalized.settings.companyName.trim());
        } catch {
          // ignore
        }
      }

      setDb(normalized);
      setAuditLog(storedAudit);
      setIsAuthenticated(true);
      if (!(normalized.settings?.companyName || '').trim()) {
        setPage('settings');
        window.location.hash = 'settings';
        toast('أدخل اسم شركتك وبياناتها في «إعدادات الشركة» لتظهر في المستندات المطبوعة.');
      }
    },
    [toast]
  );

  // Auth rate limiting
  const registerFailedAttempt = useCallback(async (rec: AuthRecord): Promise<number> => {
    const nextFailed = (rec.failed || 0) + 1;
    const delay =
      nextFailed < LOCK_FREE_ATTEMPTS
        ? 0
        : Math.min(300000, 1000 * 2 ** (nextFailed - LOCK_FREE_ATTEMPTS + 1));
    const updated: AuthRecord = {
      ...rec,
      failed: nextFailed,
      lockUntil: delay ? Date.now() + delay : 0
    };
    await idb.set(AUTH_KEY, updated).catch(() => {});
    setAuthRecord(updated);
    return delay;
  }, []);

  const submitAuthForm = useCallback(
    async ({ password, confirm, recoveryInput }: { password: string; confirm: string; recoveryInput: string }) => {
      if (authMode !== 'setup' && authRecord) {
        const wait = Math.max(0, (authRecord.lockUntil || 0) - Date.now());
        if (wait > 0) {
          throw new Error(`محاولات خاطئة كثيرة. انتظر ${Math.ceil(wait / 1000)} ثانية قبل المحاولة التالية.`);
        }
      }

      if (authMode === 'setup') {
        if (password.length < 8) throw new Error('يجب أن تتكون كلمة المرور من 8 أحرف على الأقل.');
        if (password !== confirm) throw new Error('كلمتا المرور غير متطابقتين.');
        const raw = crypto.getRandomValues(new Uint8Array(32));
        const { record, recoveryKey } = await buildAuthRecord(password, raw);
        pendingAuthRef.current = { record, key: await importDek(raw), raw };
        setPendingRecoveryKey(recoveryKey);
        setPendingRecoveryAck(false);
        return;
      }

      if (authMode === 'recover') {
        if (!authRecord) throw new Error('لا يوجد حساب مسجل.');
        const typedKey = normalizeRecoveryKey(recoveryInput);
        if (typedKey.length !== 20) throw new Error('مفتاح الاسترداد غير مكتمل.');
        if (password.length < 8) throw new Error('يجب أن تتكون كلمة المرور الجديدة من 8 أحرف على الأقل.');
        if (password !== confirm) throw new Error('كلمتا المرور غير متطابقتين.');
        let raw: Uint8Array;
        try {
          raw = await unwrapDek(authRecord.recovery, typedKey);
        } catch {
          const delay = await registerFailedAttempt(authRecord);
          throw new Error(
            delay ? `مفتاح الاسترداد غير صحيح. انتظر ${Math.ceil(delay / 1000)} ثانية.` : 'مفتاح الاسترداد غير صحيح.'
          );
        }
        const { record, recoveryKey } = await buildAuthRecord(password, raw);
        pendingAuthRef.current = { record, key: await importDek(raw), raw };
        setPendingRecoveryKey(recoveryKey);
        setPendingRecoveryAck(false);
        return;
      }

      // Login
      if (!authRecord) throw new Error('لا يوجد حساب مسجل.');
      if (authRecord.version === 1 && authRecord.salt && authRecord.hash) {
        const salt = Uint8Array.from(atob(authRecord.salt), c => c.charCodeAt(0));
        const candidate = await hashPassword(password, salt);
        if (!hashesMatch(candidate, authRecord.hash)) {
          const delay = await registerFailedAttempt(authRecord);
          throw new Error(
            delay ? `كلمة المرور غير صحيحة. انتظر ${Math.ceil(delay / 1000)} ثانية.` : 'كلمة المرور غير صحيحة.'
          );
        }
        const raw = crypto.getRandomValues(new Uint8Array(32));
        const { record, recoveryKey } = await buildAuthRecord(password, raw);
        pendingAuthRef.current = { record, key: await importDek(raw), raw };
        setPendingRecoveryKey(recoveryKey);
        setPendingRecoveryAck(false);
        return;
      }

      let raw: Uint8Array;
      try {
        raw = await unwrapDek(authRecord.pw, password);
      } catch {
        const delay = await registerFailedAttempt(authRecord);
        throw new Error(
          delay ? `كلمة المرور غير صحيحة. انتظر ${Math.ceil(delay / 1000)} ثانية.` : 'كلمة المرور غير صحيحة.'
        );
      }
      const key = await importDek(raw);
      raw.fill(0);
      if (authRecord.failed || authRecord.lockUntil) {
        const cleared = { ...authRecord, failed: 0, lockUntil: 0 };
        await idb.set(AUTH_KEY, cleared).catch(() => {});
        setAuthRecord(cleared);
      }
      dataKeyRef.current = key;
      try {
        await loadEncryptedWorkspace(key);
      } catch (err) {
        dataKeyRef.current = null;
        throw err;
      }
    },
    [authMode, authRecord, loadEncryptedWorkspace, registerFailedAttempt]
  );

  const confirmRecoveryStep = useCallback(async () => {
    const pa = pendingAuthRef.current;
    if (!pa || !pendingRecoveryAck) return;
    try {
      if (authMode === 'setup') await idb.initializeAuth(pa.record);
      else await idb.set(AUTH_KEY, pa.record);
      setAuthRecord(pa.record);
      dataKeyRef.current = pa.key;
      pa.raw.fill(0);
      pendingAuthRef.current = null;
      setPendingRecoveryKey('');
      await loadEncryptedWorkspace(pa.key);
    } catch (err) {
      dataKeyRef.current = null;
      pa.raw.fill(0);
      pendingAuthRef.current = null;
      setPendingRecoveryKey('');
      throw err;
    }
  }, [authMode, loadEncryptedWorkspace, pendingRecoveryAck]);

  const mutateDb = useCallback(
    async (
      _actionName: string,
      mutator: (draft: ERPDatabase) => void | Promise<void>,
      auditEntry?: { action: string; entity: string; ref: string; detail: string }
    ): Promise<boolean> => {
      if (!dataKeyRef.current || lockingRef.current) {
        toast('سجّل الدخول أولاً.');
        return false;
      }
      if (staleDatabase) {
        toast('تغيرت قاعدة البيانات في نافذة أخرى. أعد تسجيل الدخول قبل التعديل.');
        return false;
      }
      if (writeLockRef.current) {
        toast('توجد عملية جارية؛ انتظر اكتمالها.');
        return false;
      }
      writeLockRef.current = true;
      setBusy(true);
      try {
        const snapshot = structuredClone(db);
        const draft = structuredClone(db);
        await mutator(draft);

        let nextAudit: AuditLogEntry[] | undefined;
        if (auditEntry) {
          const entry: AuditLogEntry = {
            id: uid('AUD'),
            at: new Date().toISOString(),
            user: draft.settings?.operatorName || 'المستخدم',
            ...auditEntry
          };
          nextAudit = [...auditLog, entry].slice(-5000);
        }

        const ok = await persistState(draft, nextAudit);
        if (!ok) {
          setDb(snapshot);
          return false;
        }
        setDb(draft);
        if (nextAudit) setAuditLog(nextAudit);
        if (draft.settings?.companyName !== undefined) {
          const name = draft.settings.companyName.trim();
          setCachedBrand(name);
          try {
            localStorage.setItem(BRAND_CACHE_KEY, name);
          } catch {
            // ignore
          }
        }
        return true;
      } catch (err) {
        console.error('Mutation failed:', err);
        toast('تعذر تنفيذ العملية.');
        return false;
      } finally {
        writeLockRef.current = false;
        setBusy(false);
      }
    },
    [auditLog, db, persistState, staleDatabase, toast]
  );

  const storeImage = useCallback(async (dataUrl: string): Promise<string> => {
    const key = dataKeyRef.current;
    if (!key) throw new Error('Database locked');
    const id = await saveAttachment(dataUrl, key);
    imageCacheRef.current = { ...imageCacheRef.current, [id]: dataUrl };
    setImageCache(imageCacheRef.current);
    return id;
  }, []);

  const getImage = useCallback(async (imageId?: string, inlineFallback?: string): Promise<string> => {
    const direct = safeImg(inlineFallback);
    if (direct) return direct;
    if (!imageId) return '';
    if (imageCacheRef.current[imageId]) return imageCacheRef.current[imageId];
    const key = dataKeyRef.current;
    if (!key) return '';
    const loaded = await loadAttachment(imageId, key);
    if (loaded) {
      imageCacheRef.current = { ...imageCacheRef.current, [imageId]: loaded };
      setImageCache(imageCacheRef.current);
    }
    return loaded;
  }, []);

  const changePassword = useCallback(
    async (currentPw: string, newPw: string): Promise<boolean> => {
      if (!authRecord || !dataKeyRef.current) return false;
      let raw: Uint8Array;
      try {
        raw = await unwrapDek(authRecord.pw, currentPw);
      } catch {
        toast('كلمة المرور الحالية غير صحيحة.');
        return false;
      }
      try {
        const next: AuthRecord = { ...authRecord, pw: await wrapDek(raw, newPw) };
        await idb.set(AUTH_KEY, next);
        setAuthRecord(next);
      } finally {
        raw.fill(0);
      }
      const nextAudit: AuditLogEntry[] = [
        ...auditLog,
        {
          id: uid('AUD'),
          at: new Date().toISOString(),
          user: db.settings?.operatorName || 'المستخدم',
          action: 'تغيير',
          entity: 'كلمة المرور',
          ref: '',
          detail: ''
        }
      ].slice(-5000);
      await saveAuditLogStore(nextAudit, dataKeyRef.current);
      setAuditLog(nextAudit);
      toast('تم تغيير كلمة المرور بنجاح.');
      return true;
    },
    [auditLog, authRecord, db.settings?.operatorName, toast]
  );

  const regenerateRecoveryKey = useCallback(
    async (currentPw: string): Promise<string | null> => {
      if (!authRecord || !dataKeyRef.current) return null;
      let raw: Uint8Array;
      try {
        raw = await unwrapDek(authRecord.pw, currentPw);
      } catch {
        toast('كلمة المرور غير صحيحة.');
        return null;
      }
      let newKey: string;
      try {
        const temp = await buildAuthRecord(currentPw, raw);
        // keep current password wrap, update recovery wrap
        const next: AuthRecord = { ...authRecord, recovery: temp.record.recovery };
        await idb.set(AUTH_KEY, next);
        setAuthRecord(next);
        newKey = temp.recoveryKey;
      } finally {
        raw.fill(0);
      }
      const nextAudit: AuditLogEntry[] = [
        ...auditLog,
        {
          id: uid('AUD'),
          at: new Date().toISOString(),
          user: db.settings?.operatorName || 'المستخدم',
          action: 'إنشاء',
          entity: 'مفتاح استرداد جديد',
          ref: '',
          detail: ''
        }
      ].slice(-5000);
      await saveAuditLogStore(nextAudit, dataKeyRef.current);
      setAuditLog(nextAudit);
      return newKey;
    },
    [auditLog, authRecord, db.settings?.operatorName, toast]
  );

  const exportEncryptedBackup = useCallback(async () => {
    const key = dataKeyRef.current;
    if (!key || !authRecord) return;
    setBusy(true);
    try {
      const hydrated = await hydrateAttachmentsForBackup({ ...db, auditLog }, key);
      const enc = await encryptString(JSON.stringify(hydrated), key);
      const pkg = JSON.stringify({
        format: 'procurement-backup',
        version: 2,
        encrypted: true,
        schemaVersion: SCHEMA_VERSION,
        createdAt: new Date().toISOString(),
        keys: { pw: authRecord.pw, recovery: authRecord.recovery },
        iv: b64.enc(enc.iv),
        data: b64.enc(enc.ct)
      });
      const blob = new Blob([pkg], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `procurement-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast('تم تنزيل نسخة احتياطية مشفّرة.');
    } catch {
      toast('تعذر إنشاء النسخة الاحتياطية.');
    } finally {
      setBusy(false);
    }
  }, [auditLog, db, toast]);

  const importEncryptedBackup = useCallback(
    async (file: File) => {
      const key = dataKeyRef.current;
      if (!key) return;
      try {
        const text = await file.text();
        const obj = JSON.parse(text);
        let rawData: any;
        if (obj && obj.encrypted === true) {
          const blob: EncryptedBlob = { v: Number(obj.version) || 1, iv: b64.dec(obj.iv), ct: new Uint8Array(b64.dec(obj.data)).buffer };
          try {
            rawData = JSON.parse(await decryptString(blob, key));
          } catch {
            const secret = await askText(
              'هذه النسخة مشفّرة بمفتاح مختلف. أدخل كلمة المرور أو مفتاح الاسترداد الخاص بها:',
              { title: 'استيراد نسخة مشفّرة', input: { type: 'password', placeholder: 'كلمة المرور أو مفتاح الاسترداد' } }
            );
            if (secret === null) return;
            let rawDek: Uint8Array | null = null;
            for (const [block, s] of [
              [obj.keys?.pw, secret],
              [obj.keys?.recovery, normalizeRecoveryKey(secret)]
            ] as const) {
              if (!block) continue;
              try {
                rawDek = await unwrapDek(block, s);
                break;
              } catch {
                // try next
              }
            }
            if (!rawDek) {
              toast('كلمة المرور أو مفتاح الاسترداد غير صحيح.');
              return;
            }
            const foreignKey = await importDek(rawDek);
            rawDek.fill(0);
            rawData = JSON.parse(await decryptString(blob, foreignKey));
          }
        } else {
          rawData = obj;
        }

        const normalized = normalizeBackupData(rawData);
        const okConfirm = await askConfirm(
          'سيتم استبدال البيانات الحالية بمحتوى النسخة الاحتياطية المستوردة. هل تريد المتابعة؟',
          { title: 'تأكيد استيراد النسخة', okText: 'استيراد' }
        );
        if (!okConfirm) return;

        const importedAudit: AuditLogEntry[] = Array.isArray(normalized.auditLog) ? normalized.auditLog : [];
        normalized.auditLog = [];
        const offloaded = await offloadAttachments(normalized, key);

        const nextAudit: AuditLogEntry[] = [
          ...importedAudit,
          {
            id: uid('AUD'),
            at: new Date().toISOString(),
            user: offloaded.settings?.operatorName || 'المستخدم',
            action: 'استيراد',
            entity: 'نسخة احتياطية',
            ref: '',
            detail: file.name
          }
        ].slice(-5000);

        const saved = await persistState(offloaded, nextAudit);
        if (saved) {
          setDb(offloaded);
          setAuditLog(nextAudit);
          setImageCache({});
          imageCacheRef.current = {};
          toast('تم استيراد النسخة الاحتياطية بنجاح.');
        }
      } catch (err: any) {
        toast(err?.message || 'تعذر قراءة أو فك تشفير ملف النسخة الاحتياطية.');
      }
    },
    [askConfirm, askText, persistState, toast]
  );

  const wipeOperationalData = useCallback(async () => {
    const ok = await askConfirm(
      'سيتم حذف جميع الموردين والطلبات والعروض وأوامر الشراء والفواتير وحركات المخزون نهائياً. يبقى دليل الأصناف وإعدادات الشركة وسجل التدقيق.',
      { title: 'مسح البيانات التشغيلية', okText: 'متابعة', danger: true }
    );
    if (!ok) return;
    const typed = await askText('للتأكيد النهائي اكتب كلمة «مسح» ثم اضغط موافق.', {
      title: 'تأكيد نهائي',
      okText: 'مسح نهائي',
      danger: true,
      input: { type: 'text', placeholder: 'مسح' }
    });
    if (typed?.trim() !== 'مسح') {
      toast('لم يتم المسح.');
      return;
    }
    await mutateDb(
      'wipeOperationalData',
      draft => {
        const seed = getSeedData();
        const keep = {
          settings: draft.settings,
          fx: draft.fx,
          catalog: draft.catalog,
          documentSequences: draft.documentSequences
        };
        Object.assign(draft, seed, keep);
      },
      { action: 'مسح', entity: 'جميع البيانات التشغيلية', ref: '', detail: '' }
    );
    setEditingQuoteId(null);
    toast('تم مسح البيانات التشغيلية بنجاح.');
  }, [askConfirm, askText, mutateDb, toast]);

  return (
    <ERPContext.Provider
      value={{
        isAuthenticated,
        authMode,
        setAuthMode,
        authRecord,
        authInitError,
        pendingRecoveryKey,
        pendingRecoveryAck,
        setPendingRecoveryAck,
        submitAuthForm,
        confirmRecoveryStep,
        db,
        auditLog,
        page,
        navigate,
        navFilterOverride,
        clearNavFilterOverride,
        editingQuoteId,
        setEditingQuoteId,
        quotePrefill,
        setQuotePrefill,
        compareRfqTarget,
        setCompareRfqTarget,
        mutateDb,
        storeImage,
        getImage,
        imageCache,
        lockApp,
        changePassword,
        regenerateRecoveryKey,
        exportEncryptedBackup,
        importEncryptedBackup,
        wipeOperationalData,
        toastMsg,
        toast,
        askConfirm,
        askText,
        showCodeDialog,
        dialog,
        closeDialog,
        darkMode,
        toggleDarkMode,
        compactSidebar,
        toggleCompactSidebar,
        globalSearchOpen,
        setGlobalSearchOpen,
        requestModalOpen,
        openRequestModal,
        editingRequestId,
        closeRequestModal,
        cachedBrand,
        staleDatabase,
        busy
      }}
    >
      {children}
    </ERPContext.Provider>
  );
};
