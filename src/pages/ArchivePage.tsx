import React, { useEffect, useMemo, useState } from 'react';
import { Download, Edit3, Printer, Receipt, Search, Trash2, Upload } from 'lucide-react';
import { useERP } from '../context/ERPContext';
import type { Quote } from '../types/erp';
import { currencyLabel, fmt, isQuoteExpired, totals } from '../lib/utils';
import { printQuoteDocument } from '../lib/print';

export const ArchivePage: React.FC = () => {
  const {
    db,
    mutateDb,
    navigate,
    getImage,
    exportEncryptedBackup,
    importEncryptedBackup,
    askConfirm,
    toast,
    navFilterOverride,
    clearNavFilterOverride
  } = useERP();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'awarded' | 'pending'>('all');

  useEffect(() => {
    if (navFilterOverride?.page === 'archive') {
      setSearch(navFilterOverride.query);
      clearNavFilterOverride();
    }
  }, [clearNavFilterOverride, navFilterOverride]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (db.quotes || []).filter(item => {
      if (statusFilter === 'awarded' && !item.awarded) return false;
      if (statusFilter === 'pending' && item.awarded) return false;
      if (!q) return true;
      return `${item.no} ${item.rfq} ${item.supplier} ${item.notes}`.toLowerCase().includes(q);
    });
  }, [db.quotes, search, statusFilter]);

  const handlePrint = async (q: Quote) => {
    const resolved: Record<string, string> = {};
    for (const it of q.items || []) {
      if (it.imageId) {
        resolved[it.imageId] = await getImage(it.imageId, it.image);
      }
    }
    printQuoteDocument(q, db.settings, resolved);
  };

  const handleDelete = async (q: Quote) => {
    const linkedPO = (db.purchaseOrders || []).find(p => p.quoteId === q.id);
    if (linkedPO) {
      toast(`لا يمكن حذف عرض مرتبط بأمر الشراء ${linkedPO.poNumber}.`);
      return;
    }

    const ok = await askConfirm(`حذف عرض السعر ${q.no} (${q.supplier})؟`, {
      title: 'حذف عرض سعر',
      okText: 'حذف',
      danger: true
    });
    if (!ok) return;

    await mutateDb(
      'deleteQuote',
      draft => {
        draft.quotes = (draft.quotes || []).filter(x => x.id !== q.id);
      },
      { action: 'حذف', entity: 'عرض سعر', ref: q.no, detail: q.supplier }
    );
    toast('تم حذف عرض السعر.');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">أرشيف عروض الأسعار والنسخ الاحتياطي</h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            استعراض وطباعة جميع العروض وتصدير أو استيراد النسخ الاحتياطية المشفرة
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => void exportEncryptedBackup()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Download className="h-3.5 w-3.5" />
            تصدير نسخة مشفرة
          </button>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 font-semibold text-white hover:bg-slate-800 dark:bg-slate-700">
            <Upload className="h-3.5 w-3.5" />
            استيراد نسخة احتياطية
            <input
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={e => {
                const file = e.target.files?.[0];
                if (file) void importEncryptedBackup(file);
                e.target.value = '';
              }}
            />
          </label>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-3.5 text-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="بحث برقم العرض أو المورد أو RFQ..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-3 pr-9 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-800"
          />
        </div>
        <select
          value={statusFilter}
          onChange={e => setStatusFilter(e.target.value as 'all' | 'awarded' | 'pending')}
          className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 outline-none dark:border-slate-700 dark:bg-slate-800"
        >
          <option value="all">جميع العروض ({db.quotes.length})</option>
          <option value="awarded">مرّساة فقط</option>
          <option value="pending">غير مرّساة</option>
        </select>
      </div>

      {/* List */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white py-14 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900">
          لا توجد عروض مطابقة في الأرشيف.
        </div>
      ) : (
        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
          {filtered.map(q => {
            const t = q.totals?.total ?? totals(q.items || [], q.discount, q.tax).total;
            const expired = !q.awarded && isQuoteExpired(q);
            const po = (db.purchaseOrders || []).find(p => p.quoteId === q.id);

            return (
              <div key={q.id} className="flex flex-wrap items-center justify-between gap-4 p-4 text-xs">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-num font-bold text-blue-700 dark:text-blue-400">{q.no}</span>
                    <span className="text-slate-300 dark:text-slate-700">·</span>
                    <span className="font-bold text-slate-900 dark:text-slate-100">{q.supplier}</span>
                    {q.rfq && (
                      <>
                        <span className="text-slate-300 dark:text-slate-700">·</span>
                        <span className="font-mono-num text-slate-500">{q.rfq}</span>
                      </>
                    )}
                    {q.awarded && (
                      <>
                        <span className="text-slate-300 dark:text-slate-700">·</span>
                        <span className="font-bold text-emerald-700 dark:text-emerald-400">مرّسى</span>
                      </>
                    )}
                    {expired && (
                      <>
                        <span className="text-slate-300 dark:text-slate-700">·</span>
                        <span className="font-semibold text-red-600 dark:text-red-400">منتهي الصلاحية</span>
                      </>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    التاريخ: <span className="font-mono-num">{q.date}</span> · البنود:{' '}
                    <span className="font-mono-num">{q.items?.length || 0}</span>
                    {po && (
                      <>
                        {' · '}أمر شراء: <strong className="font-mono-num">{po.poNumber}</strong>
                      </>
                    )}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="ml-2 font-mono-num text-sm font-bold text-slate-900 dark:text-slate-100">
                    {fmt(t)} {currencyLabel(q.currency)}
                  </span>

                  <button
                    type="button"
                    onClick={() => navigate('quote', { quoteId: q.id })}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold hover:bg-slate-50 dark:border-slate-700"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    فتح / تعديل
                  </button>

                  {po ? (
                    <button
                      type="button"
                      onClick={() => navigate('orders', { searchQuery: po.poNumber })}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 font-semibold text-white"
                    >
                      <Receipt className="h-3.5 w-3.5" />
                      {po.poNumber}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => navigate('compare', { compareRfq: q.rfq || '' })}
                      className="inline-flex items-center gap-1 rounded-lg bg-blue-700 px-2.5 py-1.5 font-semibold text-white hover:bg-blue-800"
                    >
                      مقارنة وترسية
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void handlePrint(q)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold hover:bg-slate-50 dark:border-slate-700"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    PDF
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleDelete(q)}
                    aria-label="حذف العرض"
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
