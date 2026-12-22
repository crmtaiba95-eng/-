import React, { useEffect, useMemo, useState } from 'react';
import { Copy, ImagePlus, Plus, Printer, Save, Trash2, X } from 'lucide-react';
import { useERP } from '../context/ERPContext';
import type { Quote, QuoteLineItem } from '../types/erp';
import {
  ALL_CURRENCIES,
  CURRENCY_NAMES,
  addDays,
  compressImage,
  currencyLabel,
  fmt,
  getLocalDateStr,
  nextQuoteNo,
  parseDurationDays,
  resolveCatalogForLine,
  safeImg,
  totals,
  uid
} from '../lib/utils';
import { printQuoteDocument } from '../lib/print';

const BLANK_LINE: QuoteLineItem = { desc: '', qty: 1, unit: 'قطعة', price: 0 };

export const QuotePage: React.FC = () => {
  const {
    db,
    mutateDb,
    editingQuoteId,
    setEditingQuoteId,
    quotePrefill,
    setQuotePrefill,
    storeImage,
    getImage,
    imageCache,
    toast
  } = useERP();

  const existingQuote = useMemo(
    () => (editingQuoteId ? (db.quotes || []).find(q => q.id === editingQuoteId) || null : null),
    [db.quotes, editingQuoteId]
  );

  const isLocked = useMemo(() => {
    if (!existingQuote) return false;
    return (
      existingQuote.awarded ||
      (db.purchaseOrders || []).some(p => p.quoteId === existingQuote.id)
    );
  }, [db.purchaseOrders, existingQuote]);

  const [rfq, setRfq] = useState('');
  const [no, setNo] = useState('');
  const [date, setDate] = useState(getLocalDateStr());
  const [supplierId, setSupplierId] = useState('');
  const [supplier, setSupplier] = useState('');
  const [contact, setContact] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [currency, setCurrency] = useState<string>('USD');
  const [validity, setValidity] = useState('14 يوم');
  const [validUntil, setValidUntil] = useState('');
  const [delivery, setDelivery] = useState('7 أيام');
  const [leadDays, setLeadDays] = useState<number | null>(7);
  const [payment, setPayment] = useState('');
  const [origin, setOrigin] = useState('');
  const [discount, setDiscount] = useState<number>(0);
  const [tax, setTax] = useState<number>(0);
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<QuoteLineItem[]>([{ ...BLANK_LINE }]);

  // Load existing quote OR reset for new quote / apply prefill
  useEffect(() => {
    if (existingQuote) {
      setRfq(existingQuote.rfq || '');
      setNo(existingQuote.no || '');
      setDate(existingQuote.date || getLocalDateStr());
      setSupplierId(existingQuote.supplierId || '');
      setSupplier(existingQuote.supplier || '');
      setContact(existingQuote.contact || '');
      setPhone(existingQuote.phone || '');
      setEmail(existingQuote.email || '');
      setCurrency(existingQuote.currency || 'USD');
      setValidity(existingQuote.validity || '');
      setValidUntil(existingQuote.validUntil || '');
      setDelivery(existingQuote.delivery || '');
      setLeadDays(existingQuote.leadDays ?? parseDurationDays(existingQuote.delivery));
      setPayment(existingQuote.payment || '');
      setOrigin(existingQuote.origin || '');
      setDiscount(Number(existingQuote.discount) || 0);
      setTax(Number(existingQuote.tax) || 0);
      setNotes(existingQuote.notes || '');
      const loadedItems = (existingQuote.items || []).map(it => ({ ...it }));
      setItems(loadedItems.length ? loadedItems : [{ ...BLANK_LINE }]);

      // Preload attachment previews
      loadedItems.forEach(it => {
        if (it.imageId && !imageCache[it.imageId]) {
          void getImage(it.imageId, it.image);
        }
      });
      return;
    }

    const today = getLocalDateStr();
    setRfq('');
    setNo(nextQuoteNo(db));
    setDate(today);
    setSupplierId('');
    setSupplier('');
    setContact('');
    setPhone('');
    setEmail('');
    setCurrency('USD');
    setValidity('14 يوم');
    setValidUntil(addDays(today, 14));
    setDelivery('7 أيام');
    setLeadDays(7);
    setPayment('');
    setOrigin('');
    setDiscount(0);
    setTax(0);
    setNotes('');
    setItems([{ ...BLANK_LINE }]);
  }, [existingQuote]); // eslint-disable-line react-hooks/exhaustive-deps

  // Handle prefill from Suppliers or Requests
  useEffect(() => {
    if (!quotePrefill || existingQuote) return;
    if (quotePrefill.supplierId) {
      const sup = (db.suppliers || []).find(s => s.id === quotePrefill.supplierId);
      if (sup) {
        setSupplierId(sup.id);
        setSupplier(sup.name);
        setContact(sup.contact);
        setPhone(sup.phone);
        setEmail(sup.email);
        if (sup.payment) setPayment(sup.payment);
      }
    }
    if (quotePrefill.rfq) {
      setRfq(quotePrefill.rfq);
      const req = (db.requests || []).find(r => r.rfq === quotePrefill.rfq);
      if (req?.items?.length) {
        setItems(
          req.items.map(it => ({
            desc: it.desc,
            qty: Number(it.qty) || 1,
            unit: it.unit || 'قطعة',
            price: 0,
            ...(it.catalogId ? { catalogId: it.catalogId } : {})
          }))
        );
      }
    }
    setQuotePrefill(null);
  }, [db.requests, db.suppliers, existingQuote, quotePrefill, setQuotePrefill]);

  const handleSelectRfq = (selectedRfq: string) => {
    setRfq(selectedRfq);
    const req = (db.requests || []).find(r => r.rfq === selectedRfq);
    if (req?.items?.length && items.length === 1 && !items[0].desc.trim()) {
      setItems(
        req.items.map(it => ({
          desc: it.desc,
          qty: Number(it.qty) || 1,
          unit: it.unit || 'قطعة',
          price: 0,
          ...(it.catalogId ? { catalogId: it.catalogId } : {})
        }))
      );
    }
  };

  const handleSelectSupplier = (id: string) => {
    setSupplierId(id);
    const sup = (db.suppliers || []).find(s => s.id === id);
    if (sup) {
      setSupplier(sup.name);
      setContact(sup.contact);
      setPhone(sup.phone);
      setEmail(sup.email);
      if (sup.payment) setPayment(sup.payment);
    }
  };

  const handleValidityChange = (val: string) => {
    setValidity(val);
    const days = parseDurationDays(val);
    if (days !== null && date) {
      setValidUntil(addDays(date, days));
    }
  };

  const handleDeliveryChange = (val: string) => {
    setDelivery(val);
    setLeadDays(parseDurationDays(val));
  };

  const updateItem = (idx: number, patch: Partial<QuoteLineItem>) => {
    setItems(prev => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  };

  const handleUploadItemImage = async (idx: number, file?: File) => {
    if (!file) return;
    try {
      const compressed = await compressImage(file, 360, 0.78);
      const imageId = await storeImage(compressed);
      updateItem(idx, { imageId, image: undefined });
      toast('تم ضغط الصورة وتخزينها مشفرة.');
    } catch {
      toast('تعذر قراءة الصورة.');
    }
  };

  const computedTotals = useMemo(() => totals(items, discount, tax), [discount, items, tax]);

  const buildQuoteObject = (asNewCopy: boolean): Quote => {
    const cleanItems = items
      .filter(it => it.desc.trim())
      .map(it => {
        const cat = resolveCatalogForLine(db, it);
        return {
          desc: it.desc.trim(),
          qty: Math.max(0.01, Number(it.qty) || 1),
          unit: it.unit.trim() || 'قطعة',
          price: Math.max(0, Number(it.price) || 0),
          ...(cat ? { catalogId: cat.id } : it.catalogId ? { catalogId: it.catalogId } : {}),
          ...(it.imageId ? { imageId: it.imageId } : {})
        };
      });

    return {
      id: asNewCopy || !existingQuote ? uid('Q') : existingQuote.id,
      rfq: rfq.trim(),
      no: asNewCopy ? nextQuoteNo(db) : no.trim() || nextQuoteNo(db),
      date: date || getLocalDateStr(),
      supplierId,
      supplier: supplier.trim(),
      contact: contact.trim(),
      phone: phone.trim(),
      email: email.trim(),
      currency,
      validity: validity.trim(),
      validUntil,
      delivery: delivery.trim(),
      leadDays,
      payment: payment.trim(),
      origin: origin.trim(),
      items: cleanItems,
      discount: Math.max(0, Number(discount) || 0),
      tax: Math.max(0, Number(tax) || 0),
      notes: notes.trim(),
      totals: totals(cleanItems, discount, tax),
      awarded: asNewCopy ? false : Boolean(existingQuote?.awarded),
      updated: new Date().toISOString()
    };
  };

  const handleSave = async (asNewCopy = false) => {
    if (!supplier.trim()) {
      toast('أدخل اسم المورد أو اختره من القائمة.');
      return;
    }
    const validItems = items.filter(it => it.desc.trim());
    if (!validItems.length) {
      toast('أضف بنداً واحداً على الأقل في جدول التسعير.');
      return;
    }
    if (!asNewCopy && isLocked) {
      toast('هذا العرض مرّسى أو مرتبط بأمر شراء. احفظه كنسخة جديدة لتعديله.');
      return;
    }

    const qObj = buildQuoteObject(asNewCopy);

    const ok = await mutateDb(
      asNewCopy || !existingQuote ? 'saveNewQuote' : 'updateQuote',
      draft => {
        if (asNewCopy || !existingQuote) {
          draft.quotes = [qObj, ...(draft.quotes || [])];
        } else {
          draft.quotes = (draft.quotes || []).map(x => (x.id === existingQuote.id ? qObj : x));
        }
        // Automatically move open PR to "قيد التسعير" if matching RFQ
        if (qObj.rfq) {
          const req = (draft.requests || []).find(r => r.rfq === qObj.rfq);
          if (req && req.status === 'مفتوح') {
            req.status = 'قيد التسعير';
          }
        }
      },
      {
        action: asNewCopy || !existingQuote ? 'إنشاء' : 'تعديل',
        entity: 'عرض سعر',
        ref: qObj.no,
        detail: qObj.supplier
      }
    );

    if (ok) {
      setEditingQuoteId(qObj.id);
      setNo(qObj.no);
      toast(asNewCopy ? `تم حفظ نسخة جديدة برقم ${qObj.no}` : 'تم حفظ عرض السعر بنجاح.');
    }
  };

  const handlePrint = async () => {
    const qObj = buildQuoteObject(false);
    const resolved: Record<string, string> = {};
    for (const it of qObj.items) {
      if (it.imageId) {
        resolved[it.imageId] = await getImage(it.imageId, it.image);
      }
    }
    printQuoteDocument(qObj, db.settings, resolved);
  };

  const activeCatalog = (db.catalog || []).filter(c => c.active !== false);

  return (
    <div className="space-y-3 pb-16">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            {existingQuote ? `عرض السعر (${existingQuote.no})` : 'منشئ عروض الأسعار'}
          </h1>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            تسجيل أسعار الموردين وربطها بطلبات الشراء وبنود دليل الأصناف
          </p>
        </div>
        {existingQuote && (
          <button
            type="button"
            onClick={() => setEditingQuoteId(null)}
            className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap shrink-0"
          >
            + عرض سعر جديد
          </button>
        )}
      </div>

      {isLocked && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
          هذا العرض مرّسى أو مرتبط بأمر شراء صادر. لحماية السجلات المعتمدة لا يمكن الكتابة فوقه مباشرة — استخدم{' '}
          <strong>حفظ كنسخة جديدة</strong>.
        </div>
      )}

      {/* Section 1: PR & Supplier */}
      <section className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="mb-2.5 border-b border-slate-100 pb-1.5 text-xs font-bold text-slate-900 dark:border-slate-800 dark:text-slate-100">
          1. ربط طلب الشراء وبيانات المورد
        </h2>
        <div className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">مرجع طلب الشراء (RFQ)</label>
            <select
              value={rfq}
              onChange={e => handleSelectRfq(e.target.value)}
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono-num outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="">بدون طلب مسبق / مباشر</option>
              {(db.requests || []).map(r => (
                <option key={r.id} value={r.rfq}>
                  {r.rfq} — {r.title}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">رقم العرض</label>
            <input
              type="text"
              dir="ltr"
              value={no}
              onChange={e => setNo(e.target.value)}
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono-num outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">تاريخ العرض</label>
            <input
              type="date"
              dir="ltr"
              value={date}
              onChange={e => setDate(e.target.value)}
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono-num outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">اختيار مورد مسجل</label>
            <select
              value={supplierId}
              onChange={e => handleSelectSupplier(e.target.value)}
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="">إدخال يدوي / اختر مورداً...</option>
              {(db.suppliers || []).map(s => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">اسم المورد *</label>
            <input
              type="text"
              value={supplier}
              onChange={e => setSupplier(e.target.value)}
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">الشخص المسؤول</label>
            <input
              type="text"
              value={contact}
              onChange={e => setContact(e.target.value)}
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">الهاتف</label>
            <input
              type="text"
              dir="ltr"
              value={phone}
              onChange={e => setPhone(e.target.value)}
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono-num outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">البريد الإلكتروني</label>
            <input
              type="email"
              dir="ltr"
              value={email}
              onChange={e => setEmail(e.target.value)}
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
        </div>
      </section>

      {/* Section 2: Commercial Terms */}
      <section className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="mb-2.5 border-b border-slate-100 pb-1.5 text-xs font-bold text-slate-900 dark:border-slate-800 dark:text-slate-100">
          2. الشروط التجارية والعملة
        </h2>
        <div className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">العملة</label>
            <select
              value={currency}
              onChange={e => setCurrency(e.target.value)}
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {ALL_CURRENCIES.map(c => (
                <option key={c} value={c}>
                  {CURRENCY_NAMES[c]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">صلاحية العرض</label>
            <input
              type="text"
              value={validity}
              onChange={e => handleValidityChange(e.target.value)}
              placeholder="14 يوم"
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">تاريخ الانتهاء</label>
            <input
              type="date"
              dir="ltr"
              value={validUntil}
              onChange={e => setValidUntil(e.target.value)}
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono-num outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">مدة التوريد</label>
            <input
              type="text"
              value={delivery}
              onChange={e => handleDeliveryChange(e.target.value)}
              placeholder="7 أيام / فوري"
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">شروط الدفع</label>
            <input
              type="text"
              value={payment}
              onChange={e => setPayment(e.target.value)}
              placeholder="نقداً / تحويل بنكي"
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
        </div>
      </section>

      {/* Section 3: Line Items */}
      <section className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1.5 dark:border-slate-800">
          <h2 className="text-xs font-bold text-slate-900 dark:text-slate-100">3. جدول بنود عرض السعر</h2>
          <button
            type="button"
            onClick={() => setItems(prev => [...prev, { ...BLANK_LINE }])}
            className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 dark:bg-slate-700 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3 w-3" />
            إضافة بند
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[740px] text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <th className="w-12 pb-1.5">الصورة</th>
                <th className="pb-1.5">الوصف والمواصفات</th>
                <th className="w-36 pb-1.5">صنف الدليل (SKU)</th>
                <th className="w-20 pb-1.5">الكمية</th>
                <th className="w-20 pb-1.5">الوحدة</th>
                <th className="w-28 pb-1.5">سعر الوحدة</th>
                <th className="w-28 pb-1.5">الإجمالي</th>
                <th className="w-8 pb-1.5"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {items.map((it, idx) => {
                const imgSrc = safeImg(it.image || (it.imageId ? imageCache[it.imageId] : ''));
                const lineTotal = (+it.qty || 0) * (+it.price || 0);
                return (
                  <tr key={idx} className="align-middle">
                    <td className="py-1.5 pl-2">
                      {imgSrc ? (
                        <div className="relative h-9 w-9 overflow-hidden rounded-md border border-slate-200 dark:border-slate-700">
                          <img src={imgSrc} alt="" className="h-full w-full object-cover" />
                          <button
                            type="button"
                            onClick={() => updateItem(idx, { imageId: undefined, image: undefined })}
                            className="absolute left-0.5 top-0.5 rounded-full bg-slate-900/75 p-0.5 text-white hover:bg-red-600"
                            aria-label="إزالة الصورة"
                          >
                            <X className="h-2.5 w-2.5" />
                          </button>
                        </div>
                      ) : (
                        <label className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-md border border-dashed border-slate-300 bg-slate-50 text-slate-400 hover:border-blue-500 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-800">
                          <ImagePlus className="h-3.5 w-3.5" />
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={e => void handleUploadItemImage(idx, e.target.files?.[0])}
                          />
                        </label>
                      )}
                    </td>

                    <td className="py-1.5 pl-2">
                      <input
                        type="text"
                        value={it.desc}
                        onChange={e => updateItem(idx, { desc: e.target.value })}
                        placeholder="وصف الصنف..."
                        className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1 outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                    </td>

                    <td className="py-1.5 pl-2">
                      <select
                        value={it.catalogId || ''}
                        onChange={e => {
                          const cat = activeCatalog.find(c => c.id === e.target.value);
                          if (cat) {
                            updateItem(idx, {
                              catalogId: cat.id,
                              desc: it.desc || cat.name,
                              unit: cat.unit
                            });
                          } else {
                            updateItem(idx, { catalogId: undefined });
                          }
                        }}
                        className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      >
                        <option value="">تلقائي</option>
                        {activeCatalog.map(c => (
                          <option key={c.id} value={c.id}>
                            {c.sku} — {c.name}
                          </option>
                        ))}
                      </select>
                    </td>

                    <td className="py-1.5 pl-2">
                      <input
                        type="number"
                        min="0.01"
                        step="any"
                        dir="ltr"
                        value={it.qty}
                        onChange={e => updateItem(idx, { qty: Number(e.target.value) })}
                        className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono-num outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                    </td>

                    <td className="py-1.5 pl-2">
                      <input
                        type="text"
                        value={it.unit}
                        onChange={e => updateItem(idx, { unit: e.target.value })}
                        className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1 outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                    </td>

                    <td className="py-1.5 pl-2">
                      <input
                        type="number"
                        min="0"
                        step="any"
                        dir="ltr"
                        value={it.price}
                        onChange={e => updateItem(idx, { price: Number(e.target.value) })}
                        className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono-num outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                    </td>

                    <td className="py-1.5 pl-2 font-mono-num font-bold text-slate-900 dark:text-slate-100">
                      {fmt(lineTotal)}
                    </td>

                    <td className="py-1.5">
                      {items.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setItems(prev => prev.filter((_, i) => i !== idx))}
                          className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                          aria-label="حذف البند"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Section 4: Discount, Tax, Origin & Notes */}
      <section className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="mb-2.5 border-b border-slate-100 pb-1.5 text-xs font-bold text-slate-900 dark:border-slate-800 dark:text-slate-100">
          4. الحسميات والضريبة والملاحظات
        </h2>
        <div className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-3">
          <div>
            <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">
              الخصم ({currencyLabel(currency)})
            </label>
            <input
              type="number"
              min="0"
              step="any"
              dir="ltr"
              value={discount}
              onChange={e => setDiscount(Number(e.target.value))}
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono-num outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">نسبة الضريبة (%)</label>
            <input
              type="number"
              min="0"
              step="any"
              dir="ltr"
              value={tax}
              onChange={e => setTax(Number(e.target.value))}
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono-num outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">بلد المنشأ / المواصفات</label>
            <input
              type="text"
              value={origin}
              onChange={e => setOrigin(e.target.value)}
              placeholder="ألمانيا / إيطاليا / محلي"
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
        </div>
        <div className="mt-2.5 text-xs">
          <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">ملاحظات وشروط إضافية</label>
          <textarea
            rows={2}
            value={notes}
            onChange={e => setNotes(e.target.value)}
            className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>
      </section>

      {/* Sticky Bottom Summary & Action Bar */}
      <div className="sticky bottom-2 z-10 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white/95 px-3.5 py-2 shadow-lg backdrop-blur-sm dark:border-slate-700 dark:bg-slate-900/95">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div>
            <span className="text-slate-500 dark:text-slate-400">الفرعي: </span>
            <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200">
              {fmt(computedTotals.sub)}
            </span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400">الخصم: </span>
            <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200">
              {fmt(computedTotals.disc)}
            </span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400">الضريبة: </span>
            <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200">
              {fmt(computedTotals.taxv)}
            </span>
          </div>
          <div className="text-xs">
            <span className="font-semibold text-slate-600 dark:text-slate-300">الإجمالي: </span>
            <span className="font-mono-num text-sm font-bold text-blue-700 dark:text-blue-400">
              {fmt(computedTotals.total)} {currencyLabel(currency)}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => void handlePrint()}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0"
          >
            <Printer className="h-3.5 w-3.5" />
            طباعة A4
          </button>

          {existingQuote && (
            <button
              type="button"
              onClick={() => void handleSave(true)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 px-3 py-1.5 font-semibold text-slate-800 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 whitespace-nowrap shrink-0"
            >
              <Copy className="h-3.5 w-3.5" />
              حفظ كنسخة جديدة
            </button>
          )}

          {!isLocked && (
            <button
              type="button"
              onClick={() => void handleSave(false)}
              className="inline-flex items-center gap-1 rounded-md bg-blue-700 px-4 py-1.5 font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
            >
              <Save className="h-3.5 w-3.5" />
              {existingQuote ? 'حفظ التعديلات' : 'حفظ العرض'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
