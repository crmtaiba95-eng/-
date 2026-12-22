import React, { useEffect, useMemo, useState } from 'react';
import { Award, Check, Columns, CreditCard, LayoutGrid, Printer, Receipt, Save } from 'lucide-react';
import { useERP } from '../context/ERPContext';
import type { PurchaseOrder, Quote } from '../types/erp';
import {
  ALL_CURRENCIES,
  addDays,
  convertCurrency,
  currencyLabel,
  fmt,
  getLocalDateStr,
  isQuoteExpired,
  nextPONumber,
  normalizedText,
  parseDurationDays,
  totals,
  uid
} from '../lib/utils';
import { printHtmlTableReport } from '../lib/print';

export const ComparePage: React.FC = () => {
  const {
    db,
    mutateDb,
    navigate,
    compareRfqTarget,
    setCompareRfqTarget,
    askConfirm,
    toast
  } = useERP();

  const [rfqFilter, setRfqFilter] = useState<string>('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [viewMode, setViewMode] = useState<'matrix' | 'cards'>('matrix');

  // Local editable FX rates
  const [fxBase, setFxBase] = useState<string>(db.fx?.base || 'USD');
  const [fxRates, setFxRates] = useState<Record<string, number>>({ ...(db.fx?.ratesToUSD || {}) });
  const [fxOpen, setFxOpen] = useState(false);

  useEffect(() => {
    setFxBase(db.fx?.base || 'USD');
    setFxRates({ ...(db.fx?.ratesToUSD || {}) });
  }, [db.fx]);

  const rfqs = useMemo(() => {
    const set = new Set<string>();
    (db.requests || []).forEach(r => r.rfq && set.add(r.rfq));
    (db.quotes || []).forEach(q => q.rfq && set.add(q.rfq));
    return [...set];
  }, [db.quotes, db.requests]);

  useEffect(() => {
    if (compareRfqTarget) {
      setRfqFilter(compareRfqTarget);
      setCompareRfqTarget('');
    }
  }, [compareRfqTarget, setCompareRfqTarget]);

  const candidateQuotes = useMemo(
    () => (db.quotes || []).filter(q => (!rfqFilter ? true : q.rfq === rfqFilter)),
    [db.quotes, rfqFilter]
  );

  // Auto-select up to 5 quotes when RFQ or quote list changes
  useEffect(() => {
    const valid = selectedIds.filter(id => candidateQuotes.some(q => q.id === id));
    if (valid.length === 0 && candidateQuotes.length > 0) {
      setSelectedIds(candidateQuotes.slice(0, 5).map(q => q.id));
    } else if (valid.length !== selectedIds.length) {
      setSelectedIds(valid);
    }
  }, [candidateQuotes]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectedQuotes = useMemo(
    () => candidateQuotes.filter(q => selectedIds.includes(q.id)).slice(0, 5),
    [candidateQuotes, selectedIds]
  );

  const toggleQuoteSelection = (id: string) => {
    setSelectedIds(prev => {
      if (prev.includes(id)) return prev.filter(x => x !== id);
      if (prev.length >= 5) {
        toast('الحد الأقصى للمقارنة 5 عروض أسعار في نفس الوقت.');
        return prev;
      }
      return [...prev, id];
    });
  };

  const getConvertedTotal = (q: Quote): number => {
    const t = q.totals?.total ?? totals(q.items || [], q.discount, q.tax).total;
    const conv = convertCurrency(t, q.currency, fxBase, db.fx, fxRates);
    return Number.isFinite(conv) ? conv : Number.POSITIVE_INFINITY;
  };

  const lowestTotalQuoteId = useMemo(() => {
    if (!selectedQuotes.length) return '';
    let bestId = '';
    let minVal = Number.POSITIVE_INFINITY;
    for (const q of selectedQuotes) {
      const val = getConvertedTotal(q);
      if (val < minVal) {
        minVal = val;
        bestId = q.id;
      }
    }
    return bestId;
  }, [selectedQuotes, fxBase, fxRates]); // eslint-disable-line react-hooks/exhaustive-deps

  // Build item-by-item matrix rows across selected quotes
  const matrixRows = useMemo(() => {
    type Row = {
      key: string;
      desc: string;
      unit: string;
      cells: Record<string, { price: number; convertedPrice: number; qty: number }>;
      minConvertedPrice: number;
    };
    const map = new Map<string, Row>();
    for (const q of selectedQuotes) {
      for (const it of q.items || []) {
        const key = it.catalogId ? `CAT:${it.catalogId}` : `TXT:${normalizedText(it.desc)}`;
        let row = map.get(key);
        if (!row) {
          row = {
            key,
            desc: it.desc,
            unit: it.unit,
            cells: {},
            minConvertedPrice: Number.POSITIVE_INFINITY
          };
          map.set(key, row);
        }
        const convPrice = convertCurrency(Number(it.price) || 0, q.currency, fxBase, db.fx, fxRates);
        row.cells[q.id] = {
          price: Number(it.price) || 0,
          convertedPrice: Number.isFinite(convPrice) ? convPrice : Number.POSITIVE_INFINITY,
          qty: Number(it.qty) || 0
        };
        if (Number.isFinite(convPrice) && convPrice > 0 && convPrice < row.minConvertedPrice) {
          row.minConvertedPrice = convPrice;
        }
      }
    }
    return [...map.values()];
  }, [db.fx, fxBase, fxRates, selectedQuotes]);

  const handleSaveFx = async () => {
    const cleanRates: Record<string, number> = { ...fxRates, USD: 1 };
    for (const code of ALL_CURRENCIES) {
      if (!(Number(cleanRates[code]) > 0)) {
        toast(`سعر الصرف للعملة ${code} يجب أن يكون أكبر من صفر.`);
        return;
      }
    }
    const ok = await mutateDb(
      'saveFxRates',
      draft => {
        draft.fx = {
          base: fxBase,
          ratesToUSD: cleanRates,
          updatedAt: new Date().toISOString()
        };
      },
      { action: 'تحديث', entity: 'أسعار الصرف', ref: fxBase, detail: 'تحديث جدول الصرف المرجعي' }
    );
    if (ok) toast('تم حفظ أسعار الصرف وتطبيقها.');
  };

  const handleAwardToggle = async (q: Quote) => {
    const linkedPO = (db.purchaseOrders || []).find(p => p.quoteId === q.id);
    if (q.awarded && linkedPO) {
      toast(`لا يمكن إلغاء ترسية عرض مرتبط بأمر الشراء ${linkedPO.poNumber}.`);
      return;
    }

    if (!q.awarded && isQuoteExpired(q)) {
      const okExp = await askConfirm(
        `صلاحية العرض ${q.no} انتهت بتاريخ ${q.validUntil}. هل تريد الاستمرار في ترسيته؟`,
        { title: 'عرض منتهي الصلاحية', okText: 'متابعة الترسية' }
      );
      if (!okExp) return;
    }

    if (!q.awarded && q.rfq) {
      const otherWithPO = (db.purchaseOrders || []).find(p => p.rfq === q.rfq && p.quoteId !== q.id);
      if (otherWithPO) {
        toast(`طلب الشراء ${q.rfq} مرتبط مسبقاً بأمر شراء صادر (${otherWithPO.poNumber}).`);
        return;
      }
    }

    const ok = await mutateDb(
      q.awarded ? 'unawardQuote' : 'awardQuote',
      draft => {
        const target = (draft.quotes || []).find(x => x.id === q.id);
        if (!target) return;
        const nextAwarded = !target.awarded;

        if (nextAwarded && target.rfq) {
          for (const other of draft.quotes || []) {
            if (other.rfq === target.rfq && other.id !== target.id) {
              other.awarded = false;
            }
          }
        }
        target.awarded = nextAwarded;
        if (nextAwarded) {
          target.fxSnapshot = {
            date: getLocalDateStr(),
            savedAt: new Date().toISOString(),
            ratesToUSD: { ...fxRates }
          };
        }

        if (target.rfq) {
          const req = (draft.requests || []).find(r => r.rfq === target.rfq);
          if (req) {
            const anyAwarded = (draft.quotes || []).some(x => x.rfq === target.rfq && x.awarded);
            req.status = anyAwarded ? 'تمت الترسية' : 'قيد التسعير';
          }
        }
      },
      {
        action: q.awarded ? 'إلغاء ترسية' : 'ترسية',
        entity: 'عرض سعر',
        ref: q.no,
        detail: q.supplier
      }
    );

    if (ok) toast(q.awarded ? 'تم إلغاء الترسية.' : `تمت ترسية العرض ${q.no} للمورد ${q.supplier}.`);
  };

  const handleIssuePO = async (q: Quote) => {
    const existingPO = (db.purchaseOrders || []).find(p => p.quoteId === q.id);
    if (existingPO) {
      navigate('orders', { searchQuery: existingPO.poNumber });
      return;
    }

    if (q.rfq) {
      const linkedReq = (db.requests || []).find(r => r.rfq === q.rfq);
      if (linkedReq && linkedReq.approvalStatus !== 'معتمد') {
        toast(`يجب اعتماد طلب الشراء ${q.rfq} من الإدارة قبل إصدار أمر الشراء.`);
        return;
      }
      const otherPO = (db.purchaseOrders || []).find(p => p.rfq === q.rfq);
      if (otherPO) {
        toast(`تم إصدار أمر شراء مسبق (${otherPO.poNumber}) لنفس طلب الشراء.`);
        return;
      }
    }

    const poNumber = nextPONumber(db);
    const today = getLocalDateStr();
    const lead = q.leadDays ?? parseDurationDays(q.delivery);
    const expectedDate = lead !== null ? addDays(today, lead) : '';

    const poObj: PurchaseOrder = {
      id: uid('PO'),
      poNumber,
      date: today,
      quoteId: q.id,
      quoteNo: q.no,
      rfq: q.rfq,
      supplierId: q.supplierId,
      supplier: q.supplier,
      contact: q.contact,
      phone: q.phone,
      email: q.email,
      currency: q.currency,
      validity: q.validity,
      delivery: q.delivery,
      payment: q.payment,
      origin: q.origin,
      items: (q.items || []).map(it => ({ ...it })),
      discount: q.discount,
      tax: q.tax,
      notes: q.notes,
      totals: q.totals || totals(q.items || [], q.discount, q.tax),
      fxSnapshot: q.fxSnapshot || {
        date: today,
        savedAt: new Date().toISOString(),
        ratesToUSD: { ...fxRates }
      },
      expectedDate,
      status: 'صادر',
      approvalStatus: 'بانتظار الاعتماد',
      approvalHistory: []
    };

    const ok = await mutateDb(
      'issuePOFromQuote',
      draft => {
        draft.purchaseOrders = [poObj, ...(draft.purchaseOrders || [])];
        const targetQuote = (draft.quotes || []).find(x => x.id === q.id);
        if (targetQuote) targetQuote.awarded = true;
        if (q.rfq) {
          const req = (draft.requests || []).find(r => r.rfq === q.rfq);
          if (req) req.status = 'تمت الترسية';
        }
      },
      { action: 'إصدار', entity: 'أمر شراء', ref: poNumber, detail: `${q.supplier} (${q.no})` }
    );

    if (ok) {
      toast(`تم إصدار أمر الشراء ${poNumber} بنجاح.`);
      navigate('orders', { searchQuery: poNumber });
    }
  };

  const handlePrintComparison = () => {
    if (!selectedQuotes.length) {
      toast('اختر عرض سعر واحداً على الأقل للطباعة.');
      return;
    }
    const headers = ['البند / الصنف', 'الوحدة', ...selectedQuotes.map(q => `${q.supplier} (${q.no})`)];
    const rows: (string | number)[][] = matrixRows.map(r => [
      r.desc,
      r.unit,
      ...selectedQuotes.map(q => {
        const cell = r.cells[q.id];
        if (!cell) return '—';
        return `${fmt(cell.price)} ${currencyLabel(q.currency)} (${fmt(cell.convertedPrice)} ${currencyLabel(fxBase)})`;
      })
    ]);
    rows.push([
      'الإجمالي النهائي',
      currencyLabel(fxBase),
      ...selectedQuotes.map(q => `${fmt(getConvertedTotal(q))} ${currencyLabel(fxBase)}`)
    ]);
    printHtmlTableReport(
      'مقارنة عروض الأسعار',
      rfqFilter ? `طلب الشراء: ${rfqFilter}` : 'مقارنة شاملة',
      headers,
      rows,
      db.settings
    );
  };

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">مقارنة الأسعار والترسية</h1>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            قارن حتى 5 عروض أسعار بالعملة الموحدة مع إبراز أقل سعر لكل بند وأقل إجمالي
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => setFxOpen(o => !o)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap shrink-0"
          >
            <CreditCard className="h-3.5 w-3.5" />
            العملة المرجعية ({currencyLabel(fxBase)})
          </button>
          <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setViewMode('matrix')}
              className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                viewMode === 'matrix'
                  ? 'bg-blue-700 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Columns className="h-3 w-3" />
              مصفوفة الأصناف
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                viewMode === 'cards'
                  ? 'bg-blue-700 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <LayoutGrid className="h-3 w-3" />
              بطاقات
            </button>
          </div>
          <button
            type="button"
            onClick={handlePrintComparison}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap shrink-0"
          >
            <Printer className="h-3.5 w-3.5" />
            طباعة المقارنة
          </button>
        </div>
      </div>

      {/* Collapsible FX Calculator */}
      {fxOpen && (
        <section className="rounded-lg border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-100 pb-2 dark:border-slate-800">
            <div>
              <h2 className="font-bold text-slate-900 dark:text-slate-100">أسعار الصرف المرجعية للمقارنة (مقابل 1 USD)</h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                آخر تحديث: {db.fx?.updatedAt ? db.fx.updatedAt.slice(0, 10) : 'القيم الافتراضية'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <label className="font-semibold text-slate-700 dark:text-slate-300">عملة التوحيد:</label>
              <select
                value={fxBase}
                onChange={e => setFxBase(e.target.value)}
                className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {ALL_CURRENCIES.map(c => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void handleSaveFx()}
                className="inline-flex items-center gap-1 rounded-md bg-blue-700 px-2.5 py-1 font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
              >
                <Save className="h-3 w-3" />
                حفظ الصرف
              </button>
            </div>
          </div>

          <div className="mt-2.5 grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-9">
            {ALL_CURRENCIES.map(code => (
              <div key={code}>
                <label className="mb-0.5 block font-mono-num text-[10px] font-semibold text-slate-600 dark:text-slate-400">
                  1 {code} = USD
                </label>
                <input
                  type="number"
                  step="any"
                  dir="ltr"
                  disabled={code === 'USD'}
                  value={fxRates[code] ?? ''}
                  onChange={e => setFxRates(prev => ({ ...prev, [code]: Number(e.target.value) }))}
                  className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono-num outline-none focus:border-blue-600 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* RFQ Selector + Quote Chips */}
      <section className="rounded-lg border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-2.5">
          <label className="font-semibold text-slate-700 dark:text-slate-300">تصفية حسب طلب الشراء:</label>
          <select
            value={rfqFilter}
            onChange={e => setRfqFilter(e.target.value)}
            className="min-w-[200px] rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono-num outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            <option value="">كل العروض ({db.quotes.length})</option>
            {rfqs.map(r => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>

        <div className="mt-2 flex flex-wrap gap-1.5">
          {candidateQuotes.length === 0 ? (
            <p className="text-slate-500 dark:text-slate-400">لا توجد عروض أسعار لهذا الاختيار.</p>
          ) : (
            candidateQuotes.map(q => {
              const active = selectedIds.includes(q.id);
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => toggleQuoteSelection(q.id)}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? 'border-blue-600 bg-blue-50 text-blue-800 dark:border-blue-500 dark:bg-blue-950/40 dark:text-blue-300'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {active && <Check className="h-3 w-3" />}
                  <span className="font-mono-num">{q.no}</span>
                  <span>·</span>
                  <span>{q.supplier}</span>
                  {q.awarded && (
                    <span className="font-bold text-emerald-700 dark:text-emerald-400">(مرّسى)</span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* Comparison Matrix or Card View */}
      {selectedQuotes.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
          اختر عرض سعر واحد على الأقل من الشريط أعلاه لعرض جدول المقارنة.
        </div>
      ) : viewMode === 'matrix' ? (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full min-w-[720px] text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-800/60">
                <th className="p-2.5 font-bold text-slate-700 dark:text-slate-200">البند / المواصفة</th>
                <th className="w-16 p-2.5 font-bold text-slate-700 dark:text-slate-200">الوحدة</th>
                {selectedQuotes.map(q => {
                  const isBestTotal = q.id === lowestTotalQuoteId && selectedQuotes.length > 1;
                  return (
                    <th key={q.id} className="min-w-[160px] p-2.5 align-top">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-bold text-slate-900 dark:text-slate-100">{q.supplier}</p>
                          <p className="mt-0.5 font-mono-num text-[11px] font-normal text-slate-500 dark:text-slate-400">
                            {q.no} · {q.delivery || '—'}
                          </p>
                        </div>
                        {isBestTotal && (
                          <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">أقل إجمالي</span>
                        )}
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {matrixRows.map(row => (
                <tr key={row.key} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                  <td className="p-2.5 font-medium text-slate-900 dark:text-slate-100">{row.desc}</td>
                  <td className="p-2.5 text-slate-500 dark:text-slate-400">{row.unit}</td>
                  {selectedQuotes.map(q => {
                    const cell = row.cells[q.id];
                    if (!cell) {
                      return (
                        <td key={q.id} className="p-2.5 text-slate-400">
                          غير مسعّر
                        </td>
                      );
                    }
                    const isLowestCell =
                      selectedQuotes.length > 1 &&
                      Number.isFinite(row.minConvertedPrice) &&
                      Math.abs(cell.convertedPrice - row.minConvertedPrice) < 1e-6;
                    return (
                      <td
                        key={q.id}
                        className={`p-2.5 ${
                          isLowestCell ? 'bg-emerald-50/70 dark:bg-emerald-950/25' : ''
                        }`}
                      >
                        <p
                          className={`font-mono-num font-bold ${
                            isLowestCell
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {fmt(cell.price)} {currencyLabel(q.currency)}
                        </p>
                        <p className="mt-0.5 font-mono-num text-[11px] text-slate-500 dark:text-slate-400">
                          ≈ {fmt(cell.convertedPrice)} {currencyLabel(fxBase)} · كمية {cell.qty}
                        </p>
                      </td>
                    );
                  })}
                </tr>
              ))}

              {/* Totals Row */}
              <tr className="border-t-2 border-slate-200 bg-slate-50/80 dark:border-slate-700 dark:bg-slate-800/50">
                <td colSpan={2} className="p-2.5 font-bold text-slate-900 dark:text-slate-100">
                  الإجمالي النهائي الموحّد والترسية
                </td>
                {selectedQuotes.map(q => {
                  const conv = getConvertedTotal(q);
                  const orig = q.totals?.total ?? totals(q.items || [], q.discount, q.tax).total;
                  const isBestTotal = q.id === lowestTotalQuoteId && selectedQuotes.length > 1;
                  const hasPO = (db.purchaseOrders || []).some(p => p.quoteId === q.id);
                  return (
                    <td key={q.id} className="p-2.5 align-top">
                      <p
                        className={`font-mono-num text-sm font-bold ${
                          isBestTotal
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {fmt(conv)} {currencyLabel(fxBase)}
                      </p>
                      {q.currency !== fxBase && (
                        <p className="font-mono-num text-[11px] text-slate-500 dark:text-slate-400">
                          ({fmt(orig)} {currencyLabel(q.currency)})
                        </p>
                      )}
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleAwardToggle(q)}
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                            q.awarded
                              ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                              : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                          }`}
                        >
                          <Award className="h-3 w-3" />
                          {q.awarded ? 'مرّسى' : 'ترسية'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleIssuePO(q)}
                          className="inline-flex items-center gap-1 rounded-md bg-blue-700 px-2 py-1 text-[11px] font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
                        >
                          <Receipt className="h-3 w-3" />
                          {hasPO ? 'عرض PO' : 'إصدار PO'}
                        </button>
                      </div>
                    </td>
                  );
                })}
              </tr>
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          {selectedQuotes.map(q => {
            const conv = getConvertedTotal(q);
            const orig = q.totals?.total ?? totals(q.items || [], q.discount, q.tax).total;
            const isBestTotal = q.id === lowestTotalQuoteId && selectedQuotes.length > 1;
            const hasPO = (db.purchaseOrders || []).some(p => p.quoteId === q.id);
            return (
              <div
                key={q.id}
                className={`flex flex-col justify-between rounded-lg border p-3.5 ${
                  q.awarded
                    ? 'border-emerald-500 bg-emerald-50/30 dark:border-emerald-700 dark:bg-emerald-950/15'
                    : isBestTotal
                    ? 'border-blue-400 bg-white dark:border-blue-700 dark:bg-slate-900'
                    : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">{q.supplier}</h3>
                      <p className="mt-0.5 font-mono-num text-[11px] text-slate-500 dark:text-slate-400">
                        {q.no} · {q.date}
                      </p>
                    </div>
                    {isBestTotal && (
                      <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">الأقل سعراً</span>
                    )}
                  </div>

                  <div className="mt-2.5 space-y-1 border-y border-slate-100 py-2 text-[11px] dark:border-slate-800">
                    <div className="flex justify-between">
                      <span className="text-slate-500 dark:text-slate-400">التسليم</span>
                      <span className="font-medium">{q.delivery || '—'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500 dark:text-slate-400">الدفع</span>
                      <span className="font-medium">{q.payment || '—'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500 dark:text-slate-400">الصلاحية</span>
                      <span className="font-mono-num font-medium">{q.validUntil || q.validity || '—'}</span>
                    </div>
                  </div>

                  <div className="mt-2 space-y-1 text-[11px]">
                    {(q.items || []).map((it, i) => (
                      <div key={i} className="flex justify-between gap-2">
                        <span className="truncate text-slate-700 dark:text-slate-300">
                          {it.desc} ({it.qty})
                        </span>
                        <span className="shrink-0 font-mono-num font-semibold">
                          {fmt(it.price)} {currencyLabel(q.currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="mt-2.5 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                  <div className="flex items-baseline justify-between">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">الإجمالي الموحّد</span>
                    <span className="font-mono-num text-sm font-bold text-blue-700 dark:text-blue-400">
                      {fmt(conv)} {currencyLabel(fxBase)}
                    </span>
                  </div>
                  {q.currency !== fxBase && (
                    <p className="text-left font-mono-num text-[10px] text-slate-400">
                      ({fmt(orig)} {currencyLabel(q.currency)})
                    </p>
                  )}

                  <div className="mt-2 flex gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => void handleAwardToggle(q)}
                      className={`flex-1 rounded-md py-1.5 font-semibold whitespace-nowrap shrink-0 ${
                        q.awarded
                          ? 'bg-emerald-700 text-white'
                          : 'border border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {q.awarded ? 'مرّسى (إلغاء)' : 'ترسية العرض'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleIssuePO(q)}
                      className="flex-1 rounded-md bg-blue-700 py-1.5 font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
                    >
                      {hasPO ? 'عرض PO' : 'إصدار أمر شراء'}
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
