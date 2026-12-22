export type CurrencyCode = 'USD' | 'SYP' | 'EUR' | 'TRY' | 'SAR' | 'AED' | 'GBP' | 'CHF' | 'JOD';

export type PageId =
  | 'dashboard'
  | 'suppliers'
  | 'requests'
  | 'quote'
  | 'compare'
  | 'orders'
  | 'invoices'
  | 'inventory'
  | 'catalog'
  | 'archive'
  | 'evaluation'
  | 'reports'
  | 'settings';

export type ApprovalStatus = 'بانتظار الاعتماد' | 'معتمد' | 'مرفوض';
export type RequestStatus = 'مفتوح' | 'قيد التسعير' | 'تمت الترسية';
export type POStatus = 'صادر' | 'استلام جزئي' | 'مستلم بالكامل';

export interface ApprovalHistoryEntry {
  status: ApprovalStatus;
  at: string;
  by: string;
  note?: string;
}

export interface SupplierEvaluation {
  quality: number;
  price: number;
  delivery: number;
  notes?: string;
}

export interface Supplier {
  id: string;
  name: string;
  category: string;
  contact: string;
  phone: string;
  email: string;
  location: string;
  taxId: string;
  payment: string;
  notes: string;
  eval: SupplierEvaluation | null;
}

export interface RequestLineItem {
  desc: string;
  qty: number;
  unit: string;
  catalogId?: string;
}

export interface PurchaseRequest {
  id: string;
  rfq: string;
  dept: string;
  title: string;
  priority: 'عاجل' | 'متوسط' | 'عادي';
  dueDate: string;
  status: RequestStatus;
  origin?: string;
  approvalStatus: ApprovalStatus;
  approvalHistory?: ApprovalHistoryEntry[];
  items: RequestLineItem[];
  notes?: string;
}

export interface QuoteLineItem {
  desc: string;
  qty: number;
  unit: string;
  price: number;
  catalogId?: string;
  imageId?: string;
  image?: string; // legacy / transient preview
}

export interface QuoteTotals {
  sub: number;
  disc: number;
  taxv: number;
  total: number;
}

export interface FxSnapshot {
  date: string;
  savedAt: string;
  ratesToUSD: Record<string, number>;
  legacy?: boolean;
}

export interface Quote {
  id: string;
  rfq: string;
  no: string;
  date: string;
  supplierId: string;
  supplier: string;
  contact: string;
  phone: string;
  email: string;
  currency: CurrencyCode | string;
  validity: string;
  delivery: string;
  payment: string;
  items: QuoteLineItem[];
  discount: number;
  tax: number;
  origin: string;
  notes: string;
  validUntil: string;
  leadDays: number | null;
  totals: QuoteTotals;
  awarded: boolean;
  fxSnapshot?: FxSnapshot;
  updated?: string;
  status?: string;
}

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  date: string;
  quoteId: string;
  quoteNo: string;
  rfq: string;
  supplierId: string;
  supplier: string;
  contact: string;
  phone: string;
  email: string;
  currency: CurrencyCode | string;
  validity: string;
  delivery: string;
  payment: string;
  origin: string;
  items: QuoteLineItem[];
  discount: number;
  tax: number;
  notes: string;
  totals: QuoteTotals;
  fxSnapshot?: FxSnapshot;
  expectedDate: string;
  status: POStatus;
  approvalStatus: ApprovalStatus;
  approvalHistory?: ApprovalHistoryEntry[];
}

export interface SupplierInvoiceLine {
  lineIndex: number;
  desc: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  poUnitPrice: number;
  previouslyInvoiced: number;
}

export interface SupplierInvoice {
  id: string;
  invoiceNumber: string;
  invoiceDate: string;
  supplierId: string;
  supplier: string;
  poId: string;
  poNumber: string;
  currency: CurrencyCode | string;
  items: SupplierInvoiceLine[];
  declaredTotal: number;
  taxAmount: number;
  discountAmount: number;
  notes: string;
  matchStatus: string;
  createdAt: string;
  cancelledAt?: string;
  cancellationReason?: string;
  cancelledBy?: string;
}

