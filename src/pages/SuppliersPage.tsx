import React, { useEffect, useMemo, useState } from 'react';
import { Download, Edit3, Mail, MapPin, MessageCircle, Phone, Plus, Search, Trash2, X } from 'lucide-react';
import { useERP } from '../context/ERPContext';
import type { Supplier } from '../types/erp';
import { calcSupplierScore, downloadCSV, toLatinDigits, uid } from '../lib/utils';

const EMPTY_FORM: Omit<Supplier, 'id' | 'eval'> = {
  name: '',
  category: '',
  contact: '',
  phone: '',
  email: '',
  location: '',
  taxId: '',
  payment: '',
  notes: ''
};

export const SuppliersPage: React.FC = () => {
  const { db, mutateDb, navigate, askConfirm, toast, navFilterOverride, clearNavFilterOverride } = useERP();
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);

  useEffect(() => {
    if (navFilterOverride?.page === 'suppliers') {
      setSearch(navFilterOverride.query);
      clearNavFilterOverride();
    }
  }, [navFilterOverride, clearNavFilterOverride]);

  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen]);

  const categories = useMemo(
    () => [...new Set((db.suppliers || []).map(s => s.category).filter(Boolean))],
    [db.suppliers]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (db.suppliers || []).filter(s => {
      if (catFilter && s.category !== catFilter) return false;
      if (!q) return true;
      return `${s.name} ${s.category} ${s.contact} ${s.phone} ${s.location} ${s.email}`.toLowerCase().includes(q);
    });
  }, [catFilter, db.suppliers, search]);

  const openModal = (sup?: Supplier) => {
    if (sup) {
      setEditingId(sup.id);
      setForm({
        name: sup.name,
        category: sup.category,
        contact: sup.contact,
        phone: sup.phone,
        email: sup.email,
        location: sup.location,
        taxId: sup.taxId,
        payment: sup.payment,
        notes: sup.notes
      });
    } else {
      setEditingId(null);
      setForm(EMPTY_FORM);
    }
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = form.name.trim();
    if (!cleanName) {
      toast('أدخل اسم المورد.');
      return;
    }

    const ok = await mutateDb(
      editingId ? 'updateSupplier' : 'createSupplier',
      draft => {
        if (editingId) {
          draft.suppliers = (draft.suppliers || []).map(s =>
            s.id === editingId ? { ...s, ...form, name: cleanName } : s
          );
        } else {
          draft.suppliers = [
            {
              id: uid('SUP'),
              ...form,
              name: cleanName,
              eval: null
            },
            ...(draft.suppliers || [])
          ];
        }
      },
      {
        action: editingId ? 'تعديل' : 'إضافة',
        entity: 'مورد',
        ref: cleanName,
        detail: form.category || ''
      }
    );
    if (ok) {
      toast(editingId ? 'تم تحديث بيانات المورد.' : 'تمت إضافة المورد بنجاح.');
      setModalOpen(false);
    }
  };

  const handleDelete = async (sup: Supplier) => {
    const linkedQuotes = (db.quotes || []).filter(q => q.supplierId === sup.id).length;
    const msg =
      linkedQuotes > 0
        ? `المورد «${sup.name}» مرتبط بـ ${linkedQuotes} عروض أسعار. هل تريد حذفه من الدليل؟`
        : `هل تريد حذف المورد «${sup.name}» نهائياً؟`;
    const ok = await askConfirm(msg, { title: 'حذف مورد', okText: 'حذف', danger: true });
    if (!ok) return;

    await mutateDb(
      'deleteSupplier',
      draft => {
        draft.suppliers = (draft.suppliers || []).filter(s => s.id !== sup.id);
      },
      { action: 'حذف', entity: 'مورد', ref: sup.name, detail: '' }
    );
    toast('تم حذف المورد.');
  };

  const handleExportCsv = () => {
    downloadCSV(
      ['الاسم', 'التصنيف', 'الشخص المسؤول', 'الهاتف', 'البريد', 'المدينة', 'الرقم الضريبي', 'شروط الدفع', 'التقييم'],
      filtered.map(s => [
        s.name,
        s.category,
        s.contact,
        s.phone,
        s.email,
        s.location,
        s.taxId,
        s.payment,
        calcSupplierScore(s) ?? 'غير مقيم'
      ]),
      'suppliers.csv'
    );
  };

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">دليل الموردين</h1>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            إدارة بيانات التواصل وشروط الدفع وسجل التعامل مع الموردين
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            تصدير CSV
          </button>
          <button
            type="button"
            onClick={() => openModal()}
            className="inline-flex items-center gap-1 rounded-md bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            إضافة مورد
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="بحث بالاسم أو النشاط أو المدينة أو الهاتف..."
            className="w-full rounded-md border border-slate-200 bg-slate-50 py-1.5 pl-3 pr-8 text-xs outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>
        <select
          value={catFilter}
          onChange={e => setCatFilter(e.target.value)}
          className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
        >
          <option value="">كل التصنيفات ({db.suppliers.length})</option>
          {categories.map(c => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      {/* Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-6 text-center dark:border-slate-700 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">لا يوجد موردون مطابقون</p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            أضف أول مورد للبدء بإعداد عروض الأسعار والمقارنات.
          </p>
          <button
            type="button"
            onClick={() => openModal()}
            className="mt-3 inline-flex items-center gap-1 rounded-md bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
          >
            <Plus className="h-3.5 w-3.5" />
            إضافة مورد
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          {filtered.map(s => {
            const score = calcSupplierScore(s);
            const quoteCount = (db.quotes || []).filter(q => q.supplierId === s.id).length;
            const awardedCount = (db.quotes || []).filter(q => q.supplierId === s.id && q.awarded).length;
            const phoneDigits = toLatinDigits(s.phone).replace(/[^\d]/g, '');

            return (
              <div
                key={s.id}
                className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">{s.name}</h3>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {s.category || 'عام'}
                        {score !== null && (
                          <>
                            {' · '}
                            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                              تقييم <span className="font-mono-num">{score}%</span>
                            </span>
                          </>
                        )}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => openModal(s)}
                        aria-label="تعديل المورد"
                        className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(s)}
                        aria-label="حذف المورد"
                        className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-2 space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                    {s.contact && <p className="truncate">المسؤول: {s.contact}</p>}
                    {s.phone && (
                      <p className="flex items-center gap-1.5">
                        <Phone className="h-3 w-3 shrink-0 text-slate-400" />
                        <span dir="ltr" className="font-mono-num">
                          {s.phone}
                        </span>
                      </p>
                    )}
                    {s.email && (
                      <p className="flex items-center gap-1.5">
                        <Mail className="h-3 w-3 shrink-0 text-slate-400" />
                        <span dir="ltr" className="truncate">
                          {s.email}
                        </span>
                      </p>
                    )}
                    {s.location && (
                      <p className="flex items-center gap-1.5">
                        <MapPin className="h-3 w-3 shrink-0 text-slate-400" />
                        <span className="truncate">{s.location}</span>
                      </p>
                    )}
                  </div>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px] dark:border-slate-800">
                  <span className="text-slate-500 dark:text-slate-400">
                    عروض: <span className="font-mono-num font-semibold">{quoteCount}</span> · ترسيات:{' '}
                    <span className="font-mono-num font-semibold">{awardedCount}</span>
                  </span>
                  <div className="flex items-center gap-2">
                    {phoneDigits.length >= 7 && (
                      <a
                        href={`https://wa.me/${phoneDigits}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
                      >
                        <MessageCircle className="h-3 w-3" />
                        واتساب
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => navigate('quote', { quoteId: null, quotePrefill: { supplierId: s.id } })}
                      className="font-semibold text-blue-700 hover:underline dark:text-blue-400"
                    >
                      + عرض سعر
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Supplier Add/Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]"
          onClick={e => {
            if (e.target === e.currentTarget) setModalOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-lg rounded-lg border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {editingId ? 'تعديل بيانات المورد' : 'إضافة مورد جديد'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-2.5 p-4 text-xs">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">اسم المورد *</label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={e => setForm({ ...form, name: e.target.value })}
                    className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">التصنيف / النشاط</label>
                  <input
                    type="text"
                    value={form.category}
                    onChange={e => setForm({ ...form, category: e.target.value })}
                    placeholder="كهربائيات / ميكانيك / تغليف..."
                    className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">الشخص المسؤول</label>
                  <input
                    type="text"
                    value={form.contact}
                    onChange={e => setForm({ ...form, contact: e.target.value })}
                    className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">رقم الهاتف / واتساب</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={form.phone}
                    onChange={e => setForm({ ...form, phone: e.target.value })}
                    className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono-num outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">البريد الإلكتروني</label>
                  <input
                    type="email"
                    dir="ltr"
                    value={form.email}
                    onChange={e => setForm({ ...form, email: e.target.value })}
                    className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">المدينة / العنوان</label>
                  <input
                    type="text"
                    value={form.location}
                    onChange={e => setForm({ ...form, location: e.target.value })}
                    className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">الرقم الضريبي</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={form.taxId}
                    onChange={e => setForm({ ...form, taxId: e.target.value })}
                    className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono-num outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">شروط الدفع الافتراضية</label>
                  <input
                    type="text"
                    value={form.payment}
                    onChange={e => setForm({ ...form, payment: e.target.value })}
                    placeholder="نقداً عند التسليم / آجل 30 يوماً"
                    className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">ملاحظات</label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={e => setForm({ ...form, notes: e.target.value })}
                  className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-200 pt-2.5 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-md border border-slate-200 bg-white px-3.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="rounded-md bg-blue-700 px-4 py-1.5 font-semibold text-white hover:bg-blue-800"
                >
                  {editingId ? 'حفظ التعديلات' : 'حفظ المورد'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
