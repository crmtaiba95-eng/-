import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  ClipboardCheck,
  Download,
  Edit3,
  Eye,
  History,
  ImagePlus,
  Package,
  Plus,
  Printer,
  Search,
  Upload,
  X
} from 'lucide-react';
import { useERP } from '../context/ERPContext';
import type {
  CatalogItem,
  InventoryItem,
  InventoryMovement,
  InventoryReceipt,
  InventoryIssue,
  MovementType,
  PurchaseRequest,
  StocktakeSession
} from '../types/erp';
import {
  compressImage,
  downloadCSV,
  fmt,
  getLocalDateStr,
  getNextRequestRFQ,
  getReceivedQuantity,
  isInventoryLowStock,
  nextDocNumber,
  normalizedText,
  resolveCatalogForLine,
  safeImg,
  uid
} from '../lib/utils';
import { findInventoryByLine } from '../lib/storage';
import { printDeliveryVoucherDocument, printHtmlTableReport } from '../lib/print';

type TabId = 'stock' | 'receive' | 'issue' | 'movements' | 'stocktake';

function nextCatalogSku(catalog: CatalogItem[]): string {
  let max = 0;
  for (const c of catalog) {
    const m = /^ITM-(\d+)$/i.exec(c.sku || '');
    if (m) max = Math.max(max, Number(m[1]));
  }
  return 'ITM-' + String(max + 1).padStart(4, '0');
}

