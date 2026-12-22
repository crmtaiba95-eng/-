import React, { useEffect, useMemo, useState } from 'react';
import { Download, Edit3, History, Link2, Plus, Search, Trash2, X } from 'lucide-react';
import { useERP } from '../context/ERPContext';
import type { CatalogItem } from '../types/erp';
import {
  currencyLabel,
  downloadCSV,
  fmt,
  normalizedText,
  uid
} from '../lib/utils';
import { collectUnlinkedLines } from '../lib/storage';

export const CatalogPage: React.FC = () => {
  const { db, mutateDb, askConfirm, toast, navFilterOverride, clearNavFilterOverride } = useERP();

  const [search, setSearch] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [historyItem, setHistoryItem] = useState<CatalogItem | null>(null);

  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [unit, setUnit] = useState('قطعة');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (navFilterOverride?.page === 'catalog') {
      setSearch(navFilterOverride.query);
      clearNavFilterOverride();
    }
  }, [clearNavFilterOverride, navFilterOverride]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModalOpen(false);
        setHistoryItem(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const nextSku = useMemo(() => {
    let max = 0;
    for (const c of db.catalog || []) {
      const m = /^ITM-(\d+)$/i.exec(c.sku || '');
      if (m) max = Math.max(max, Number(m[1]));
    }
    return 'ITM-' + String(max + 1).padStart(4, '0');
  }, [db.catalog]);

  const unlinkedLines = useMemo(() => collectUnlinkedLines(db), [db]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (db.catalog || []).filter(c => {
      if (!showInactive && c.active === false) return false;
      if (!q) return true;
      return `${c.sku} ${c.name} ${c.category} ${c.unit}`.toLowerCase().includes(q);
    });
  }, [db.catalog, search, showInactive]);

  const openModal = (item?: CatalogItem) => {
    if (item) {
      setEditingId(item.id);
      setSku(item.sku);
      setName(item.name);
      setCategory(item.category);
      setUnit(item.unit);
      setNotes(item.notes);
    } else {
      setEditingId(null);
      setSku(nextSku);
      setName('');
      setCategory('');
      setUnit('قطعة');
      setNotes('');
    }
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !sku.trim()) {
      toast('أدخل رمز SKU واسم الصنف.');
      return;
    }

    if (editingId) {
      const existing = (db.catalog || []).find(c => c.id === editingId);
      const hasStockOrMov =
        (db.inventoryItems || []).some(i => i.catalogId === editingId && i.stock > 0) ||
        (db.inventoryMovements || []).some(m => m.catalogId === editingId);
      if (existing && hasStockOrMov && normalizedText(existing.unit) !== normalizedText(unit)) {
        toast('لا يمكن تغيير وحدة القياس لصنف لديه رصيد أو حركات مخزنية مسجلة.');
        return;
      }
    }

    const ok = await mutateDb(
      editingId ? 'updateCatalogItem' : 'createCatalogItem',
      draft => {
        if (editingId) {
          draft.catalog = (draft.catalog || []).map(c =>
            c.id === editingId
              ? { ...c, sku: sku.trim(), name: name.trim(), category: category.trim(), unit: unit.trim() || 'قطعة', notes: notes.trim() }
              : c
          );
        } else {
          draft.catalog = [
            {
              id: uid('CAT'),
              sku: sku.trim(),
              name: name.trim(),
              category: category.trim(),
              unit: unit.trim() || 'قطعة',
              notes: notes.trim(),
              aliases: [],
              active: true,
              createdAt: new Date().toISOString()
            },
            ...(draft.catalog || [])
          ];
        }
      },
      { action: editingId ? 'تعديل' : 'إضافة', entity: 'دليل الأصناف', ref: sku.trim(), detail: name.trim() }
    );

    if (ok) {
      toast(editingId ? 'تم تحديث الصنف.' : 'تمت إضافة الصنف للدليل.');
      setModalOpen(false);
    }
  };

  const handleDelete = async (c: CatalogItem) => {
    const inUse =
      (db.inventoryItems || []).some(i => i.catalogId === c.id) ||
      (db.quotes || []).some(q => q.items.some(it => it.catalogId === c.id)) ||
      (db.purchaseOrders || []).some(p => p.items.some(it => it.catalogId === c.id));

    if (inUse) {
      toast('الصنف مرتبط بسجلات قائمة؛ يمكنك تعطيله بدلاً من حذفه.');
      return;
    }

    const ok = await askConfirm(`حذف الصنف ${c.sku} (${c.name})؟`, {
      title: 'حذف من دليل الأصناف',
      okText: 'حذف',
      danger: true
    });
    if (!ok) return;

    await mutateDb(
      'deleteCatalogItem',
      draft => {
        draft.catalog = (draft.catalog || []).filter(x => x.id !== c.id);
      },
      { action: 'حذف', entity: 'دليل الأصناف', ref: c.sku, detail: c.name }
    );
    toast('تم حذف الصنف.');
  };

  const handleLinkToNewSku = async (desc: string, lineUnit: string) => {
    const ok = await mutateDb(
      'createAndLinkCatalog',
      draft => {
        const cat: CatalogItem = {
          id: uid('CAT'),
          sku: nextSku,
          name: desc,
          category: '',
          unit: lineUnit || 'قطعة',
          notes: '',
          aliases: [],
          active: true,
          createdAt: new Date().toISOString()
        };
        draft.catalog = [cat, ...(draft.catalog || [])];
        const key = normalizedText(desc) + '|' + normalizedText(lineUnit);
        const linkList = <T extends { catalogId?: string; desc?: string; unit?: string }>(arr: T[]) => {
          for (const it of arr || []) {
            if (!it.catalogId && normalizedText(it.desc) + '|' + normalizedText(it.unit) === key) {
              it.catalogId = cat.id;
            }
          }
        };
        (draft.requests || []).forEach(r => linkList(r.items));
        (draft.quotes || []).forEach(q => linkList(q.items));
        (draft.purchaseOrders || []).forEach(p => linkList(p.items));
      },
      { action: 'ربط', entity: 'دليل الأصناف', ref: nextSku, detail: desc }
    );
    if (ok) toast(`تم إنشاء ${nextSku} وربطه بالبنود المطابقة.`);
  };

  const priceHistory = useMemo(() => {
    if (!historyItem) return [];
    const rows: { date: string; doc: string; supplier: string; price: number; currency: string; type: string }[] = [];
    for (const q of db.quotes || []) {
      for (const it of q.items || []) {
        if (it.catalogId === historyItem.id) {
          rows.push({
            date: q.date,
            doc: q.no,
            supplier: q.supplier,
            price: it.price,
            currency: String(q.currency),
            type: 'عرض سعر'
          });
        }
      }
    }
    for (const po of db.purchaseOrders || []) {
      for (const it of po.items || []) {
        if (it.catalogId === historyItem.id) {
          rows.push({
            date: po.date,
            doc: po.poNumber,
            supplier: po.supplier,
            price: it.price,
            currency: String(po.currency),
            type: 'أمر شراء'
          });
        }
      }
    }
    return rows.sort((a, b) => b.date.localeCompare(a.date));
  }, [db.purchaseOrders, db.quotes, historyItem]);

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">دليل الأصناف الموحّد (SKU)</h1>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            ترميز المواد وتوحيد وحدات القياس وتتبع تاريخ الأسعار عبر الموردين
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() =>
              downloadCSV(
                ['SKU', 'الاسم', 'التصنيف', 'الوحدة', 'الحالة'],
                filtered.map(c => [c.sku, c.name, c.category, c.unit, c.active !== false ? 'نشط' : 'معطل']),
                'catalog.csv'
              )
            }
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Download className="h-3.5 w-3.5" />
            تصدير CSV
          </button>
          <button
            type="button"
            onClick={() => openModal()}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-blue-700 px-3 py-1.5 font-semibold text-white hover:bg-blue-800"
          >
            <Plus className="h-3.5 w-3.5" />
            صنف جديد
          </button>
        </div>
      </div>

      {unlinkedLines.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs dark:border-amber-900/50 dark:bg-amber-950/20">
          <p className="font-bold text-amber-900 dark:text-amber-300">
            بنود غير مربوطة بدليل الأصناف ({unlinkedLines.length})
          </p>
          <div className="mt-2 space-y-1.5">
            {unlinkedLines.slice(0, 6).map(u => (
              <div
                key={u.key}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5 dark:bg-slate-900"
              >
                <div>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{u.desc}</span>
                  <span className="mx-1.5 text-slate-400">·</span>
                  <span className="text-slate-500">{u.unit || 'قطعة'}</span>
                  <span className="mx-1.5 text-slate-400">·</span>
                  <span className="text-[11px] text-slate-400">{u.sources.slice(0, 3).join(', ')}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleLinkToNewSku(u.desc, u.unit)}
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-semibold text-blue-700 hover:underline dark:text-blue-400"
                >
                  <Link2 className="h-3.5 w-3.5" />
                  إنشاء SKU وربط الكل
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white p-2.5 text-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="بحث برمز SKU أو الاسم أو التصنيف..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-2.5 pr-8 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-800"
          />
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 text-slate-600 dark:text-slate-300">
          <input
            type="checkbox"
            checked={showInactive}
            onChange={e => setShowInactive(e.target.checked)}
          />
          إظهار الأصناف المعطلة
        </label>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white p-3.5 text-xs dark:border-slate-800 dark:bg-slate-900">
        {filtered.length === 0 ? (
          <p className="py-6 text-center text-slate-500">لا توجد أصناف مطابقة في الدليل.</p>
        ) : (
          <table className="w-full text-right">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800">
                <th className="w-28 pb-1.5">رمز SKU</th>
                <th className="pb-1.5">اسم الصنف</th>
                <th className="w-32 pb-1.5">التصنيف</th>
                <th className="w-24 pb-1.5">الوحدة</th>
                <th className="w-36 pb-1.5">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map(c => (
                <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                  <td className="py-1.5 font-mono-num font-bold text-blue-700 dark:text-blue-400">{c.sku}</td>
                  <td className="py-1.5 font-semibold text-slate-900 dark:text-slate-100">{c.name}</td>
                  <td className="py-1.5 text-slate-500">{c.category || '—'}</td>
                  <td className="py-1.5 text-slate-600 dark:text-slate-300">{c.unit}</td>
                  <td className="py-1.5">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setHistoryItem(c)}
                        title="تاريخ الأسعار"
                        className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-700 dark:hover:bg-slate-800"
                      >
                        <History className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openModal(c)}
                        title="تعديل"
                        className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(c)}
                        title="حذف"
                        className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Add/Edit Catalog Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onClick={e => {
            if (e.target === e.currentTarget) setModalOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
              <h3 className="text-xs font-bold">{editingId ? 'تعديل صنف الدليل' : 'صنف جديد في الدليل'}</h3>
              <button type="button" onClick={() => setModalOpen(false)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleSave} className="mt-3 space-y-2.5 text-xs">
              <div>
                <label className="mb-1 block font-semibold">رمز SKU</label>
                <input
                  type="text"
                  dir="ltr"
                  required
                  value={sku}
                  onChange={e => setSku(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono-num dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">اسم الصنف *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={e => setName(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block font-semibold">التصنيف</label>
                  <input
                    type="text"
                    value={category}
                    onChange={e => setCategory(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">الوحدة</label>
                  <input
                    type="text"
                    value={unit}
                    onChange={e => setUnit(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block font-semibold">ملاحظات</label>
                <input
                  type="text"
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div className="flex justify-end gap-2 pt-1.5">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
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

      {/* Price History Modal */}
      {historyItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onClick={e => {
            if (e.target === e.currentTarget) setHistoryItem(null);
          }}
        >
          <div className="w-full max-w-lg rounded-lg border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
              <h3 className="text-xs font-bold">
                سجل أسعار: {historyItem.sku} — {historyItem.name}
              </h3>
              <button type="button" onClick={() => setHistoryItem(null)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <div className="mt-3 max-h-80 overflow-y-auto text-xs">
              {priceHistory.length === 0 ? (
                <p className="py-5 text-center text-slate-500">لا توجد أسعار مسجلة لهذا الصنف بعد.</p>
              ) : (
                <table className="w-full text-right">
                  <thead>
                    <tr className="border-b text-[11px] text-slate-500 dark:border-slate-800">
                      <th className="pb-1.5">التاريخ</th>
                      <th className="pb-1.5">المستند</th>
                      <th className="pb-1.5">المورد</th>
                      <th className="pb-1.5">السعر</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {priceHistory.map((h, i) => (
                      <tr key={i}>
                        <td className="py-1.5 font-mono-num">{h.date}</td>
                        <td className="py-1.5 font-mono-num">
                          {h.type} · {h.doc}
                        </td>
                        <td className="py-1.5">{h.supplier}</td>
                        <td className="py-1.5 font-mono-num font-bold">
                          {fmt(h.price)} {currencyLabel(h.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
