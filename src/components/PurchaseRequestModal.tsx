import React, { useEffect, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { useERP } from '../context/ERPContext';
import type { PurchaseRequest, RequestLineItem, RequestStatus } from '../types/erp';
import { getLocalDateStr, getNextRequestRFQ, resolveCatalogForLine, uid } from '../lib/utils';

function formatItemsText(items: RequestLineItem[]): string {
  return (items || [])
    .map(i => `${i.desc} | ${i.qty} | ${i.unit}${i.catalogId ? ' | ' + i.catalogId : ''}`)
    .join('\n');
}

function parseItemsText(text: string): RequestLineItem[] {
  return text
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean)
    .map(line => {
      const parts = line.split('|').map(x => x.trim());
      return {
        desc: parts[0] || '',
        qty: Math.max(0.01, Number(parts[1]) || 1),
        unit: parts[2] || 'قطعة',
        ...(parts[3] ? { catalogId: parts[3] } : {})
      };
    })
    .filter(i => i.desc);
}

export const PurchaseRequestModal: React.FC = () => {
  const { db, mutateDb, requestModalOpen, editingRequestId, closeRequestModal, toast } = useERP();

  const existingReq = editingRequestId
    ? (db.requests || []).find(r => r.id === editingRequestId) || null
    : null;

  const [rfq, setRfq] = useState('');
  const [dept, setDept] = useState('');
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<'عاجل' | 'متوسط' | 'عادي'>('عاجل');
  const [dueDate, setDueDate] = useState(getLocalDateStr());
  const [status, setStatus] = useState<RequestStatus>('مفتوح');
  const [itemsText, setItemsText] = useState('');
  const [notes, setNotes] = useState('');
  const [selectedCatalogId, setSelectedCatalogId] = useState('');

  useEffect(() => {
    if (!requestModalOpen) return;
    if (existingReq) {
      setRfq(existingReq.rfq);
      setDept(existingReq.dept || '');
      setTitle(existingReq.title || '');
      setPriority(existingReq.priority || 'عادي');
      setDueDate(existingReq.dueDate || getLocalDateStr());
      setStatus(existingReq.status || 'مفتوح');
      setItemsText(formatItemsText(existingReq.items || []));
      setNotes(existingReq.notes || '');
    } else {
      setRfq(getNextRequestRFQ(db));
      setDept('');
      setTitle('');
      setPriority('عاجل');
      setDueDate(getLocalDateStr());
      setStatus('مفتوح');
      setItemsText('');
      setNotes('');
    }
    setSelectedCatalogId('');
  }, [requestModalOpen, existingReq, db]);

  useEffect(() => {
    if (!requestModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRequestModal();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [requestModalOpen, closeRequestModal]);

  if (!requestModalOpen) return null;

  const activeCatalog = (db.catalog || []).filter(c => c.active !== false);

  const handleAppendCatalogItem = () => {
    if (!selectedCatalogId) return;
    const cat = (db.catalog || []).find(c => c.id === selectedCatalogId);
    if (!cat) return;
    const line = `${cat.name} | 1 | ${cat.unit} | ${cat.id}`;
    setItemsText(prev => (prev.trim() ? `${prev.trim()}\n${line}` : line));
    setSelectedCatalogId('');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanRfq = rfq.trim();
    const cleanTitle = title.trim();
    if (!cleanRfq || !cleanTitle) {
      toast('أدخل مرجع RFQ وعنوان الطلب.');
      return;
    }

    const parsedItems = parseItemsText(itemsText);
    if (!parsedItems.length) {
      toast('أضف بنداً واحداً على الأقل للطلب.');
      return;
    }

    // Check duplicate RFQ
    if ((db.requests || []).some(r => r.rfq === cleanRfq && r.id !== editingRequestId)) {
      toast(`مرجع RFQ «${cleanRfq}» مستخدم في طلب آخر.`);
      return;
    }

    if (existingReq) {
      const hasAwarded = (db.quotes || []).some(q => q.rfq === existingReq.rfq && q.awarded);
      const hasPO = (db.purchaseOrders || []).some(p => p.rfq === existingReq.rfq);
      if (hasAwarded || hasPO) {
        toast('لا يمكن تعديل طلب مرتبط بعرض مرّسى أو أمر شراء.');
        return;
      }
    }

    const linkedItems = parsedItems.map(it => {
      const cat = resolveCatalogForLine(db, it);
      return cat ? { ...it, catalogId: cat.id } : it;
    });

    const itemsChanged =
      !existingReq ||
      JSON.stringify(existingReq.items || []) !== JSON.stringify(linkedItems);

    const reqObj: PurchaseRequest = {
      id: existingReq ? existingReq.id : uid('REQ'),
      rfq: cleanRfq,
      dept: dept.trim() || 'عام',
      title: cleanTitle,
      priority,
      dueDate: dueDate || getLocalDateStr(),
      status: existingReq && status === 'تمت الترسية' ? existingReq.status : status,
      origin: existingReq?.origin,
      approvalStatus: existingReq
        ? itemsChanged
          ? 'بانتظار الاعتماد'
          : existingReq.approvalStatus
        : 'بانتظار الاعتماد',
      approvalHistory: existingReq?.approvalHistory || [],
      items: linkedItems,
      notes: notes.trim()
    };

    const ok = await mutateDb(
      existingReq ? 'updateRequest' : 'createRequest',
      draft => {
        if (existingReq) {
          draft.requests = (draft.requests || []).map(r => (r.id === existingReq.id ? reqObj : r));
        } else {
          draft.requests = [reqObj, ...(draft.requests || [])];
        }
      },
      {
        action: existingReq ? 'تعديل' : 'إنشاء',
        entity: 'طلب شراء',
        ref: cleanRfq,
        detail: cleanTitle
      }
    );

    if (ok) {
      toast(existingReq ? 'تم تحديث طلب الشراء.' : 'تم إنشاء طلب الشراء بنجاح.');
      closeRequestModal();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]"
      onClick={e => {
        if (e.target === e.currentTarget) closeRequestModal();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="prModalTitle"
        className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <h3 id="prModalTitle" className="text-base font-bold text-slate-900 dark:text-slate-100">
            {existingReq ? `تعديل طلب الشراء (${existingReq.rfq})` : 'طلب شراء جديد (PR / RFQ)'}
          </h3>
          <button
            type="button"
            onClick={closeRequestModal}
            aria-label="إغلاق"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4 p-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                مرجع RFQ
              </label>
              <input
                type="text"
                value={rfq}
                onChange={e => setRfq(e.target.value)}
                dir="ltr"
                required
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-sm outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                القسم الطالب
              </label>
              <input
                type="text"
                value={dept}
                onChange={e => setDept(e.target.value)}
                placeholder="الصيانة / الإنتاج / تقنية المعلومات"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              عنوان الطلب
            </label>
            <input
              type="text"
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder="مثال: قطع غيار خطوط التعبئة أو مستلزمات مكتبية"
              required
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                الأولوية
              </label>
              <select
                value={priority}
                onChange={e => setPriority(e.target.value as 'عاجل' | 'متوسط' | 'عادي')}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="عاجل">عاجل</option>
                <option value="متوسط">متوسط</option>
                <option value="عادي">عادي</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                تاريخ الاحتياج
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={e => setDueDate(e.target.value)}
                dir="ltr"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-sm outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                الحالة
              </label>
              <select
                value={status}
                onChange={e => setStatus(e.target.value as RequestStatus)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="مفتوح">مفتوح</option>
                <option value="قيد التسعير">قيد التسعير</option>
                {existingReq?.status === 'تمت الترسية' && <option value="تمت الترسية">تمت الترسية</option>}
              </select>
            </div>
          </div>

          {activeCatalog.length > 0 && (
            <div className="flex flex-wrap items-end gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/50">
              <div className="min-w-[200px] flex-1">
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  إضافة سريعة من دليل الأصناف (SKU)
                </label>
                <select
                  value={selectedCatalogId}
                  onChange={e => setSelectedCatalogId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  <option value="">اختر صنفاً من الدليل...</option>
                  {activeCatalog.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.sku} — {c.name} ({c.unit})
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={handleAppendCatalogItem}
                disabled={!selectedCatalogId}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-40 dark:bg-slate-700 dark:hover:bg-slate-600"
              >
                <Plus className="h-3.5 w-3.5" />
                إدراج بند
              </button>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              الأصناف المطلوبة (صنف واحد بكل سطر: الوصف | الكمية | الوحدة)
            </label>
            <textarea
              rows={5}
              value={itemsText}
              onChange={e => setItemsText(e.target.value)}
              placeholder={'حساس حرارة صناعي | 4 | قطعة\nكابل تحكم معزول | 50 | متر'}
              required
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm leading-relaxed outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              ملاحظات إضافية
            </label>
            <input
              type="text"
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="مواصفات فنية أو تعليمات استلام..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={closeRequestModal}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              إلغاء
            </button>
            <button
              type="submit"
              className="rounded-lg bg-blue-700 px-5 py-2 text-xs font-semibold text-white hover:bg-blue-800"
            >
              {existingReq ? 'حفظ التعديلات' : 'حفظ طلب الشراء'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