export const InventoryPage: React.FC = () => {
  const {
    db,
    mutateDb,
    navigate,
    storeImage,
    getImage,
    toast,
    navFilterOverride,
    clearNavFilterOverride
  } = useERP();

  const [tab, setTab] = useState<TabId>('stock');
  const [search, setSearch] = useState('');

  // Edit modal for inventory item (prevents accidental inline edits)
  const [editItem, setEditItem] = useState<InventoryItem | null>(null);
  const [editName, setEditName] = useState('');
  const [editMinStock, setEditMinStock] = useState<number>(0);

  // Opening Stock Form
  const [openName, setOpenName] = useState('');
  const [openUnit, setOpenUnit] = useState('قطعة');
  const [openQty, setOpenQty] = useState<number>(1);
  const [openMin, setOpenMin] = useState<number>(0);

  // Low-stock restock selection
  const [restockIds, setRestockIds] = useState<string[]>([]);

  // Receive PO state
  const [recvPoId, setRecvPoId] = useState('');
  const [recvDate, setRecvDate] = useState(getLocalDateStr());
  const [recvQtys, setRecvQtys] = useState<number[]>([]);
  const [recvImageId, setRecvImageId] = useState('');
  const [recvImagePreview, setRecvImagePreview] = useState('');
  const [recvFileName, setRecvFileName] = useState('');
  const [invoiceModalSrc, setInvoiceModalSrc] = useState('');
  const [invoiceModalTitle, setInvoiceModalTitle] = useState('');

  // Issue Voucher state
  const [issueDate, setIssueDate] = useState(getLocalDateStr());
  const [issueDept, setIssueDept] = useState('');
  const [issueRecipient, setIssueRecipient] = useState('');
  const [issueReqRef, setIssueReqRef] = useState('');
  const [issueNotes, setIssueNotes] = useState('');
  const [issueLines, setIssueLines] = useState<{ itemId: string; quantity: number }[]>([
    { itemId: '', quantity: 1 }
  ]);

  // Movement filters
  const [movItemFilter, setMovItemFilter] = useState('');
  const [movTypeFilter, setMovTypeFilter] = useState<string>('');
  const [movFrom, setMovFrom] = useState('');
  const [movTo, setMovTo] = useState('');

  // Stocktake state
  const [stDate, setStDate] = useState(getLocalDateStr());
  const [stNote, setStNote] = useState('');
  const [stCounts, setStCounts] = useState<Record<string, string>>({});
  const [stReasons, setStReasons] = useState<Record<string, string>>({});

  useEffect(() => {
    if (navFilterOverride?.page === 'inventory') {
      setSearch(navFilterOverride.query);
      clearNavFilterOverride();
    }
  }, [clearNavFilterOverride, navFilterOverride]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setEditItem(null);
        setInvoiceModalSrc('');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const items = db.inventoryItems || [];
  const lowItems = useMemo(() => items.filter(isInventoryLowStock), [items]);
  const totalUnits = useMemo(() => items.reduce((s, i) => s + (Number(i.stock) || 0), 0), [items]);
  const monthPrefix = getLocalDateStr().slice(0, 7);
  const monthMovementsCount = useMemo(
    () => (db.inventoryMovements || []).filter(m => String(m.date || '').startsWith(monthPrefix)).length,
    [db.inventoryMovements, monthPrefix]
  );

  const filteredStock = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter(i => !q || `${i.name} ${i.unit}`.toLowerCase().includes(q));
  }, [items, search]);

  // Opening Stock Handler
  const handleAddOpening = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = openName.trim();
    const cleanUnit = openUnit.trim() || 'قطعة';
    if (!cleanName || !(openQty > 0)) {
      toast('أدخل اسم الصنف وكمية موجبة.');
      return;
    }

    const ok = await mutateDb(
      'addOpeningStock',
      draft => {
        let cat = resolveCatalogForLine(draft, { desc: cleanName, unit: cleanUnit });
        if (!cat) {
          cat = {
            id: uid('CAT'),
            sku: nextCatalogSku(draft.catalog || []),
            name: cleanName,
            category: '',
            unit: cleanUnit,
            notes: '',
            aliases: [],
            active: true,
            createdAt: new Date().toISOString()
          };
          draft.catalog = [cat, ...(draft.catalog || [])];
        }

        let inv = findInventoryByLine(draft, cleanName, cleanUnit, cat.id);
        if (!inv) {
          inv = {
            id: uid('INV'),
            catalogId: cat.id,
            name: cleanName,
            unit: cleanUnit,
            aliases: [],
            stock: 0,
            minStock: Math.max(0, Number(openMin) || 0),
            createdAt: new Date().toISOString()
          };
          draft.inventoryItems = [inv, ...(draft.inventoryItems || [])];
        } else if (openMin > 0) {
          inv.minStock = openMin;
        }
        inv.stock = (Number(inv.stock) || 0) + Number(openQty);

        const mov: InventoryMovement = {
          id: uid('MOV'),
          type: 'opening',
          itemId: inv.id,
          catalogId: cat.id,
          itemName: inv.name,
          unit: inv.unit,
          quantity: Number(openQty),
          date: getLocalDateStr(),
          createdAt: new Date().toISOString(),
          reference: 'رصيد افتتاحي'
        };
        draft.inventoryMovements = [mov, ...(draft.inventoryMovements || [])];
      },
      { action: 'رصيد افتتاحي', entity: 'المخزون', ref: cleanName, detail: `${openQty} ${cleanUnit}` }
    );

    if (ok) {
      toast('تم تسجيل الرصيد الافتتاحي في المخزون.');
      setOpenName('');
      setOpenQty(1);
      setOpenMin(0);
    }
  };

  // Explicit Edit Modal Save
  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editItem) return;
    const cleanName = editName.trim();
    if (!cleanName) {
      toast('اسم الصنف مطلوب.');
      return;
    }

    const ok = await mutateDb(
      'editInventoryItem',
      draft => {
        const target = (draft.inventoryItems || []).find(i => i.id === editItem.id);
        if (!target) return;
        if (normalizedText(target.name) !== normalizedText(cleanName)) {
          const existsAlias = (target.aliases || []).some(
            a => normalizedText(a.name) === normalizedText(target.name) && normalizedText(a.unit) === normalizedText(target.unit)
          );
          if (!existsAlias) {
            target.aliases = [...(target.aliases || []), { name: target.name, unit: target.unit }];
          }
          target.name = cleanName;
        }
        target.minStock = Math.max(0, Number(editMinStock) || 0);
      },
      { action: 'تعديل', entity: 'صنف مخزني', ref: cleanName, detail: `حد أدنى: ${editMinStock}` }
    );

    if (ok) {
      toast('تم تحديث بيانات الصنف.');
      setEditItem(null);
    }
  };

  // Low-Stock Restock PR Generator
  const handleCreateRestockPR = async () => {
    const selected = lowItems.filter(i => restockIds.includes(i.id));
    if (!selected.length) {
      toast('حدد صنفاً واحداً منخفضاً على الأقل.');
      return;
    }

    const openPRItems = new Set<string>();
    for (const r of db.requests || []) {
      if (r.status !== 'تمت الترسية') {
        (r.items || []).forEach(it => {
          openPRItems.add(it.catalogId || normalizedText(it.desc));
        });
      }
    }
    const pendingPOItems = new Set<string>();
    for (const po of db.purchaseOrders || []) {
      if (po.status !== 'مستلم بالكامل' && po.approvalStatus !== 'مرفوض') {
        (po.items || []).forEach(it => {
          pendingPOItems.add(it.catalogId || normalizedText(it.desc));
        });
      }
    }

    const toOrder = selected.filter(i => {
      const k = i.catalogId || normalizedText(i.name);
      return !openPRItems.has(k) && !pendingPOItems.has(k);
    });

    if (!toOrder.length) {
      toast('الأصناف المحددة لديها طلبات شراء مفتوحة أو أوامر توريد قيد التنفيذ بالفعل.');
      return;
    }

    const rfq = getNextRequestRFQ(db);
    const reqObj: PurchaseRequest = {
      id: uid('REQ'),
      rfq,
      dept: 'المستودعات',
      title: `إعادة تزويد مخزون (${toOrder.length} أصناف)`,
      priority: 'عاجل',
      dueDate: getLocalDateStr(),
      status: 'مفتوح',
      origin: 'تنبيه انخفاض المخزون',
      approvalStatus: 'بانتظار الاعتماد',
      approvalHistory: [],
      items: toOrder.map(i => ({
        desc: i.name,
        qty: Math.max(1, (Number(i.minStock) || 1) * 2 - (Number(i.stock) || 0)),
        unit: i.unit,
        ...(i.catalogId ? { catalogId: i.catalogId } : {})
      })),
      notes: 'طلب موحّد تم إنشاؤه تلقائياً لتعويض النقص المخزني.'
    };

    const ok = await mutateDb(
      'createRestockPR',
      draft => {
        draft.requests = [reqObj, ...(draft.requests || [])];
      },
      { action: 'طلب تزويد', entity: 'طلب شراء', ref: rfq, detail: `${toOrder.length} أصناف` }
    );

    if (ok) {
      toast(`تم إنشاء طلب الشراء الموحّد ${rfq}.`);
      setRestockIds([]);
      navigate('requests', { searchQuery: rfq });
    }
  };

  // Receive PO logic
  const receivablePOs = useMemo(
    () =>
      (db.purchaseOrders || []).filter(
        p => p.approvalStatus === 'معتمد' && p.status !== 'مستلم بالكامل'
      ),
    [db.purchaseOrders]
  );

  const selectedRecvPO = useMemo(
    () => receivablePOs.find(p => p.id === recvPoId) || null,
    [receivablePOs, recvPoId]
  );

  useEffect(() => {
    if (!selectedRecvPO) {
      setRecvQtys([]);
      return;
    }
    setRecvQtys(
      (selectedRecvPO.items || []).map((it, idx) =>
        Math.max(0, (Number(it.qty) || 0) - getReceivedQuantity(db, selectedRecvPO, idx))
      )
    );
  }, [selectedRecvPO]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleUploadReceiptInvoice = async (file?: File) => {
    if (!file) return;
    try {
      const compressed = await compressImage(file, 960, 0.8);
      const id = await storeImage(compressed);
      setRecvImageId(id);
      setRecvImagePreview(compressed);
      setRecvFileName(file.name);
      toast('تم إرفاق صورة الفاتورة وتشفيرها.');
    } catch {
      toast('تعذر قراءة الصورة.');
    }
  };

  const handleConfirmReceive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRecvPO) {
      toast('اختر أمر شراء معتمداً للاستلام.');
      return;
    }

    const entries: { lineIndex: number; qty: number; desc: string; unit: string; catalogId?: string }[] = [];
    for (let idx = 0; idx < (selectedRecvPO.items || []).length; idx++) {
      const it = selectedRecvPO.items[idx];
      const q = Number(recvQtys[idx]) || 0;
      if (q <= 0) continue;
      const already = getReceivedQuantity(db, selectedRecvPO, idx);
      const rem = Math.max(0, (Number(it.qty) || 0) - already);
      if (q > rem + 1e-6) {
        toast(`الكمية المدخلة للبند «${it.desc}» تتجاوز المتبقي (${rem}).`);
        return;
      }
      const cat = resolveCatalogForLine(db, it);
      if (cat && normalizedText(cat.unit) !== normalizedText(it.unit)) {
        toast(`عدم تطابق وحدة الصنف «${it.desc}» مع دليل الأصناف (${cat.unit}).`);
        return;
      }
      entries.push({ lineIndex: idx, qty: q, desc: it.desc, unit: it.unit, catalogId: cat?.id || it.catalogId });
    }

    if (!entries.length) {
      toast('أدخل كمية مستلمة لبند واحد على الأقل.');
      return;
    }

    const ok = await mutateDb(
      'receivePOItems',
      draft => {
        const po = (draft.purchaseOrders || []).find(p => p.id === selectedRecvPO.id);
        if (!po) return;
        const receiptId = uid('REC');
        const receiptItems: InventoryReceipt['items'] = [];

        for (const ent of entries) {
          let cat = resolveCatalogForLine(draft, { catalogId: ent.catalogId, desc: ent.desc, unit: ent.unit });
          if (!cat) {
            cat = {
              id: uid('CAT'),
              sku: nextCatalogSku(draft.catalog || []),
              name: ent.desc,
              category: '',
              unit: ent.unit,
              notes: '',
              aliases: [],
              active: true,
              createdAt: new Date().toISOString()
            };
            draft.catalog = [cat, ...(draft.catalog || [])];
          }

          let inv = findInventoryByLine(draft, ent.desc, ent.unit, cat.id);
          if (!inv) {
            inv = {
              id: uid('INV'),
              catalogId: cat.id,
              name: ent.desc,
              unit: ent.unit,
              aliases: [],
              stock: 0,
              minStock: 0,
              createdAt: new Date().toISOString()
            };
            draft.inventoryItems = [inv, ...(draft.inventoryItems || [])];
          }
          inv.stock = (Number(inv.stock) || 0) + ent.qty;

          receiptItems.push({
            lineIndex: ent.lineIndex,
            itemId: inv.id,
            itemName: inv.name,
            unit: inv.unit,
            quantity: ent.qty
          });

          const mov: InventoryMovement = {
            id: uid('MOV'),
            type: 'receipt',
            itemId: inv.id,
            catalogId: cat.id,
            itemName: inv.name,
            unit: inv.unit,
            quantity: ent.qty,
            date: recvDate || getLocalDateStr(),
            createdAt: new Date().toISOString(),
            reference: po.poNumber,
            poId: po.id,
            poNumber: po.poNumber,
            lineIndex: ent.lineIndex,
            receiptId
          };
          draft.inventoryMovements = [mov, ...(draft.inventoryMovements || [])];
        }

        const recObj: InventoryReceipt = {
          id: receiptId,
          poId: po.id,
          poNumber: po.poNumber,
          supplier: po.supplier,
          date: recvDate || getLocalDateStr(),
          createdAt: new Date().toISOString(),
          ...(recvImageId ? { invoiceImageId: recvImageId, invoiceFileName: recvFileName } : {}),
          items: receiptItems
        };
        draft.inventoryReceipts = [recObj, ...(draft.inventoryReceipts || [])];

        // Update PO status
        const allComplete = (po.items || []).every((it, idx) => {
          const recTotal = getReceivedQuantity(draft, po, idx);
          return recTotal + 1e-6 >= (Number(it.qty) || 0);
        });
        po.status = allComplete ? 'مستلم بالكامل' : 'استلام جزئي';
      },
      { action: 'استلام مخزني', entity: 'أمر شراء', ref: selectedRecvPO.poNumber, detail: `${entries.length} بنود` }
    );

    if (ok) {
      toast('تم الاستلام المخزني وتحديث الأرصدة.');
      setRecvPoId('');
      setRecvImageId('');
      setRecvImagePreview('');
      setRecvFileName('');
    }
  };

  const handleOpenReceiptInvoice = async (rec: InventoryReceipt) => {
    const src = await getImage(rec.invoiceImageId, rec.invoiceImage);
    const safe = safeImg(src);
    if (!safe) {
      toast('لا توجد صورة صالحة مرفقة لهذا الاستلام.');
      return;
    }
    setInvoiceModalTitle(`مرفق استلام ${rec.poNumber} — ${rec.date}`);
    setInvoiceModalSrc(safe);
  };

  // Issue Voucher
  const handleCreateIssueVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!issueDept.trim() || !issueRecipient.trim()) {
      toast('أدخل القسم الطالب واسم المستلم.');
      return;
    }

    const grouped = new Map<string, number>();
    for (const line of issueLines) {
      if (!line.itemId || !(line.quantity > 0)) continue;
      grouped.set(line.itemId, (grouped.get(line.itemId) || 0) + Number(line.quantity));
    }
    if (!grouped.size) {
      toast('أضف صنفاً واحداً بكمية أكبر من صفر.');
      return;
    }

    for (const [id, qty] of grouped.entries()) {
      const inv = items.find(i => i.id === id);
      if (!inv || qty > (Number(inv.stock) || 0) + 1e-6) {
        toast(`الرصيد المتاح للصنف «${inv?.name || ''}» غير كافٍ.`);
        return;
      }
    }

    const voucherNo = nextDocNumber(
      db,
      `ISS-${new Date().getFullYear()}-`,
      (db.inventoryIssues || []).map(v => v.voucherNo),
      3
    );

    let createdVoucher: InventoryIssue | null = null;

    const ok = await mutateDb(
      'createDeliveryVoucher',
      draft => {
        const issueId = uid('ISS');
        const voucherItems: InventoryIssue['items'] = [];

        for (const [id, qty] of grouped.entries()) {
          const inv = (draft.inventoryItems || []).find(i => i.id === id);
          if (!inv) continue;
          inv.stock = Math.max(0, (Number(inv.stock) || 0) - qty);
          voucherItems.push({ itemId: inv.id, itemName: inv.name, unit: inv.unit, quantity: qty });

          const mov: InventoryMovement = {
            id: uid('MOV'),
            type: 'issue',
            itemId: inv.id,
            catalogId: inv.catalogId,
            itemName: inv.name,
            unit: inv.unit,
            quantity: qty,
            date: issueDate || getLocalDateStr(),
            createdAt: new Date().toISOString(),
            reference: voucherNo,
            issueId,
            voucherNo,
            department: issueDept.trim(),
            recipient: issueRecipient.trim()
          };
          draft.inventoryMovements = [mov, ...(draft.inventoryMovements || [])];
        }

        createdVoucher = {
          id: issueId,
          voucherNo,
          date: issueDate || getLocalDateStr(),
          department: issueDept.trim(),
          recipient: issueRecipient.trim(),
          issuer: draft.settings?.operatorName || 'أمين المستودع',
          requestRef: issueReqRef.trim(),
          requestTitle: '',
          notes: issueNotes.trim(),
          items: voucherItems
        };
        draft.inventoryIssues = [createdVoucher, ...(draft.inventoryIssues || [])];
      },
      { action: 'صرف مخزني', entity: 'إذن تسليم', ref: voucherNo, detail: issueDept.trim() }
    );

    if (ok && createdVoucher) {
      toast(`تم إصدار إذن الصرف ${voucherNo}.`);
      printDeliveryVoucherDocument(createdVoucher, db.settings);
      setIssueDept('');
      setIssueRecipient('');
      setIssueReqRef('');
      setIssueNotes('');
      setIssueLines([{ itemId: '', quantity: 1 }]);
    }
  };

  // Running Balance Movements
  const movementsWithBalance = useMemo(() => {
    const chrono = [...(db.inventoryMovements || [])].sort((a, b) =>
      `${a.date}${a.createdAt}`.localeCompare(`${b.date}${b.createdAt}`)
    );
    const running: Record<string, number> = {};
    const computed = chrono.map(m => {
      const prev = running[m.itemId] || 0;
      const signed =
        m.type === 'issue'
          ? -(Number(m.quantity) || 0)
          : m.type === 'adjustment'
          ? Number(m.adjustmentDelta ?? m.quantity) || 0
          : Number(m.quantity) || 0;
      const balanceAfter = prev + signed;
      running[m.itemId] = balanceAfter;
      return { ...m, signed, balanceAfter };
    });

    return computed
      .filter(m => {
        if (movItemFilter && m.itemId !== movItemFilter) return false;
        if (movTypeFilter && m.type !== movTypeFilter) return false;
        if (movFrom && m.date < movFrom) return false;
        if (movTo && m.date > movTo) return false;
        return true;
      })
      .reverse();
  }, [db.inventoryMovements, movFrom, movItemFilter, movTo, movTypeFilter]);

  // Stocktake CSV & Save
  const handleDownloadStocktakeTemplate = () => {
    downloadCSV(
      ['معرف الصنف', 'اسم الصنف', 'الوحدة', 'الرصيد الدفتري', 'الجرد الفعلي', 'سبب الفارق'],
      items.map(i => [i.id, i.name, i.unit, i.stock, i.stock, '']),
      `stocktake-template-${getLocalDateStr()}.csv`
    );
  };

  const handleImportStocktakeCsv = async (file?: File) => {
    if (!file) return;
    try {
      const text = (await file.text()).replace(/^\uFEFF/, '');
      const rows = text
        .split(/\r?\n/)
        .map(r => r.trim())
        .filter(Boolean)
        .map(line => {
          const cols: string[] = [];
          let cur = '';
          let inQ = false;
          for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (ch === '"') {
              if (inQ && line[i + 1] === '"') {
                cur += '"';
                i++;
              } else {
                inQ = !inQ;
              }
            } else if (ch === ',' && !inQ) {
              cols.push(cur);
              cur = '';
            } else {
              cur += ch;
            }
          }
          cols.push(cur);
          return cols.map(c => c.trim());
        });

      const nextCounts: Record<string, string> = { ...stCounts };
      const nextReasons: Record<string, string> = { ...stReasons };
      let matched = 0;

      for (const cols of rows.slice(1)) {
        const [idOrSku, name, , , counted, reason] = cols;
        const item =
          items.find(i => i.id === idOrSku) ||
          items.find(i => normalizedText(i.name) === normalizedText(name));
        if (!item) continue;
        if (counted !== undefined && counted !== '') {
          nextCounts[item.id] = counted;
          matched++;
        }
        if (reason) nextReasons[item.id] = reason;
      }
      setStCounts(nextCounts);
      setStReasons(nextReasons);
      toast(`تم استيراد ${matched} أصناف من ملف الجرد.`);
    } catch {
      toast('تعذر قراءة ملف الجرد CSV.');
    }
  };

  const handleSaveStocktake = async () => {
    if (!items.length) return;
    const lines: StocktakeSession['lines'] = [];
    for (const item of items) {
      const rawCount = stCounts[item.id];
      const counted = rawCount === undefined || rawCount === '' ? Number(item.stock) : Number(rawCount);
      if (!Number.isFinite(counted) || counted < 0) {
        toast(`قيمة جرد غير صالحة للصنف «${item.name}».`);
        return;
      }
      const delta = counted - Number(item.stock);
      const reason = (stReasons[item.id] || '').trim();
      if (Math.abs(delta) > 1e-6 && !reason) {
        toast(`أدخل سبب الفارق للصنف «${item.name}» قبل اعتماد الجرد.`);
        return;
      }
      lines.push({
        itemId: item.id,
        itemName: item.name,
        unit: item.unit,
        system: Number(item.stock),
        counted,
        delta,
        reason
      });
    }

    const changed = lines.filter(l => Math.abs(l.delta) > 1e-6);
    if (!changed.length) {
      toast('لا توجد فروقات جردية لاعتمادها.');
      return;
    }

    const ref = `STK-${getLocalDateStr().replace(/-/g, '')}`;
    const ok = await mutateDb(
      'saveStocktake',
      draft => {
        const stId = uid('STK');
        const session: StocktakeSession = {
          id: stId,
          date: stDate || getLocalDateStr(),
          reference: ref,
          note: stNote.trim(),
          by: draft.settings?.operatorName || 'المستخدم',
          createdAt: new Date().toISOString(),
          lines
        };
        draft.inventoryStocktakes = [session, ...(draft.inventoryStocktakes || [])];

        for (const ch of changed) {
          const inv = (draft.inventoryItems || []).find(i => i.id === ch.itemId);
          if (!inv) continue;
          inv.stock = ch.counted;
          const mov: InventoryMovement = {
            id: uid('MOV'),
            type: 'adjustment',
            itemId: inv.id,
            catalogId: inv.catalogId,
            itemName: inv.name,
            unit: inv.unit,
            quantity: Math.abs(ch.delta),
            adjustmentDelta: ch.delta,
            date: stDate || getLocalDateStr(),
            createdAt: new Date().toISOString(),
            reference: `${ref} (${ch.reason})`,
            stocktakeId: stId
          };
          draft.inventoryMovements = [mov, ...(draft.inventoryMovements || [])];
        }
      },
      { action: 'جرد دوري', entity: 'المخزون', ref, detail: `تعديل ${changed.length} أصناف` }
    );

    if (ok) {
      toast(`تم اعتماد الجرد وتحديث ${changed.length} أرصدة.`);
      setStCounts({});
      setStReasons({});
      setStNote('');
    }
  };

  const movTypeLabel = (t: MovementType) =>
    t === 'opening' ? 'افتتاحي' : t === 'receipt' ? 'استلام' : t === 'issue' ? 'صرف' : 'تسوية جرد';

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-baseline gap-2.5">
        <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">إدارة المخزون والمستودعات</h1>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          الأرصدة الحالية، الاستلام من أوامر الشراء، أذونات الصرف، سجل الحركة، والجرد الدوري
        </p>
      </div>

      {/* 4 KPIs */}
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">الأصناف المخزنية</p>
          <p className="mt-0.5 font-mono-num text-xl font-bold text-slate-900 dark:text-slate-100">{items.length}</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">إجمالي الوحدات المتوفرة</p>
          <p className="mt-0.5 font-mono-num text-xl font-bold text-slate-900 dark:text-slate-100">{fmt(totalUnits)}</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">وصلت للحد الأدنى</p>
          <p className="mt-0.5 font-mono-num text-xl font-bold text-amber-700 dark:text-amber-400">
            {lowItems.length}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">حركات الشهر الحالي</p>
          <p className="mt-0.5 font-mono-num text-xl font-bold text-blue-700 dark:text-blue-400">
            {monthMovementsCount}
          </p>
        </div>
      </div>

      {/* 5 Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-slate-200 pb-1.5 text-xs dark:border-slate-800">
        {(
          [
            { id: 'stock', label: 'الأرصدة والأصناف', icon: Package },
            { id: 'receive', label: 'الاستلام من PO', icon: ArrowDownToLine },
            { id: 'issue', label: 'الصرف وأذونات التسليم', icon: ArrowUpFromLine },
            { id: 'movements', label: 'الحركة والتقارير', icon: History },
            { id: 'stocktake', label: 'الجرد الدوري', icon: ClipboardCheck }
          ] as const
        ).map(t => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                active
                  ? 'bg-blue-700 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: STOCK */}
      {tab === 'stock' && (
        <div className="space-y-3.5">
          {/* Low-stock consolidated PR creator */}
          {lowItems.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs dark:border-amber-900/50 dark:bg-amber-950/20">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2 font-bold text-amber-900 dark:text-amber-300">
                  <AlertTriangle className="h-4 w-4" />
                  <span>أصناف منخفضة الرصيد ({lowItems.length}) — حدد لإنشاء طلب شراء تعويضي موحّد</span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCreateRestockPR()}
                  className="shrink-0 whitespace-nowrap rounded-lg bg-amber-700 px-3 py-1 font-semibold text-white hover:bg-amber-800"
                >
                  إنشاء طلب شراء موحّد ({restockIds.length})
                </button>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {lowItems.map(i => (
                  <label
                    key={i.id}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-amber-200 bg-white px-2 py-0.5 dark:border-amber-800 dark:bg-slate-900"
                  >
                    <input
                      type="checkbox"
                      checked={restockIds.includes(i.id)}
                      onChange={e =>
                        setRestockIds(prev =>
                          e.target.checked ? [...prev, i.id] : prev.filter(x => x !== i.id)
                        )
                      }
                    />
                    <span className="font-semibold">{i.name}</span>
                    <span className="font-mono-num text-red-600 dark:text-red-400">
                      ({fmt(i.stock)} / حد {i.minStock})
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* Opening Stock Form */}
          <form
            onSubmit={handleAddOpening}
            className="grid grid-cols-1 gap-2.5 rounded-lg border border-slate-200 bg-white p-3 text-xs sm:grid-cols-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="sm:col-span-2">
              <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">
                إضافة صنف / رصيد افتتاحي
              </label>
              <input
                type="text"
                value={openName}
                onChange={e => setOpenName(e.target.value)}
                placeholder="اسم الصنف..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">الوحدة</label>
              <input
                type="text"
                value={openUnit}
                onChange={e => setOpenUnit(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">الكمية / الحد الأدنى</label>
              <div className="flex gap-1.5">
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  dir="ltr"
                  value={openQty}
                  onChange={e => setOpenQty(Number(e.target.value))}
                  placeholder="الكمية"
                  className="w-1/2 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono-num dark:border-slate-700 dark:bg-slate-800"
                />
                <input
                  type="number"
                  min="0"
                  step="any"
                  dir="ltr"
                  value={openMin}
                  onChange={e => setOpenMin(Number(e.target.value))}
                  placeholder="الحد"
                  className="w-1/2 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono-num dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>
            <div className="flex items-end">
              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-1 rounded-lg bg-blue-700 px-3 py-1.5 font-semibold text-white hover:bg-blue-800"
              >
                <Plus className="h-3.5 w-3.5" />
                تسجيل الرصيد
              </button>
            </div>
          </form>

          {/* Read-only Stock Table with Explicit Edit Action */}
          <div className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2.5">
              <div className="relative w-56">
                <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="بحث في أصناف المخزون..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-2.5 pr-8 text-xs outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>

            {filteredStock.length === 0 ? (
              <p className="py-5 text-center text-xs text-slate-500">لا توجد أصناف مخزنية مسجلة.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800">
                      <th className="pb-1.5">الصنف</th>
                      <th className="w-24 pb-1.5">الوحدة</th>
                      <th className="w-28 pb-1.5">الرصيد المتاح</th>
                      <th className="w-28 pb-1.5">الحد الأدنى</th>
                      <th className="w-28 pb-1.5">الحالة</th>
                      <th className="w-20 pb-1.5">تعديل</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredStock.map(i => {
                      const low = isInventoryLowStock(i);
                      return (
                        <tr key={i.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="py-1.5 font-semibold text-slate-900 dark:text-slate-100">{i.name}</td>
                          <td className="py-1.5 text-slate-500">{i.unit}</td>
                          <td className="py-1.5 font-mono-num font-bold text-slate-900 dark:text-slate-100">
                            {fmt(i.stock)}
                          </td>
                          <td className="py-1.5 font-mono-num text-slate-600 dark:text-slate-400">{i.minStock}</td>
                          <td className="py-1.5">
                            <span className={`font-semibold ${low ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                              {i.stock <= 0 ? 'نفد' : low ? 'منخفض' : 'متوفر'}
                            </span>
                          </td>
                          <td className="py-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditItem(i);
                                setEditName(i.name);
                                setEditMinStock(i.minStock);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              <Edit3 className="h-3 w-3" />
                              تعديل
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: RECEIVE */}
      {tab === 'receive' && (
        <div className="space-y-3.5">
          <form
            onSubmit={handleConfirmReceive}
            className="rounded-lg border border-slate-200 bg-white p-3.5 text-xs dark:border-slate-800 dark:bg-slate-900"
          >
            <h2 className="mb-3 border-b border-slate-100 pb-1.5 text-xs font-bold text-slate-900 dark:border-slate-800 dark:text-slate-100">
              استلام مواد من أمر شراء معتمد
            </h2>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <div>
                <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">أمر الشراء</label>
                <select
                  value={recvPoId}
                  onChange={e => setRecvPoId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="">اختر أمر شراء معتمد...</option>
                  {receivablePOs.map(po => (
                    <option key={po.id} value={po.id}>
                      {po.poNumber} — {po.supplier} ({po.status})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">تاريخ الاستلام</label>
                <input
                  type="date"
                  dir="ltr"
                  value={recvDate}
                  onChange={e => setRecvDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono-num dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">إرفاق صورة إرسالية/فاتورة</label>
                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-2.5 py-1.5 text-slate-600 hover:border-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  <ImagePlus className="h-3.5 w-3.5" />
                  <span className="truncate">{recvFileName || 'اختيار صورة...'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={e => void handleUploadReceiptInvoice(e.target.files?.[0])}
                  />
                </label>
              </div>
            </div>

            {recvImagePreview && (
              <div className="mt-2.5 flex items-center gap-2.5">
                <img src={safeImg(recvImagePreview)} alt="" className="h-12 w-12 rounded-lg border object-cover" />
                <button
                  type="button"
                  onClick={() => {
                    setRecvImageId('');
                    setRecvImagePreview('');
                    setRecvFileName('');
                  }}
                  className="text-red-600 hover:underline"
                >
                  إزالة المرفق
                </button>
              </div>
            )}

            {selectedRecvPO && (
              <div className="mt-3 space-y-3">
                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800">
                        <th className="pb-1.5">الصنف</th>
                        <th className="w-24 pb-1.5">المطلوب</th>
                        <th className="w-24 pb-1.5">المستلم سابقاً</th>
                        <th className="w-32 pb-1.5">الكمية المستلمة الآن</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {(selectedRecvPO.items || []).map((it, idx) => {
                        const prev = getReceivedQuantity(db, selectedRecvPO, idx);
                        return (
                          <tr key={idx}>
                            <td className="py-1.5 font-medium">
                              {it.desc} ({it.unit})
                            </td>
                            <td className="py-1.5 font-mono-num">{it.qty}</td>
                            <td className="py-1.5 font-mono-num text-slate-500">{prev}</td>
                            <td className="py-1.5">
                              <input
                                type="number"
                                min="0"
                                step="any"
                                dir="ltr"
                                value={recvQtys[idx] ?? 0}
                                onChange={e =>
                                  setRecvQtys(q => q.map((v, i) => (i === idx ? Number(e.target.value) : v)))
                                }
                                className="w-28 rounded border border-slate-200 bg-slate-50 px-2 py-1 font-mono-num dark:border-slate-700 dark:bg-slate-800"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="rounded-lg bg-emerald-700 px-4 py-1.5 font-semibold text-white hover:bg-emerald-800"
                  >
                    تأكيد الاستلام وتحديث المخزون
                  </button>
                </div>
              </div>
            )}
          </form>

          {/* Receipt History */}
          <div className="rounded-lg border border-slate-200 bg-white p-3.5 text-xs dark:border-slate-800 dark:bg-slate-900">
            <h3 className="mb-2.5 text-xs font-bold text-slate-900 dark:text-slate-100">سجل سندات الاستلام</h3>
            {(db.inventoryReceipts || []).length === 0 ? (
              <p className="py-4 text-center text-slate-500">لا توجد عمليات استلام مسجلة.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {db.inventoryReceipts.map(rec => (
                  <div key={rec.id} className="flex flex-wrap items-center justify-between gap-2.5 py-2">
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        <span className="font-mono-num text-blue-700 dark:text-blue-400">{rec.poNumber}</span> ·{' '}
                        {rec.supplier}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        <span className="font-mono-num">{rec.date}</span> · {rec.items.length} أصناف
                      </p>
                    </div>
                    {(rec.invoiceImageId || rec.invoiceImage) && (
                      <button
                        type="button"
                        onClick={() => void handleOpenReceiptInvoice(rec)}
                        className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        عرض الفاتورة
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: ISSUE */}
      {tab === 'issue' && (
        <div className="space-y-3.5">
          <form
            onSubmit={handleCreateIssueVoucher}
            className="rounded-lg border border-slate-200 bg-white p-3.5 text-xs dark:border-slate-800 dark:bg-slate-900"
          >
            <h2 className="mb-3 border-b border-slate-100 pb-1.5 text-xs font-bold text-slate-900 dark:border-slate-800 dark:text-slate-100">
              إصدار إذن صرف وتسليم مواد
            </h2>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
              <div>
                <label className="mb-1 block font-semibold">التاريخ</label>
                <input
                  type="date"
                  dir="ltr"
                  value={issueDate}
                  onChange={e => setIssueDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono-num dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">القسم المستفيد *</label>
                <input
                  type="text"
                  value={issueDept}
                  onChange={e => setIssueDept(e.target.value)}
                  placeholder="الصيانة / الإنتاج..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">اسم المستلم *</label>
                <input
                  type="text"
                  value={issueRecipient}
                  onChange={e => setIssueRecipient(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">مرجع الطلب / ملاحظة</label>
                <input
                  type="text"
                  value={issueReqRef}
                  onChange={e => setIssueReqRef(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>

            <div className="mt-3 space-y-1.5">
              {issueLines.map((line, idx) => (
                <div key={idx} className="flex flex-wrap items-center gap-2">
                  <select
                    value={line.itemId}
                    onChange={e =>
                      setIssueLines(p => p.map((l, i) => (i === idx ? { ...l, itemId: e.target.value } : l)))
                    }
                    className="min-w-[220px] flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="">اختر الصنف المصروف...</option>
                    {items
                      .filter(i => Number(i.stock) > 0)
                      .map(i => (
                        <option key={i.id} value={i.id}>
                          {i.name} — متاح {fmt(i.stock)} {i.unit}
                        </option>
                      ))}
                  </select>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    dir="ltr"
                    value={line.quantity}
                    onChange={e =>
                      setIssueLines(p =>
                        p.map((l, i) => (i === idx ? { ...l, quantity: Number(e.target.value) } : l))
                      )
                    }
                    className="w-24 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono-num dark:border-slate-700 dark:bg-slate-800"
                  />
                  {issueLines.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setIssueLines(p => p.filter((_, i) => i !== idx))}
                      className="rounded-lg p-1.5 text-red-600 hover:bg-red-50"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
              <button
                type="button"
                onClick={() => setIssueLines(p => [...p, { itemId: '', quantity: 1 }])}
                className="font-semibold text-blue-700 hover:underline dark:text-blue-400"
              >
                + إضافة صنف آخر
              </button>
            </div>

            <div className="mt-3 flex justify-end border-t border-slate-100 pt-2.5 dark:border-slate-800">
              <button
                type="submit"
                className="rounded-lg bg-blue-700 px-4 py-1.5 font-semibold text-white hover:bg-blue-800"
              >
                اعتماد الصرف وطباعة الإذن
              </button>
            </div>
          </form>

          {/* Voucher History */}
          <div className="rounded-lg border border-slate-200 bg-white p-3.5 text-xs dark:border-slate-800 dark:bg-slate-900">
            <h3 className="mb-2.5 text-xs font-bold text-slate-900 dark:text-slate-100">سجل أذونات التسليم</h3>
            {(db.inventoryIssues || []).length === 0 ? (
              <p className="py-4 text-center text-slate-500">لا توجد أذونات تسليم صادرة.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {db.inventoryIssues.map(v => (
                  <div key={v.id} className="flex flex-wrap items-center justify-between gap-2.5 py-2">
                    <div>
                      <p className="font-semibold">
                        <span className="font-mono-num text-blue-700 dark:text-blue-400">{v.voucherNo}</span> ·{' '}
                        {v.department} ({v.recipient})
                      </p>
                      <p className="text-[11px] text-slate-500">
                        <span className="font-mono-num">{v.date}</span> · {v.items.length} أصناف
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => printDeliveryVoucherDocument(v, db.settings)}
                      className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold hover:bg-slate-50 dark:border-slate-700"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      طباعة الإذن
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: MOVEMENTS */}
      {tab === 'movements' && (
        <div className="rounded-lg border border-slate-200 bg-white p-3.5 text-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex flex-wrap items-end gap-2">
            <div>
              <label className="mb-1 block text-[11px] text-slate-500">الصنف</label>
              <select
                value={movItemFilter}
                onChange={e => setMovItemFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">كل الأصناف</option>
                {items.map(i => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-slate-500">نوع الحركة</label>
              <select
                value={movTypeFilter}
                onChange={e => setMovTypeFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">الكل</option>
                <option value="opening">افتتاحي</option>
                <option value="receipt">استلام</option>
                <option value="issue">صرف</option>
                <option value="adjustment">تسوية جرد</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-slate-500">من</label>
              <input
                type="date"
                dir="ltr"
                value={movFrom}
                onChange={e => setMovFrom(e.target.value)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono-num dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-slate-500">إلى</label>
              <input
                type="date"
                dir="ltr"
                value={movTo}
                onChange={e => setMovTo(e.target.value)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono-num dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <button
              type="button"
              onClick={() =>
                printHtmlTableReport(
                  'تقرير حركات المخزون',
                  `عدد الحركات: ${movementsWithBalance.length}`,
                  ['التاريخ', 'النوع', 'الصنف', 'الكمية', 'الرصيد بعد', 'المرجع'],
                  movementsWithBalance.map(m => [
                    m.date,
                    movTypeLabel(m.type),
                    m.itemName,
                    `${m.signed > 0 ? '+' : ''}${fmt(m.signed)} ${m.unit}`,
                    `${fmt(m.balanceAfter)} ${m.unit}`,
                    m.reference
                  ]),
                  db.settings
                )
              }
              className="mr-auto inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 py-1 font-semibold hover:bg-slate-50 dark:border-slate-700"
            >
              <Printer className="h-3.5 w-3.5" />
              طباعة التقرير
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800">
                  <th className="pb-1.5">التاريخ</th>
                  <th className="pb-1.5">النوع</th>
                  <th className="pb-1.5">الصنف</th>
                  <th className="pb-1.5">الحركة</th>
                  <th className="pb-1.5">الرصيد التراكمي</th>
                  <th className="pb-1.5">المرجع</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {movementsWithBalance.map(m => (
                  <tr key={m.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="py-1.5 font-mono-num">{m.date}</td>
                    <td className="py-1.5 font-semibold">{movTypeLabel(m.type)}</td>
                    <td className="py-1.5">{m.itemName}</td>
                    <td
                      className={`py-1.5 font-mono-num font-bold ${
                        m.signed >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {m.signed > 0 ? '+' : ''}
                      {fmt(m.signed)} {m.unit}
                    </td>
                    <td className="py-1.5 font-mono-num">{fmt(m.balanceAfter)}</td>
                    <td className="py-1.5 text-slate-500">{m.reference}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: STOCKTAKE */}
      {tab === 'stocktake' && (
        <div className="space-y-3.5">
          <div className="rounded-lg border border-slate-200 bg-white p-3.5 text-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  dir="ltr"
                  value={stDate}
                  onChange={e => setStDate(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono-num dark:border-slate-700 dark:bg-slate-800"
                />
                <input
                  type="text"
                  value={stNote}
                  onChange={e => setStNote(e.target.value)}
                  placeholder="ملاحظة الجرد الدوري..."
                  className="w-52 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleDownloadStocktakeTemplate}
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 py-1 font-semibold hover:bg-slate-50 dark:border-slate-700"
                >
                  <Download className="h-3.5 w-3.5" />
                  قالب CSV
                </button>
                <label className="inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 py-1 font-semibold hover:bg-slate-50 dark:border-slate-700">
                  <Upload className="h-3.5 w-3.5" />
                  استيراد CSV
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={e => void handleImportStocktakeCsv(e.target.files?.[0])}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => void handleSaveStocktake()}
                  className="shrink-0 whitespace-nowrap rounded-lg bg-blue-700 px-3 py-1 font-semibold text-white hover:bg-blue-800"
                >
                  اعتماد الفروقات
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800">
                    <th className="pb-1.5">الصنف</th>
                    <th className="w-24 pb-1.5">الدفتري</th>
                    <th className="w-28 pb-1.5">الجرد الفعلي</th>
                    <th className="w-24 pb-1.5">الفارق</th>
                    <th className="pb-1.5">سبب الفارق (إلزامي عند الاختلاف)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {items.map(i => {
                    const countedStr = stCounts[i.id] ?? String(i.stock);
                    const delta = Number(countedStr) - Number(i.stock);
                    return (
                      <tr key={i.id}>
                        <td className="py-1.5 font-medium">
                          {i.name} ({i.unit})
                        </td>
                        <td className="py-1.5 font-mono-num">{fmt(i.stock)}</td>
                        <td className="py-1.5">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            dir="ltr"
                            value={countedStr}
                            onChange={e => setStCounts(p => ({ ...p, [i.id]: e.target.value }))}
                            className="w-24 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono-num dark:border-slate-700 dark:bg-slate-800"
                          />
                        </td>
                        <td
                          className={`py-1.5 font-mono-num font-bold ${
                            Math.abs(delta) < 1e-6
                              ? 'text-slate-400'
                              : delta > 0
                              ? 'text-emerald-700'
                              : 'text-red-600'
                          }`}
                        >
                          {delta > 0 ? '+' : ''}
                          {fmt(delta)}
                        </td>
                        <td className="py-1.5">
                          <input
                            type="text"
                            value={stReasons[i.id] || ''}
                            onChange={e => setStReasons(p => ({ ...p, [i.id]: e.target.value }))}
                            placeholder={Math.abs(delta) > 1e-6 ? 'مطلوب...' : '—'}
                            className="w-full rounded border border-slate-200 bg-slate-50 px-2 py-0.5 dark:border-slate-700 dark:bg-slate-800"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Edit Item Modal */}
      {editItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onClick={e => {
            if (e.target === e.currentTarget) setEditItem(null);
          }}
        >
          <div className="w-full max-w-sm rounded-lg border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">تعديل صنف مخزني</h3>
            <form onSubmit={handleSaveEdit} className="mt-3 space-y-2.5 text-xs">
              <div>
                <label className="mb-1 block font-semibold">اسم الصنف</label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={e => setEditName(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">الحد الأدنى للتنبيه</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  dir="ltr"
                  value={editMinStock}
                  onChange={e => setEditMinStock(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono-num dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div className="flex justify-end gap-2 pt-1.5">
                <button
                  type="button"
                  onClick={() => setEditItem(null)}
                  className="rounded-lg border border-slate-200 px-3.5 py-1.5 font-semibold dark:border-slate-700"
                >
                  إلغاء
                </button>
                <button type="submit" className="rounded-lg bg-blue-700 px-3.5 py-1.5 font-semibold text-white">
                  حفظ
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Invoice Image Modal (safeImg enforced) */}
      {invoiceModalSrc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4"
          onClick={e => {
            if (e.target === e.currentTarget) setInvoiceModalSrc('');
          }}
        >
          <div className="w-full max-w-xl rounded-lg bg-white p-3.5 dark:bg-slate-900">
            <div className="mb-2.5 flex items-center justify-between">
              <p className="text-xs font-bold">{invoiceModalTitle}</p>
              <button type="button" onClick={() => setInvoiceModalSrc('')} className="p-1">
                <X className="h-4 w-4" />
              </button>
            </div>
            <img src={safeImg(invoiceModalSrc)} alt={invoiceModalTitle} className="max-h-[75vh] w-full rounded object-contain" />
          </div>
        </div>
      )}
    </div>
  );
};
