import type {
  CatalogItem,
  CurrencyCode,
  ERPDatabase,
  FxConfig,
  InventoryItem,
  PurchaseOrder,
  Quote,
  QuoteLineItem,
  QuoteTotals,
  Supplier,
  SupplierInvoice
} from '../types/erp';

export const ALL_CURRENCIES: CurrencyCode[] = [
  'USD',
  'SYP',
  'EUR',
  'TRY',
  'SAR',
  'AED',
  'GBP',
  'CHF',
  'JOD'
];

export const CURRENCY_NAMES: Record<string, string> = {
  USD: 'الدولار الأمريكي (USD)',
  SYP: 'الليرة السورية (SYP)',
  EUR: 'اليورو (EUR)',
  TRY: 'الليرة التركية (TRY)',
  SAR: 'الريال السعودي (SAR)',
  AED: 'الدرهم الإماراتي (AED)',
  GBP: 'الجنيه الإسترليني (GBP)',
  CHF: 'الفرنك السويسري (CHF)',
  JOD: 'الدينار الأردني (JOD)'
};

export const CURRENCY_SHORT: Record<string, string> = {
  SYP: 'ل.س',
  USD: 'USD',
  EUR: 'EUR',
  TRY: 'TRY',
  SAR: 'SAR',
  AED: 'AED',
  GBP: 'GBP',
  CHF: 'CHF',
  JOD: 'JOD'
};

export const SCHEMA_VERSION = 9;
export const DEFAULT_INVOICE_PRICE_TOLERANCE = 0.01;

export const DEFAULT_FX: FxConfig = {
  base: 'USD',
  ratesToUSD: {
    USD: 1,
    SYP: 0.00007,
    EUR: 1.08,
    TRY: 0.029,
    SAR: 0.2666,
    AED: 0.2722,
    GBP: 1.27,
    CHF: 1.13,
    JOD: 1.41
  },
  updatedAt: ''
};

export function getSeedData(): ERPDatabase {
  return {
    schemaVersion: SCHEMA_VERSION,
    settings: {
      companyName: '',
      companyWeb: '',
      companyContact: '',
      operatorName: '',
      logo: '',
      invoicePriceTolerance: DEFAULT_INVOICE_PRICE_TOLERANCE,
      idleLockMinutes: 20
    },
    suppliers: [],
    catalog: [],
    requests: [],
    quotes: [],
    purchaseOrders: [],
    purchaseInvoices: [],
    inventoryItems: [],
    inventoryMovements: [],
    inventoryReceipts: [],
    inventoryIssues: [],
    inventoryStocktakes: [],
    auditLog: [],
    documentSequences: {},
    fx: {
      base: DEFAULT_FX.base,
      ratesToUSD: { ...DEFAULT_FX.ratesToUSD },
      updatedAt: ''
    }
  };
}

export function currencyLabel(v?: string): string {
  return CURRENCY_SHORT[v || 'USD'] || v || 'USD';
}

export function fmt(n: number | string | undefined | null): string {
  return (Number(n) || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

export function r2(n: number | string): number {
  const x = Number(n);
  return Number.isFinite(x) ? Math.round((x + Number.EPSILON) * 100) / 100 : 0;
}

export function safeImg(v: string | undefined | null): string {
  const s = String(v || '');
  return /^data:image\/(?:png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(s) ? s : '';
}

export function uid(prefix: string): string {
  const raw =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '')
      : Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
  return prefix + raw.slice(0, 16);
}

export function getLocalDateStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** DST-safe pure UTC calendar date addition */
export function addDays(dateStr: string, days: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || '').trim());
  if (!m) return '';
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + Math.round(Number(days) || 0)));
  return dt.toISOString().slice(0, 10);
}

export function toLatinDigits(s: string): string {
  return String(s || '')
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
}

export function parseDurationDays(text?: string): number | null {
  const s = toLatinDigits(text || '').trim();
  if (!s) return null;
  if (/فوري|فورا|فوراً|جاهز|من المستودع/.test(s)) return 0;
  if (/أسبوعين|اسبوعين/.test(s)) return 14;
  const m = s.match(/(\d+(?:\.\d+)?)/);
  if (!m) return null;
  const n = Number(m[1]);
  let mult = 1;
  if (/أسبوع|اسبوع|أسابيع|اسابيع/.test(s)) mult = 7;
  else if (/شهر|شهور|أشهر|اشهر/.test(s)) mult = 30;
  return Math.round(n * mult);
}

export function isQuoteExpired(q?: Quote | null): boolean {
  return !!(q && q.validUntil && q.validUntil < getLocalDateStr());
}

export function brandInitials(name?: string): string {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return 'L';
  const first = Array.from(words[0])[0] || '';
  const second = words[1] ? Array.from(words[1])[0] || '' : '';
  return (first + second).toUpperCase();
}

