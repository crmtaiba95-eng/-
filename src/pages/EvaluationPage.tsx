import React, { useEffect, useMemo, useState } from 'react';
import { Award, Save, Star } from 'lucide-react';
import { useERP } from '../context/ERPContext';
import { calcSupplierScore } from '../lib/utils';

export const EvaluationPage: React.FC = () => {
  const { db, mutateDb, toast } = useERP();

  const [selectedId, setSelectedId] = useState('');
  const [quality, setQuality] = useState(4);
  const [price, setPrice] = useState(4);
  const [delivery, setDelivery] = useState(4);
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!selectedId && db.suppliers.length > 0) {
      setSelectedId(db.suppliers[0].id);
    }
  }, [db.suppliers, selectedId]);

  const selectedSupplier = useMemo(
    () => (db.suppliers || []).find(s => s.id === selectedId) || null,
    [db.suppliers, selectedId]
  );

  useEffect(() => {
    if (selectedSupplier?.eval) {
      setQuality(selectedSupplier.eval.quality);
      setPrice(selectedSupplier.eval.price);
      setDelivery(selectedSupplier.eval.delivery);
      setNotes(selectedSupplier.eval.notes || '');
    } else {
      setQuality(4);
      setPrice(4);
      setDelivery(4);
      setNotes('');
    }
  }, [selectedSupplier]);

  const previewScore = Math.round((quality / 5) * 40 + (price / 5) * 35 + (delivery / 5) * 25);

  const leaderboard = useMemo(() => {
    return (db.suppliers || [])
      .map(s => ({
        supplier: s,
        score: calcSupplierScore(s),
        quotes: (db.quotes || []).filter(q => q.supplierId === s.id).length,
        awarded: (db.quotes || []).filter(q => q.supplierId === s.id && q.awarded).length
      }))
      .sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  }, [db.quotes, db.suppliers]);

  const handleSaveEval = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSupplier) {
      toast('اختر مورداً أولاً.');
      return;
    }

    const ok = await mutateDb(
      'saveSupplierEvaluation',
      draft => {
        const target = (draft.suppliers || []).find(s => s.id === selectedSupplier.id);
        if (!target) return;
        target.eval = { quality, price, delivery, notes: notes.trim() };
      },
      { action: 'تقييم', entity: 'مورد', ref: selectedSupplier.name, detail: `${previewScore}%` }
    );
    if (ok) toast(`تم حفظ تقييم ${selectedSupplier.name} (${previewScore}%).`);
  };

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-baseline gap-2.5">
        <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">تقييم أداء الموردين</h1>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          نموذج تقييم موزون: الجودة 40% · تنافسية الأسعار 35% · الالتزام بالتوريد 25%
        </p>
      </div>

      {db.suppliers.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white py-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900">
          أضف مورداً أولاً في صفحة الموردين لتتمكن من تقييم أدائه.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Form */}
          <form
            onSubmit={handleSaveEval}
            className="rounded-lg border border-slate-200 bg-white p-3.5 text-xs dark:border-slate-800 dark:bg-slate-900"
          >
            <h2 className="mb-3 border-b border-slate-100 pb-1.5 text-xs font-bold dark:border-slate-800">
              بطاقة تقييم المورد
            </h2>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block font-semibold">اختر المورد</label>
                <select
                  value={selectedId}
                  onChange={e => setSelectedId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
                >
                  {db.suppliers.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              {(
                [
                  { label: 'جودة المواد والمطابقة للمواصفات (40%)', val: quality, set: setQuality },
                  { label: 'تنافسية الأسعار وشروط الدفع (35%)', val: price, set: setPrice },
                  { label: 'سرعة والالتزام بمواعيد التوريد (25%)', val: delivery, set: setDelivery }
                ] as const
              ).map(row => (
                <div key={row.label}>
                  <div className="mb-1 flex justify-between font-semibold">
                    <span>{row.label}</span>
                    <span className="font-mono-num text-blue-700 dark:text-blue-400">{row.val} / 5</span>
                  </div>
                  <input
                    type="range"
                    min="1"
                    max="5"
                    step="1"
                    value={row.val}
                    onChange={e => row.set(Number(e.target.value))}
                    className="w-full accent-blue-700"
                  />
                </div>
              ))}

              <div>
                <label className="mb-1 block font-semibold">ملاحظات الأداء</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  placeholder="ملاحظات حول الالتزام أو خدمة ما بعد البيع..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 dark:border-slate-800">
                <div>
                  <span className="text-slate-500">النتيجة الموزونة: </span>
                  <span className="font-mono-num text-base font-bold text-emerald-700 dark:text-emerald-400">
                    {previewScore}%
                  </span>
                </div>
                <button
                  type="submit"
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-blue-700 px-3.5 py-1.5 font-semibold text-white hover:bg-blue-800"
                >
                  <Save className="h-3.5 w-3.5" />
                  اعتماد التقييم
                </button>
              </div>
            </div>
          </form>

          {/* Leaderboard */}
          <div className="rounded-lg border border-slate-200 bg-white p-3.5 text-xs dark:border-slate-800 dark:bg-slate-900">
            <h2 className="mb-3 border-b border-slate-100 pb-1.5 text-xs font-bold dark:border-slate-800">
              تصنيف الموردين المعتمدين
            </h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {leaderboard.map((entry, idx) => (
                <div key={entry.supplier.id} className="flex items-center justify-between gap-2.5 py-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 font-mono-num font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-bold text-slate-900 dark:text-slate-100">{entry.supplier.name}</p>
                      <p className="text-[11px] text-slate-500">
                        عروض: <span className="font-mono-num">{entry.quotes}</span> · ترسيات:{' '}
                        <span className="font-mono-num">{entry.awarded}</span>
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 text-left">
                    {entry.score !== null ? (
                      <span className="inline-flex items-center gap-1 font-mono-num text-sm font-bold text-emerald-700 dark:text-emerald-400">
                        {idx === 0 ? <Award className="h-4 w-4" /> : <Star className="h-3.5 w-3.5" />}
                        {entry.score}%
                      </span>
                    ) : (
                      <span className="text-slate-400">غير مقيم</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
