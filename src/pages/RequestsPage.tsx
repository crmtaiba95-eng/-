import React, { useEffect, useMemo, useState } from 'react';
import { Check, Edit3, FilePlus2, GitCompareArrows, Plus, Search, Trash2, XCircle } from 'lucide-react';
import { useERP } from '../context/ERPContext';
import type { ApprovalStatus, PurchaseRequest } from '../types/erp';

export const RequestsPage: React.FC = () => {
  const {
    db,
    mutateDb,
    navigate,
    openRequestModal,
    askConfirm,
    askText,
    toast,
    navFilterOverride,
    clearNavFilterOverride
  } = useERP();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [approvalFilter, setApprovalFilter] = useState('');

  useEffect(() => {
    if (navFilterOverride?.page === 'requests') {
      setSearch(navFilterOverride.query);
      clearNavFilterOverride();
    }
  }, [navFilterOverride, clearNavFilterOverride]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (db.requests || []).filter(r => {
      if (statusFilter && r.status !== statusFilter) return false;
      if (approvalFilter && r.approvalStatus !== approvalFilter) return false;
      if (!q) return true;
      const itemsText = (r.items || []).map(i => i.desc).join(' ');
      return `${r.rfq} ${r.title} ${r.dept} ${itemsText}`.toLowerCase().includes(q);
    });
  }, [approvalFilter, db.requests, search, statusFilter]);

  const handleApproval = async (req: PurchaseRequest, decision: ApprovalStatus) => {
    let note = '';
    if (decision === 'مرفوض') {
      const reason = await askText(`أدخل سبب رفض طلب الشراء ${req.rfq} (اختياري):`, {
        title: 'رفض طلب الشراء',
        okText: 'تأكيد الرفض',
        danger: true,
        input: { type: 'text', placeholder: 'سبب الرفض...' }
      });
      if (reason === null) return;
      note = reason.trim();
    }

    const ok = await mutateDb(
      'setRequestApproval',
      draft => {
        const target = (draft.requests || []).find(r => r.id === req.id);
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
        entity: 'طلب شراء',
        ref: req.rfq,
        detail: note || req.title
      }
    );
    if (ok) toast(decision === 'معتمد' ? 'تم اعتماد طلب الشراء.' : 'تم رفض طلب الشراء.');
  };

  const handleDelete = async (req: PurchaseRequest) => {
    const linkedPO = (db.purchaseOrders || []).some(p => p.rfq === req.rfq);
    if (linkedPO) {
      toast('لا يمكن حذف طلب شراء مرتبط بأمر شراء صادر.');
      return;
    }
    const linkedQuotes = (db.quotes || []).filter(q => q.rfq === req.rfq).length;
    const msg =
      linkedQuotes > 0
        ? `طلب الشراء ${req.rfq} مرتبط بـ ${linkedQuotes} عروض أسعار. هل تريد حذفه؟`
        : `هل تريد حذف طلب الشراء ${req.rfq}؟`;
    const ok = await askConfirm(msg, { title: 'حذف طلب شراء', okText: 'حذف', danger: true });
    if (!ok) return;

    await mutateDb(
      'deleteRequest',
      draft => {
        draft.requests = (draft.requests || []).filter(r => r.id !== req.id);
      },
      { action: 'حذف', entity: 'طلب شراء', ref: req.rfq, detail: req.title }
    );
    toast('تم حذف طلب الشراء.');
  };

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">طلبات الشراء (PR / RFQ)</h1>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            إصدار طلبات الاحتياج، اعتماد الإدارة، وإحالتها لطلبات عروض أسعار
          </p>
        </div>
        <button
          type="button"
          onClick={() => openRequestModal(null)}
          className="inline-flex items-center gap-1 rounded-md bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
        >
          <Plus className="h-3.5 w-3.5" />
          طلب شراء جديد
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="بحث برقم RFQ أو العنوان أو القسم أو الصنف..."
            className="w-full rounded-md border border-slate-200 bg-slate-50 py-1.5 pl-3 pr-8 text-xs outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>
        <select
          value={statusFilter}
          onChange={e => setStatusFilter(e.target.value)}
          className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
        >
          <option value="">كل حالات التنفيذ</option>
          <option value="مفتوح">مفتوح</option>
          <option value="قيد التسعير">قيد التسعير</option>
          <option value="تمت الترسية">تمت الترسية</option>
        </select>
        <select
          value={approvalFilter}
          onChange={e => setApprovalFilter(e.target.value)}
          className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
        >
          <option value="">كل حالات الاعتماد</option>
          <option value="بانتظار الاعتماد">بانتظار الاعتماد</option>
          <option value="معتمد">معتمد</option>
          <option value="مرفوض">مرفوض</option>
        </select>
      </div>

      {/* Table / Cards */}
      {filtered.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-6 text-center dark:border-slate-700 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">لا توجد طلبات شراء مطابقة</p>
          <button
            type="button"
            onClick={() => openRequestModal(null)}
            className="mt-3 inline-flex items-center gap-1 rounded-md bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
          >
            <Plus className="h-3.5 w-3.5" />
            إنشاء أول طلب شراء
          </button>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map(r => {
            const quotesCount = (db.quotes || []).filter(q => q.rfq === r.rfq).length;
            const lockedEdit =
              (db.quotes || []).some(q => q.rfq === r.rfq && q.awarded) ||
              (db.purchaseOrders || []).some(p => p.rfq === r.rfq);

            return (
              <div
                key={r.id}
                className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="font-mono-num font-bold text-blue-700 dark:text-blue-400">{r.rfq}</span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span className="font-semibold text-slate-700 dark:text-slate-300">{r.dept}</span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span
                        className={`font-semibold ${
                          r.priority === 'عاجل'
                            ? 'text-red-600 dark:text-red-400'
                            : r.priority === 'متوسط'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {r.priority}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        الاحتياج: <span className="font-mono-num">{r.dueDate || '—'}</span>
                      </span>
                    </div>

                    <h3 className="mt-1 text-xs font-bold text-slate-900 dark:text-slate-100">{r.title}</h3>

                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <span>
                        الحالة:{' '}
                        <strong
                          className={
                            r.status === 'تمت الترسية'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-800 dark:text-slate-200'
                          }
                        >
                          {r.status}
                        </strong>
                      </span>
                      <span>
                        الاعتماد:{' '}
                        <strong
                          className={
                            r.approvalStatus === 'معتمد'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : r.approvalStatus === 'مرفوض'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }
                        >
                          {r.approvalStatus}
                        </strong>
                      </span>
                      <span>
                        العروض: <strong className="font-mono-num">{quotesCount}</strong>
                      </span>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    {r.approvalStatus === 'بانتظار الاعتماد' && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleApproval(r, 'معتمد')}
                          className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-2 py-1 font-semibold text-white hover:bg-emerald-800 whitespace-nowrap shrink-0"
                        >
                          <Check className="h-3 w-3" />
                          اعتماد
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleApproval(r, 'مرفوض')}
                          className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1 font-semibold text-red-700 hover:bg-red-100 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-400 whitespace-nowrap shrink-0"
                        >
                          <XCircle className="h-3 w-3" />
                          رفض
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => navigate('quote', { quoteId: null, quotePrefill: { rfq: r.rfq } })}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0"
                    >
                      <FilePlus2 className="h-3 w-3" />
                      عرض سعر
                    </button>

                    <button
                      type="button"
                      onClick={() => navigate('compare', { compareRfq: r.rfq })}
                      className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-1 font-semibold text-blue-700 hover:bg-blue-100 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-400 whitespace-nowrap shrink-0"
                    >
                      <GitCompareArrows className="h-3 w-3" />
                      مقارنة ({quotesCount})
                    </button>

                    {!lockedEdit && (
                      <button
                        type="button"
                        onClick={() => openRequestModal(r.id)}
                        aria-label="تعديل الطلب"
                        className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => void handleDelete(r)}
                      aria-label="حذف الطلب"
                      className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Line Items Summary */}
                <div className="mt-2 overflow-x-auto border-t border-slate-100 pt-2 dark:border-slate-800">
                  <table className="w-full text-right text-[11px]">
                    <thead>
                      <tr className="text-slate-400">
                        <th className="pb-1 font-medium">الصنف / الوصف</th>
                        <th className="w-20 pb-1 font-medium">الكمية</th>
                        <th className="w-20 pb-1 font-medium">الوحدة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {(r.items || []).map((it, idx) => (
                        <tr key={idx}>
                          <td className="py-1 text-slate-800 dark:text-slate-200">{it.desc}</td>
                          <td className="py-1 font-mono-num text-slate-700 dark:text-slate-300">{it.qty}</td>
                          <td className="py-1 text-slate-500 dark:text-slate-400">{it.unit}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