export function csvCell(value: unknown): string {
  let s = String(value ?? '').replace(/"/g, '""');
  if (/^[\s\u0000-\u001f]*[=+\-@]/.test(s)) {
    s = "'" + s;
  }
  return `"${s}"`;
}

export function downloadCSV(headers: string[], rows: unknown[][], filename: string): void {
  const lines = [headers.map(csvCell).join(',')].concat(
    rows.map(row => row.map(csvCell).join(','))
  );
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;'
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function totals(items: Pick<QuoteLineItem, 'qty' | 'price'>[], discount: number, tax: number): QuoteTotals {
  const sub = r2((items || []).reduce((a, x) => a + r2((+x.qty || 0) * (+x.price || 0)), 0));
  const disc = Math.min(r2(Math.max(0, +discount || 0)), sub);
  const taxv = r2(((sub - disc) * Math.max(0, +tax || 0)) / 100);
  return { sub, disc, taxv, total: r2(sub - disc + taxv) };
}

export function getNormalizedFx(fx?: FxConfig): FxConfig {
  const base = ALL_CURRENCIES.includes((fx?.base || '') as CurrencyCode) ? (fx!.base as CurrencyCode) : 'USD';
  const ratesToUSD: Record<string, number> = { ...DEFAULT_FX.ratesToUSD };
  for (const code of ALL_CURRENCIES) {
    const r = Number(fx?.ratesToUSD?.[code]);
    if (Number.isFinite(r) && r > 0) ratesToUSD[code] = r;
  }
  return { base, ratesToUSD, updatedAt: fx?.updatedAt || '' };
}

export function convertCurrency(
  amount: number,
  fromCur: string | undefined,
  toCur: string | undefined,
  fx?: FxConfig,
  ratesOverride?: Record<string, number>
): number {
  const val = Number(amount);
  if (!Number.isFinite(val)) return 0;
  const src = fromCur || 'USD';
  const dst = toCur || 'USD';
  if (src === dst) return val;
  const rates = { ...getNormalizedFx(fx).ratesToUSD, ...(ratesOverride || {}) };
  const srcInUsd = Number(rates[src]);
  const dstInUsd = Number(rates[dst]);
  if (!(srcInUsd > 0) || !(dstInUsd > 0)) return Number.NaN;
  return (val * srcInUsd) / dstInUsd;
}

export function calcSupplierScore(s: Supplier): number | null {
  const ev = s.eval;
  if (!ev) return null;
  return Math.round((ev.quality / 5) * 40 + (ev.price / 5) * 35 + (ev.delivery / 5) * 25);
}

export function normalizedText(value?: string | null): string {
  return String(value || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

export function inventoryItemMatchesNameUnit(item: InventoryItem, name?: string, unit?: string): boolean {
  const nKey = normalizedText(name);
  const uKey = normalizedText(unit);
  if (normalizedText(item.name) === nKey && normalizedText(item.unit) === uKey) return true;
  return (item.aliases || []).some(
    a => normalizedText(a.name) === nKey && normalizedText(a.unit) === uKey
  );
}

export function isInventoryLowStock(item: InventoryItem): boolean {
  const stock = Number(item.stock) || 0;
  const minStock = Number(item.minStock) || 0;
  return stock <= 0 || (minStock > 0 && stock <= minStock);
}

export function getReceivedQuantity(db: ERPDatabase, po: PurchaseOrder, lineIndex: number): number {
  return (db.inventoryMovements || [])
    .filter(m => m.type === 'receipt' && m.poId === po.id && m.lineIndex === lineIndex)
    .reduce((sum, m) => sum + (Number(m.quantity) || 0), 0);
}

export function catalogMatchesNameUnit(c: CatalogItem, name?: string, unit?: string): boolean {
  const n = normalizedText(name);
  const u = normalizedText(unit);
  if (normalizedText(c.name) === n && normalizedText(c.unit) === u) return true;
  return (c.aliases || []).some(a => normalizedText(a.name) === n && normalizedText(a.unit) === u);
}

export function resolveCatalogForLine(db: ERPDatabase, line?: { catalogId?: string; desc?: string; unit?: string } | null): CatalogItem | null {
  if (!line) return null;
  if (line.catalogId) {
    const found = (db.catalog || []).find(c => c.id === line.catalogId);
    if (found) return found;
  }
  return (db.catalog || []).find(c => catalogMatchesNameUnit(c, line.desc, line.unit)) || null;
}

export function nextDocNumber(db: ERPDatabase, prefix: string, existing: (string | undefined)[], pad = 3): string {
  const used = new Set<string>();
  let max = Number(db.documentSequences?.[prefix]) || 0;
  for (const v of existing) {
    const s = String(v || '');
    used.add(s);
    if (s.startsWith(prefix) && /^\d+$/.test(s.slice(prefix.length))) {
      max = Math.max(max, Number(s.slice(prefix.length)));
    }
  }
  let n = max + 1;
  let candidate: string;
  do {
    candidate = prefix + String(n).padStart(pad, '0');
    n += 1;
  } while (used.has(candidate));
  return candidate;
}

export function getNextRequestRFQ(db: ERPDatabase): string {
  const year = new Date().getFullYear();
  const prefix = `RFQ-${year}-`;
  const existing = [
    ...(db.requests || []).map(r => r.rfq),
    ...(db.quotes || []).map(q => q.rfq),
    ...(db.purchaseOrders || []).map(p => p.rfq)
  ];
  return nextDocNumber(db, prefix, existing, 3);
}

export function nextQuoteNo(db: ERPDatabase): string {
  const year = new Date().getFullYear();
  return nextDocNumber(db, `QT-${year}-`, (db.quotes || []).map(q => q.no), 3);
}

export function nextPONumber(db: ERPDatabase): string {
  const year = new Date().getFullYear();
  return nextDocNumber(db, `PO-${year}-`, (db.purchaseOrders || []).map(p => p.poNumber), 3);
}

export function invoicePriceToleranceValue(value?: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : DEFAULT_INVOICE_PRICE_TOLERANCE;
}

export function invoiceMoneyDigits(currency: string): number {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

export function formatInvoiceMoney(value: number, currency: string): string {
  const digits = invoiceMoneyDigits(currency);
  return Number(value).toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  });
}

export function invoiceAmounts(invoice: SupplierInvoice) {
  const scale = 10 ** invoiceMoneyDigits(String(invoice.currency || 'USD'));
  const minor = (value: number) => {
    const scaled = Number(value) * scale;
    return Math.round(scaled + Number.EPSILON * Math.max(1, Math.abs(scaled)));
  };
  const subtotalMinor = (invoice.items || []).reduce((sum, row) => sum + minor(row.lineTotal), 0);
  const expectedMinor = subtotalMinor + minor(invoice.taxAmount ?? 0) - minor(invoice.discountAmount ?? 0);
  const declared = invoice.declaredTotal;
  const declaredMinor = typeof declared === 'number' && Number.isFinite(declared) ? minor(declared) : null;
  return {
    subtotal: subtotalMinor / scale,
    expected: expectedMinor / scale,
    declared,
    delta: declaredMinor === null ? null : (declaredMinor - expectedMinor) / scale,
    valid:
      Number.isSafeInteger(subtotalMinor) &&
      Number.isSafeInteger(expectedMinor) &&
      (declaredMinor === null || Number.isSafeInteger(declaredMinor))
  };
}

export function supplierInvoiceMatch(db: ERPDatabase, invoice: SupplierInvoice, po?: PurchaseOrder | null) {
  if (invoice.cancelledAt) return { flags: ['ملغاة'], rows: [] };
  const older = po ? (db.purchaseInvoices || []).filter(inv => inv.poId === po.id && !inv.cancelledAt) : [];
  const index = older.findIndex(entry => entry.id === invoice.id);
  const preceding = index < 0 ? older : older.slice(index + 1);
  const tol = invoicePriceToleranceValue(db.settings?.invoicePriceTolerance);

  const rows = (invoice.items || []).map(row => {
    const lineIndex = Number(row.lineIndex);
    const quantity = Number(row.quantity) || 0;
    const received = po ? getReceivedQuantity(db, po, lineIndex) : 0;
    const previous = preceding.reduce(
      (sum, entry) =>
        sum +
        (entry.items || []).reduce((s, r) => s + (Number(r.lineIndex) === lineIndex ? Number(r.quantity) || 0 : 0), 0),
      0
    );
    const waiting = po ? Math.max(0, quantity - Math.max(0, received - previous)) : 0;
    const poPrice = Number((po?.items || [])[lineIndex]?.price ?? row.poUnitPrice) || 0;
    const price = Number(row.unitPrice) || 0;
    const delta = price - poPrice;
    const rounding = Number.EPSILON * Math.max(1, Math.abs(price), Math.abs(poPrice)) * 4;
    const differs = Math.abs(delta) > tol + rounding;
    return { row, received, waiting, delta, differs };
  });

  const flags: string[] = [];
  if (!po) flags.push('أمر الشراء غير موجود');
  if (rows.some(r => r.waiting > 1e-9)) flags.push('بانتظار الاستلام');
  if (rows.some(r => r.differs)) flags.push('فرق سعر');
  const amounts = invoiceAmounts(invoice);
  if (amounts.delta !== null && amounts.delta !== 0) flags.push('فرق إجمالي');
  return { flags: flags.length ? flags : ['مطابق'], rows };
}

export function compressImage(file: File, maxDim = 360, quality = 0.75): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith('image/')) {
      reject(new Error('Invalid image'));
      return;
    }
    const reader = new FileReader();
    reader.onload = ev => {
      const img = new Image();
      img.onload = () => {
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          if (w > h) {
            h = Math.round((h * maxDim) / w);
            w = maxDim;
          } else {
            w = Math.round((w * maxDim) / h);
            h = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable'));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);

        try {
          const webpData = canvas.toDataURL('image/webp', quality);
          if (webpData.startsWith('data:image/webp')) {
            resolve(webpData);
            return;
          }
        } catch {
          // fallback to jpeg
        }
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = reject;
      img.src = String(ev.target?.result || '');
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function escHtml(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c)
  );
}