export interface InventoryAlias {
  name: string;
  unit: string;
}

export interface InventoryItem {
  id: string;
  catalogId?: string;
  name: string;
  unit: string;
  aliases: InventoryAlias[];
  stock: number;
  minStock: number;
  createdAt: string;
}

export type MovementType = 'opening' | 'receipt' | 'issue' | 'adjustment';

export interface InventoryMovement {
  id: string;
  type: MovementType;
  itemId: string;
  catalogId?: string;
  itemName: string;
  unit: string;
  quantity: number;
  adjustmentDelta?: number;
  date: string;
  createdAt: string;
  reference: string;
  poId?: string;
  poNumber?: string;
  lineIndex?: number;
  receiptId?: string;
  issueId?: string;
  voucherNo?: string;
  department?: string;
  recipient?: string;
  stocktakeId?: string;
}

export interface InventoryReceiptItem {
  lineIndex: number;
  itemId: string;
  itemName: string;
  unit: string;
  quantity: number;
}

export interface InventoryReceipt {
  id: string;
  poId: string;
  poNumber: string;
  supplier: string;
  date: string;
  createdAt: string;
  invoiceImageId?: string;
  invoiceImage?: string;
  invoiceFileName?: string;
  items: InventoryReceiptItem[];
}

export interface InventoryIssueItem {
  itemId: string;
  itemName: string;
  unit: string;
  quantity: number;
}

export interface InventoryIssue {
  id: string;
  voucherNo: string;
  date: string;
  department: string;
  recipient: string;
  issuer: string;
  requestRef: string;
  requestTitle: string;
  notes: string;
  items: InventoryIssueItem[];
}

export interface StocktakeLine {
  itemId: string;
  itemName: string;
  unit: string;
  system: number;
  counted: number;
  delta: number;
  reason: string;
}

export interface StocktakeSession {
  id: string;
  date: string;
  reference: string;
  note: string;
  by: string;
  createdAt: string;
  lines: StocktakeLine[];
}

export interface CatalogItem {
  id: string;
  sku: string;
  name: string;
  category: string;
  unit: string;
  notes: string;
  aliases: InventoryAlias[];
  active: boolean;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  at: string;
  user: string;
  action: string;
  entity: string;
  ref: string;
  detail: string;
}

export interface FxConfig {
  base: CurrencyCode | string;
  ratesToUSD: Record<string, number>;
  updatedAt: string;
}

export interface CompanySettings {
  companyName: string;
  companyWeb: string;
  companyContact: string;
  operatorName: string;
  logo: string;
  logoId?: string;
  invoicePriceTolerance: number;
  idleLockMinutes?: number;
  demoCleanupDeclined?: boolean;
}

export interface ERPDatabase {
  schemaVersion: number;
  settings: CompanySettings;
  suppliers: Supplier[];
  catalog: CatalogItem[];
  requests: PurchaseRequest[];
  quotes: Quote[];
  purchaseOrders: PurchaseOrder[];
  purchaseInvoices: SupplierInvoice[];
  inventoryItems: InventoryItem[];
  inventoryMovements: InventoryMovement[];
  inventoryReceipts: InventoryReceipt[];
  inventoryIssues: InventoryIssue[];
  inventoryStocktakes: StocktakeSession[];
  auditLog: AuditLogEntry[];
  documentSequences?: Record<string, number>;
  fx: FxConfig;
}

export interface WrappedKeyBlock {
  salt: string;
  iv: string;
  ct: string;
  iter: number;
}

export interface AuthRecord {
  version: number;
  createdAt: string;
  pw: WrappedKeyBlock;
  recovery: WrappedKeyBlock;
  failed: number;
  lockUntil: number;
  salt?: string;
  hash?: string;
}

export interface EncryptedBlob {
  v: number;
  iv: Uint8Array;
  ct: ArrayBuffer;
}
