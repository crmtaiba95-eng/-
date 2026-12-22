import React, { useEffect, useMemo, useState } from 'react';
import { Ban, CheckCircle2, Plus, Search } from 'lucide-react';
import { useERP } from '../context/ERPContext';
import type { SupplierInvoice, SupplierInvoiceLine } from '../types/erp';
import {
  currencyLabel,
  fmt,
  formatInvoiceMoney,
  getLocalDateStr,
  invoiceAmounts,
  r2,
  supplierInvoiceMatch,
  uid
} from '../lib/utils';

export const InvoicesPage: React.FC = () => {
  const { db, mutateDb, askText, toast, navFilterOverride, clearNavFilterOverride } = useERP();

  const [search, setSearch] = useState('');
  const [selectedPoId, setSelectedPoId] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(getLocalDateStr());
  const [taxAmount, setTaxAmount] = useState<number>(0);
  const [discountAmount, setDiscountAmount] = useState<number>(0);
  const [declaredTotal, setDeclaredTotal] = useState<string>('');
  const [notes, setNotes] = useState('');
  const [lineInputs, setLineInputs] = useState<{ qty: number; price: number }[]>([]);

  const approvedPOs = useMemo(
    () => (db.purchaseOrders || []).filter(p => p.approvalStatus === 'معتمد'),
    [db.purchaseOrders]
  );

  useEffect(() => {
    if (navFilterOverride?.page === 'invoices') {
      const q = navFilterOverride.query;
      const poMatch = approvedPOs.find(p => p.poNumber === q);
      if (poMatch) setSelectedPoId(poMatch.id);
      else setSearch(q);
      clearNavFilterOverride();
    }
  }, [approvedPOs, clearNavFilterOverride, navFilterOverride]);

  const selectedPO = useMemo(
    () => approvedPOs.find(p => p.id === selectedPoId) || null,
    [approvedPOs, selectedPoId]
  );

  const alreadyInvoicedByLine = useMemo(() => {
    const map: Record<number, number> = {};
    if (!selectedPO) return map;
    for (const inv of db.purchaseInvoices || []) {
      if (inv.poId !== selectedPO.id || inv.cancelledAt) continue;
      for (const row of inv.items || []) {
        map[row.lineIndex] = (map[row.lineIndex] || 0) + (Number(row.quantity) || 0);
      }
    }
    return map;
  }, [db.purchaseInvoices, selectedPO]);

  useEffect(() => {
    if (!selectedPO) {
      setLineInputs([]);
      return;
    }
    setLineInputs(
      (selectedPO.items || []).map((it, idx) => {
        const rem = Math.max(0, (Number(it.qty) || 0) - (alreadyInvoicedByLine[idx] || 0));
        return { qty: rem, price: Number(it.price) || 0 };
      })
    );
    setTaxAmount(0);
    setDiscountAmount(0);
    setDeclaredTotal('');
  }, [selectedPO]); // eslint-disable-line react-hooks/exhaustive-deps

  const computedPreview = useMemo(() => {
    if (!selectedPO) return 0;
    const sub = (selectedPO.items || []).reduce((sum, _, idx) => {
      const row = lineInputs[idx];
      if (!row || row.qty <= 0) return sum;
      return sum + r2(row.qty * row.price);
    }, 0);
    return r2(sub + (Number(taxAmount) || 0) - (Number(discountAmount) || 0));
  }, [discountAmount, lineInputs, selectedPO, taxAmount]);

  const handleSaveInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPO) {
      toast('اختر أمر شراء معتمد أولاً.');
      return;
    }
    const cleanNum = invoiceNumber.trim();
    if (!cleanNum) {
      toast('أدخل رقم فاتورة المورد.');
      return;
    }

    const duplicate = (db.purchaseInvoices || []).some(
      inv =>
        !inv.cancelledAt &&
        inv.supplierId === selectedPO.supplierId &&
        inv.invoiceNumber.trim().toLowerCase() === cleanNum.toLowerCase()
    );
    if (duplicate) {
      toast(`رقم الفاتورة «${cleanNum}» مسجل مسبقاً لنفس المورد.`);
      return;
    }

    const invoiceItems: SupplierInvoiceLine[] = [];
    (selectedPO.items || []).forEach((poIt, idx) => {
      const inp = lineInputs[idx];
      if (!inp || !(inp.qty > 0)) return;
      const prev = alreadyInvoicedByLine[idx] || 0;
      const remaining = Math.max(0, (Number(poIt.qty) || 0) - prev);
      if (inp.qty > remaining + 1e-6) {
        throw new Error(`الكمية المفوترة للبند «${poIt.desc}» تتجاوز الكمية المتبقية (${remaining}).`);
      }
      invoiceItems.push({
        lineIndex: idx,
        desc: poIt.desc,
        unit: poIt.unit,
        quantity: inp.qty,
        unitPrice: inp.price,
        lineTotal: r2(inp.qty * inp.price),
        poUnitPrice: Number(poIt.price) || 0,
        previouslyInvoiced: prev
      });
    });

    if (!invoiceItems.length) {
      toast('أدخل كمية أكبر من صفر لبند واحد على الأقل.');
      return;
    }

    const declaredNum = declaredTotal.trim() === '' ? computedPreview : Number(declaredTotal);
    const invObj: SupplierInvoice = {
      id: uid('INV'),
      invoiceNumber: cleanNum,
      invoiceDate: invoiceDate || getLocalDateStr(),
      supplierId: selectedPO.supplierId,
      supplier: selectedPO.supplier,
      poId: selectedPO.id,
      poNumber: selectedPO.poNumber,
      currency: selectedPO.currency,
      items: invoiceItems,
      declaredTotal: Number.isFinite(declaredNum) ? declaredNum : computedPreview,
      taxAmount: Math.max(0, Number(taxAmount) || 0),
      discountAmount: Math.max(0, Number(discountAmount) || 0),
      notes: notes.trim(),
      matchStatus: '',
      createdAt: new Date().toISOString()
    };

    const match = supplierInvoiceMatch(db, invObj, selectedPO);
    invObj.matchStatus = match.flags.join(' · ');

    const ok = await mutateDb(
      'createSupplierInvoice',
      draft => {
        draft.purchaseInvoices = [invObj, ...(draft.purchaseInvoices || [])];
      },
      { action: 'تسجيل', entity: 'فاتورة مورد', ref: cleanNum, detail: `${selectedPO.poNumber} · ${invObj.matchStatus}` }
    );

    if (ok) {
      toast(`تم تسجيل الفاتورة (${invObj.matchStatus}).`);
      setInvoiceNumber('');
      setNotes('');
      setSelectedPoId('');
    }
  };

  const handleCancelInvoice = async (inv: SupplierInvoice) => {
    const reason = await askText(`أدخل سبب إلغاء الفاتورة ${inv.invoiceNumber}:`, {
      title: 'إلغاء فاتورة مورد',
      okText: 'إلغاء الفاتورة',
      danger: true,
      input: { type: 'text', placeholder: 'سبب الإلغاء إلزامي...' }
    });
    if (reason === null) return;
    if (!reason.trim()) {
      toast('سبب الإلغاء مطلوب.');
      return;
    }

    await mutateDb(
      'cancelSupplierInvoice',
      draft => {
        const target = (draft.purchaseInvoices || []).find(i => i.id === inv.id);
        if (!target) return;
        target.cancelledAt = new Date().toISOString();
        target.cancellationReason = reason.trim();
        target.cancelledBy = draft.settings?.operatorName || 'المستخدم';
        target.matchStatus = 'ملغاة';
      },
      { action: 'إلغاء', entity: 'فاتورة مورد', ref: inv.invoiceNumber, detail: reason.trim() }
    );
    toast('تم إلغاء الفاتورة.');
  };

  const filteredInvoices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (db.purchaseInvoices || []).filter(inv => {
      if (!q) return true;
      return `${inv.invoiceNumber} ${inv.poNumber} ${inv.supplier} ${inv.matchStatus}`.toLowerCase().includes(q);
    });
  }, [db.purchaseInvoices, search]);

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-baseline gap-2.5">
        <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">فواتير الموردين والمطابقة الثلاثية</h1>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          مطابقة فواتير الموردين مع أوامر الشراء وكميات الاستلام المخزني الفعلية
        </p>
      </div>

      {/* Create Invoice Form */}
      <form
        onSubmit={e => {
          try {
            void handleSaveInvoice(e);
          } catch (err: any) {
            toast(err?.message || 'تحقق من الكميات المدخلة.');
          }
        }}
        className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900"
      >
        <h2 className="mb-3 border-b border-slate-100 pb-1.5 text-xs font-bold text-slate-900 dark:border-slate-800 dark:text-slate-100">
          تسجيل فاتورة مورد جديدة
        </h2>

        <div className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">أمر الشراء المعتمد *</label>
            <select
              value={selectedPoId}
              onChange={e => setSelectedPoId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="">اختر أمر شراء معتمد...</option>
              {approvedPOs.map(po => (
                <option key={po.id} value={po.id}>
                  {po.poNumber} — {po.supplier}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">رقم فاتورة المورد *</label>
            <input
              type="text"
              dir="ltr"
              value={invoiceNumber}
              onChange={e => setInvoiceNumber(e.target.value)}
              placeholder="INV-1042"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono-num outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">تاريخ الفاتورة</label>
            <input
              type="date"
              dir="ltr"
              value={invoiceDate}
              onChange={e => setInvoiceDate(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono-num outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">
              إجمالي الفاتورة الورقية ({selectedPO ? currencyLabel(selectedPO.currency) : ''})
            </label>
            <input
              type="number"
              step="any"
              dir="ltr"
              value={declaredTotal}
              onChange={e => setDeclaredTotal(e.target.value)}
              placeholder={fmt(computedPreview)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono-num outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
        </div>

        {selectedPO && (
          <div className="mt-3 space-y-3">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[660px] text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="pb-2">الصنف</th>
                    <th className="w-24 pb-2">كمية PO</th>
                    <th className="w-24 pb-2">مفوتر سابقاً</th>
                    <th className="w-28 pb-2">كمية الفاتورة</th>
                    <th className="w-28 pb-2">سعر PO</th>
                    <th className="w-32 pb-2">سعر الفاتورة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(selectedPO.items || []).map((it, idx) => {
                    const prev = alreadyInvoicedByLine[idx] || 0;
                    const inp = lineInputs[idx] || { qty: 0, price: Number(it.price) || 0 };
                    return (
                      <tr key={idx}>
                        <td className="py-2 font-medium text-slate-800 dark:text-slate-200">
                          {it.desc} ({it.unit})
                        </td>
                        <td className="py-2 font-mono-num">{it.qty}</td>
                        <td className="py-2 font-mono-num text-slate-500">{prev}</td>
                        <td className="py-2 pl-2">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            dir="ltr"
                            value={inp.qty}
                            onChange={e =>
                              setLineInputs(p =>
                                p.map((r, i) => (i === idx ? { ...r, qty: Number(e.target.value) } : r))
                              )
                            }
                            className="w-full rounded border border-slate-200 bg-slate-50 px-2 py-1 font-mono-num dark:border-slate-700 dark:bg-slate-800"
                          />
                        </td>
                        <td className="py-2 font-mono-num text-slate-500">{fmt(it.price)}</td>
                        <td className="py-2">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            dir="ltr"
                            value={inp.price}
                            onChange={e =>
                              setLineInputs(p =>
                                p.map((r, i) => (i === idx ? { ...r, price: Number(e.target.value) } : r))
                              )
                            }
                            className="w-full rounded border border-slate-200 bg-slate-50 px-2 py-1 font-mono-num dark:border-slate-700 dark:bg-slate-800"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-3">
              <div>
                <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">الضريبة (مبلغ)</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  dir="ltr"
                  value={taxAmount}
                  onChange={e => setTaxAmount(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono-num dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">الخصم (مبلغ)</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  dir="ltr"
                  value={discountAmount}
                  onChange={e => setDiscountAmount(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono-num dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">ملاحظات</label>
                <input
                  type="text"
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-100 pt-2.5 text-xs dark:border-slate-800">
              <span className="text-slate-600 dark:text-slate-300">
                الإجمالي المحتسب:{' '}
                <strong className="font-mono-num text-blue-700 dark:text-blue-400">
                  {fmt(computedPreview)} {currencyLabel(selectedPO.currency)}
                </strong>
              </span>
              <button
                type="submit"
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-blue-700 px-3.5 py-1.5 font-semibold text-white hover:bg-blue-800"
              >
                <Plus className="h-3.5 w-3.5" />
                حفظ ومطابقة الفاتورة
              </button>
            </div>
          </div>
        )}
      </form>

      {/* Invoices List */}
      <div className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5">
          <h2 className="text-xs font-bold text-slate-900 dark:text-slate-100">
            سجل فواتير الموردين ({filteredInvoices.length})
          </h2>
          <div className="relative w-56">
            <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="بحث برقم الفاتورة أو PO..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-2.5 pr-8 text-xs outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
        </div>

        {filteredInvoices.length === 0 ? (
          <p className="py-5 text-center text-xs text-slate-500 dark:text-slate-400">لا توجد فواتير مسجلة.</p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredInvoices.map(inv => {
              const po = (db.purchaseOrders || []).find(p => p.id === inv.poId) || null;
              const match = supplierInvoiceMatch(db, inv, po);
              const amounts = invoiceAmounts(inv);
              const matchedClean = match.flags.length === 1 && match.flags[0] === 'مطابق';
              return (
                <div key={inv.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-xs">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-num font-bold text-slate-900 dark:text-slate-100">
                        {inv.invoiceNumber}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span className="font-semibold text-slate-700 dark:text-slate-300">{inv.supplier}</span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span className="font-mono-num text-blue-700 dark:text-blue-400">{inv.poNumber}</span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      التاريخ: <span className="font-mono-num">{inv.invoiceDate}</span> · المبلغ المعتمد:{' '}
                      <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200">
                        {formatInvoiceMoney(inv.declaredTotal ?? amounts.expected, String(inv.currency))}
                      </span>{' '}
                      {currencyLabel(inv.currency)}
                      {inv.cancelledAt && ` · ملغاة (${inv.cancellationReason || ''})`}
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <span
                      className={`inline-flex items-center gap-1 font-semibold ${
                        inv.cancelledAt
                          ? 'text-slate-400 line-through'
                          : matchedClean
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {matchedClean && <CheckCircle2 className="h-3.5 w-3.5" />}
                      {match.flags.join(' · ')}
                    </span>

                    {!inv.cancelledAt && (
                      <button
                        type="button"
                        onClick={() => void handleCancelInvoice(inv)}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-400"
                      >
                        <Ban className="h-3 w-3" />
                        إلغاء
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
