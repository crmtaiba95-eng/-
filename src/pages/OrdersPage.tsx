import React, { useEffect, useMemo, useState } from 'react';
import { Check, FileSpreadsheet, Printer, Search, Trash2, XCircle } from 'lucide-react';
import { useERP } from '../context/ERPContext';
import type { ApprovalStatus, PurchaseOrder } from '../types/erp';
import { currencyLabel, fmt, getReceivedQuantity, totals } from '../lib/utils';
import { printPurchaseOrderDocument } from '../lib/print';

export const OrdersPage: React.FC = () => {
  const {
    db,
    mutateDb,
    navigate,
    getImage,
    askConfirm,
    askText,
    toast,
    navFilterOverride,
    clearNavFilterOverride
  } = useERP();

  const [search, setSearch] = useState('');

  useEffect(() => {
    if (navFilterOverride?.page === 'orders') {
      setSearch(navFilterOverride.query);
      clearNavFilterOverride();
    }
  }, [navFilterOverride, clearNavFilterOverride]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (db.purchaseOrders || []).filter(p => {
      if (!q) return true;
      return `${p.poNumber} ${p.supplier} ${p.rfq} ${p.quoteNo}`.toLowerCase().includes(q);
    });
  }, [db.purchaseOrders, search]);

  const handleApproval = async (po: PurchaseOrder, decision: ApprovalStatus) => {
    let note = '';
    if (decision === 'مرفوض') {
      const reason = await askText(`أدخل سبب رفض أمر الشراء ${po.poNumber} (اختياري):`, {
        title: 'رفض أمر الشراء',
        okText: 'تأكيد الرفض',
        danger: true,
        input: { type: 'text', placeholder: 'سبب الرفض...' }
      });
      if (reason === null) return;
      note = reason.trim();
    }

    const ok = await mutateDb(
      'setPOApproval',
      draft => {
        const target = (draft.purchaseOrders || []).find(p => p.id === po.id);
        if (!target) return;
        target.approvalStatus = decision;
        target.approvalHistory = [
          ...(target.approvalHistory || []),
          {
            status: decision,
            at: new Date().toISOString(),
            by: draft.settings?.operatorName || 'المسؤول',
            ...(note ? { note } : {})
          }
        ];
      },
      {
        action: decision === 'معتمد' ? 'اعتماد' : 'رفض',
        entity: 'أمر شراء',
        ref: po.poNumber,
        detail: note || po.supplier
      }
    );
    if (ok) toast(decision === 'معتمد' ? `تم اعتماد أمر الشراء ${po.poNumber}.` : 'تم رفض أمر الشراء.');
  };

  const handlePrintPO = async (po: PurchaseOrder) => {
    const resolved: Record<string, string> = {};
    for (const it of po.items || []) {
      if (it.imageId) {
        resolved[it.imageId] = await getImage(it.imageId, it.image);
      }
    }
    printPurchaseOrderDocument(po, db.settings, resolved);
  };

  const handleDeletePO = async (po: PurchaseOrder) => {
    const hasInvoices = (db.purchaseInvoices || []).some(i => i.poId === po.id && !i.cancelledAt);
    const hasReceipts = (db.inventoryMovements || []).some(m => m.poId === po.id);
    if (hasInvoices || hasReceipts) {
      toast('لا يمكن حذف أمر شراء مرتبط بفواتير فعّالة أو حركات استلام مخزنية.');
      return;
    }

    const ok = await askConfirm(`هل تريد حذف أمر الشراء ${po.poNumber}؟`, {
      title: 'حذف أمر شراء',
      okText: 'حذف',
      danger: true
    });
    if (!ok) return;

    await mutateDb(
      'deletePO',
      draft => {
        draft.purchaseOrders = (draft.purchaseOrders || []).filter(p => p.id !== po.id);
      },
      { action: 'حذف', entity: 'أمر شراء', ref: po.poNumber, detail: po.supplier }
    );
    toast('تم حذف أمر الشراء.');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">أوامر الشراء الرسمية (PO)</h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            اعتماد أوامر الشراء، متابعة كميات الاستلام، وطباعة النسخ الرسمية للموردين
          </p>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="بحث برقم PO أو المورد أو مرجع RFQ..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-3 pr-9 text-xs outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white py-14 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
          لا توجد أوامر شراء مصدرة بعد. يمكنك إصدار أمر شراء من صفحة مقارنة الأسعار أو الأرشيف.
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map(po => {
            const t = po.totals?.total ?? totals(po.items || [], po.discount, po.tax).total;
            const totalQty = (po.items || []).reduce((s, it) => s + (Number(it.qty) || 0), 0);
            const receivedQty = (po.items || []).reduce((s, _, idx) => s + getReceivedQuantity(db, po, idx), 0);

            return (
              <div
                key={po.id}
                className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono-num font-bold text-blue-700 dark:text-blue-400">{po.poNumber}</span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span className="font-bold text-slate-900 dark:text-slate-100">{po.supplier}</span>
                      {po.rfq && (
                        <>
                          <span className="text-slate-300 dark:text-slate-700">·</span>
                          <span className="font-mono-num text-slate-500 dark:text-slate-400">{po.rfq}</span>
                        </>
                      )}
                    </div>
                    <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                      التاريخ: <span className="font-mono-num">{po.date}</span> · الاستلام المتوقع:{' '}
                      <span className="font-mono-num">{po.expectedDate || '—'}</span> · التوريد:{' '}
                      <strong className="text-slate-800 dark:text-slate-200">{po.status}</strong> (
                      <span className="font-mono-num">
                        {fmt(receivedQty)} / {fmt(totalQty)}
                      </span>
                      ) · الاعتماد:{' '}
                      <strong
                        className={
                          po.approvalStatus === 'معتمد'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : po.approvalStatus === 'مرفوض'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }
                      >
                        {po.approvalStatus}
                      </strong>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="ml-2 font-mono-num text-sm font-bold text-slate-900 dark:text-slate-100">
                      {fmt(t)} {currencyLabel(po.currency)}
                    </span>

                    {po.approvalStatus === 'بانتظار الاعتماد' && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleApproval(po, 'معتمد')}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 font-semibold text-white hover:bg-emerald-800"
                        >
                          <Check className="h-3.5 w-3.5" />
                          اعتماد
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleApproval(po, 'مرفوض')}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 font-semibold text-red-700 hover:bg-red-100 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-400"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          رفض
                        </button>
                      </>
                    )}

                    {po.approvalStatus === 'معتمد' && (
                      <button
                        type="button"
                        onClick={() => navigate('invoices', { searchQuery: po.poNumber })}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5" />
                        + تسجيل فاتورة
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => void handlePrintPO(po)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      طباعة PO
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleDeletePO(po)}
                      aria-label="حذف أمر الشراء"
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
