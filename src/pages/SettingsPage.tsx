import React, { useEffect, useState } from 'react';
import {
  Download,
  Eye,
  EyeOff,
  HardDrive,
  ImagePlus,
  KeyRound,
  Lock,
  Save,
  Shield,
  Trash2,
  Upload
} from 'lucide-react';
import { useERP } from '../context/ERPContext';
import { evaluatePasswordStrength } from '../lib/crypto';
import { compressImage, downloadCSV, getLocalDateStr, safeImg } from '../lib/utils';

export const SettingsPage: React.FC = () => {
  const {
    db,
    auditLog,
    mutateDb,
    storeImage,
    changePassword,
    regenerateRecoveryKey,
    lockApp,
    exportEncryptedBackup,
    importEncryptedBackup,
    wipeOperationalData,
    showCodeDialog,
    toast
  } = useERP();

  const [companyName, setCompanyName] = useState(db.settings?.companyName || '');
  const [companyWeb, setCompanyWeb] = useState(db.settings?.companyWeb || '');
  const [companyContact, setCompanyContact] = useState(db.settings?.companyContact || '');
  const [operatorName, setOperatorName] = useState(db.settings?.operatorName || '');
  const [logo, setLogo] = useState(db.settings?.logo || '');
  const [logoId, setLogoId] = useState(db.settings?.logoId || '');
  const [tolerance, setTolerance] = useState(db.settings?.invoicePriceTolerance ?? 0.01);
  const [idleMinutes, setIdleMinutes] = useState(db.settings?.idleLockMinutes ?? 20);

  // Password Change
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [showPw, setShowPw] = useState(false);

  // Recovery regen
  const [recPw, setRecPw] = useState('');

  // Storage estimate
  const [storageInfo, setStorageInfo] = useState<{ usageMB: string; quotaMB: string } | null>(null);

  useEffect(() => {
    setCompanyName(db.settings?.companyName || '');
    setCompanyWeb(db.settings?.companyWeb || '');
    setCompanyContact(db.settings?.companyContact || '');
    setOperatorName(db.settings?.operatorName || '');
    setLogo(db.settings?.logo || '');
    setLogoId(db.settings?.logoId || '');
    setTolerance(db.settings?.invoicePriceTolerance ?? 0.01);
    setIdleMinutes(db.settings?.idleLockMinutes ?? 20);
  }, [db.settings]);

  useEffect(() => {
    if (navigator.storage?.estimate) {
      navigator.storage
        .estimate()
        .then(est => {
          const u = ((est.usage || 0) / (1024 * 1024)).toFixed(2);
          const q = ((est.quota || 0) / (1024 * 1024)).toFixed(0);
          setStorageInfo({ usageMB: u, quotaMB: q });
        })
        .catch(() => {});
    }
  }, [db]);

  const strength = evaluatePasswordStrength(newPw);

  const handleUploadLogo = async (file?: File) => {
    if (!file) return;
    try {
      const compressed = await compressImage(file, 320, 0.85);
      const id = await storeImage(compressed);
      setLogo(compressed);
      setLogoId(id);
      toast('تم تحميل وضغط شعار الشركة.');
    } catch {
      toast('تعذر قراءة الشعار.');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await mutateDb(
      'saveCompanySettings',
      draft => {
        draft.settings = {
          ...draft.settings,
          companyName: companyName.trim(),
          companyWeb: companyWeb.trim(),
          companyContact: companyContact.trim(),
          operatorName: operatorName.trim(),
          logo: safeImg(logo),
          logoId: logoId || undefined,
          invoicePriceTolerance: Math.max(0, Number(tolerance) || 0),
          idleLockMinutes: Math.max(0, Math.round(Number(idleMinutes) || 0))
        };
      },
      { action: 'تحديث', entity: 'إعدادات الشركة', ref: companyName.trim() || 'الإعدادات', detail: '' }
    );
    if (ok) toast('تم حفظ إعدادات الشركة.');
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPw.length < 8) {
      toast('يجب أن تتكون كلمة المرور الجديدة من 8 أحرف على الأقل.');
      return;
    }
    if (newPw !== confirmPw) {
      toast('كلمتا المرور غير متطابقتين.');
      return;
    }
    const ok = await changePassword(curPw, newPw);
    if (ok) {
      setCurPw('');
      setNewPw('');
      setConfirmPw('');
    }
  };

  const handleRegenRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recPw) return;
    const key = await regenerateRecoveryKey(recPw);
    if (key) {
      setRecPw('');
      await showCodeDialog(
        'مفتاح الاسترداد الجديد',
        'احفظ هذا المفتاح في مكان آمن. سيتم استبدال المفتاح القديم به فوراً:',
        key
      );
    }
  };

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-baseline gap-2.5">
        <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">إعدادات الشركة والأمان</h1>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          تخصيص الهوية المطبوعة على المستندات، سياسات القفل والتدقيق، والنسخ الاحتياطي المشفر
        </p>
      </div>

      {/* Company Branding */}
      <form
        onSubmit={handleSaveSettings}
        className="rounded-lg border border-slate-200 bg-white p-3.5 text-xs dark:border-slate-800 dark:bg-slate-900"
      >
        <h2 className="mb-3 border-b border-slate-100 pb-1.5 text-xs font-bold dark:border-slate-800">
          هوية الشركة وإعدادات التشغيل
        </h2>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="mb-1 block font-semibold">اسم الشركة (يظهر في ترويسة الطباعة)</label>
            <input
              type="text"
              value={companyName}
              onChange={e => setCompanyName(e.target.value)}
              placeholder="شركة ..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
          <div>
            <label className="mb-1 block font-semibold">الموقع الإلكتروني</label>
            <input
              type="text"
              dir="ltr"
              value={companyWeb}
              onChange={e => setCompanyWeb(e.target.value)}
              placeholder="https://example.com"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
          <div>
            <label className="mb-1 block font-semibold">بيانات الاتصال / العنوان</label>
            <input
              type="text"
              value={companyContact}
              onChange={e => setCompanyContact(e.target.value)}
              placeholder="الهاتف · العنوان"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
          <div>
            <label className="mb-1 block font-semibold">اسم المسؤول / المشغّل</label>
            <input
              type="text"
              value={operatorName}
              onChange={e => setOperatorName(e.target.value)}
              placeholder="الاسم المسجل في سجل التدقيق"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
          <div>
            <label className="mb-1 block font-semibold">سماحية فرق السعر في الفواتير</label>
            <input
              type="number"
              min="0"
              step="any"
              dir="ltr"
              value={tolerance}
              onChange={e => setTolerance(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono-num dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
          <div>
            <label className="mb-1 block font-semibold">القفل التلقائي عند الخمول (دقائق، 0 للتعطيل)</label>
            <input
              type="number"
              min="0"
              step="1"
              dir="ltr"
              value={idleMinutes}
              onChange={e => setIdleMinutes(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono-num dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            {safeImg(logo) && (
              <img src={safeImg(logo)} alt="الشعار" className="h-10 w-10 rounded-lg border bg-white object-contain p-1" />
            )}
            <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 px-3 py-1.5 font-semibold hover:bg-slate-50 dark:border-slate-700">
              <ImagePlus className="h-3.5 w-3.5" />
              تغيير شعار الشركة
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={e => void handleUploadLogo(e.target.files?.[0])}
              />
            </label>
            {logo && (
              <button
                type="button"
                onClick={() => {
                  setLogo('');
                  setLogoId('');
                }}
                className="text-red-600 hover:underline"
              >
                إزالة الشعار
              </button>
            )}
          </div>

          <button
            type="submit"
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-blue-700 px-4 py-1.5 font-semibold text-white hover:bg-blue-800"
          >
            <Save className="h-3.5 w-3.5" />
            حفظ الإعدادات
          </button>
        </div>
      </form>

      {/* Security & Backups */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Change Password */}
        <form
          onSubmit={handlePasswordSubmit}
          className="rounded-lg border border-slate-200 bg-white p-3.5 text-xs dark:border-slate-800 dark:bg-slate-900"
        >
          <h2 className="mb-3 flex items-center gap-2 border-b border-slate-100 pb-1.5 text-xs font-bold dark:border-slate-800">
            <Shield className="h-4 w-4 text-blue-700 dark:text-blue-400" />
            تغيير كلمة المرور المحلية
          </h2>

          <div className="space-y-2.5">
            <div>
              <label className="mb-1 block font-semibold">كلمة المرور الحالية</label>
              <div className="relative">
                <input
                  type={showPw ? 'text' : 'password'}
                  required
                  value={curPw}
                  onChange={e => setCurPw(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-9 pr-2.5 dark:border-slate-700 dark:bg-slate-800"
                />
                <button
                  type="button"
                  onClick={() => setShowPw(v => !v)}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                >
                  {showPw ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
            <div>
              <label className="mb-1 block font-semibold">كلمة المرور الجديدة</label>
              <input
                type={showPw ? 'text' : 'password'}
                required
                minLength={8}
                value={newPw}
                onChange={e => setNewPw(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
              />
              {newPw && (
                <p className="mt-1 text-[11px] text-slate-500">
                  القوة: <strong>{strength.label}</strong>
                </p>
              )}
            </div>
            <div>
              <label className="mb-1 block font-semibold">تأكيد كلمة المرور الجديدة</label>
              <input
                type={showPw ? 'text' : 'password'}
                required
                value={confirmPw}
                onChange={e => setConfirmPw(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <button type="submit" className="rounded-lg bg-slate-900 px-3.5 py-1.5 font-semibold text-white dark:bg-slate-700">
              تحديث كلمة المرور
            </button>
          </div>
        </form>

        {/* Recovery + Backup + Storage + Danger */}
        <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-3.5 text-xs dark:border-slate-800 dark:bg-slate-900">
          <h2 className="flex items-center gap-2 border-b border-slate-100 pb-1.5 text-xs font-bold dark:border-slate-800">
            <KeyRound className="h-4 w-4 text-blue-700 dark:text-blue-400" />
            الاسترداد والنسخ الاحتياطي والتخزين
          </h2>

          <form onSubmit={handleRegenRecovery} className="flex items-end gap-2">
            <div className="flex-1">
              <label className="mb-1 block font-semibold">توليد مفتاح استرداد جديد (أدخل كلمة المرور)</label>
              <input
                type="password"
                value={recPw}
                onChange={e => setRecPw(e.target.value)}
                placeholder="كلمة المرور الحالية..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <button type="submit" className="shrink-0 whitespace-nowrap rounded-lg border border-slate-200 px-3 py-1.5 font-semibold hover:bg-slate-50 dark:border-slate-700">
              توليد مفتاح
            </button>
          </form>

          {storageInfo && (
            <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-1.5 dark:bg-slate-800/60">
              <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <HardDrive className="h-3.5 w-3.5" />
                مساحة التخزين المحلية المستخدمة (IndexedDB)
              </span>
              <span className="font-mono-num font-bold">
                {storageInfo.usageMB} MB / {storageInfo.quotaMB} MB
              </span>
            </div>
          )}

          <div className="flex flex-wrap gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={() => void exportEncryptedBackup()}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold hover:bg-slate-50 dark:border-slate-700"
            >
              <Download className="h-3.5 w-3.5" />
              تنزيل نسخة مشفرة
            </button>
            <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold hover:bg-slate-50 dark:border-slate-700">
              <Upload className="h-3.5 w-3.5" />
              استيراد نسخة
              <input
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={e => {
                  const f = e.target.files?.[0];
                  if (f) void importEncryptedBackup(f);
                  e.target.value = '';
                }}
              />
            </label>
            <button
              type="button"
              onClick={() => void lockApp()}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold hover:bg-slate-50 dark:border-slate-700"
            >
              <Lock className="h-3.5 w-3.5" />
              قفل التطبيق الآن
            </button>
            <button
              type="button"
              onClick={() => void wipeOperationalData()}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 font-semibold text-red-700 hover:bg-red-100 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
              مسح البيانات التشغيلية
            </button>
          </div>
        </div>
      </div>

      {/* Audit Log */}
      <div className="rounded-lg border border-slate-200 bg-white p-3.5 text-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-baseline gap-2">
            <h2 className="text-xs font-bold">سجل التدقيق الأمني والتشغيلي</h2>
            <p className="text-[11px] text-slate-500">
              عرض آخر 100 عملية من أصل <span className="font-mono-num">{auditLog.length}</span> سجل محفوظ مشفراً
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              downloadCSV(
                ['التوقيت', 'المستخدم', 'الإجراء', 'الكيان', 'المرجع', 'التفاصيل'],
                auditLog.map(a => [a.at, a.user, a.action, a.entity, a.ref, a.detail]),
                `audit-log-${getLocalDateStr()}.csv`
              )
            }
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 py-1 font-semibold hover:bg-slate-50 dark:border-slate-700"
          >
            <Download className="h-3.5 w-3.5" />
            تصدير السجل CSV
          </button>
        </div>

        <div className="max-h-72 overflow-y-auto">
          {auditLog.length === 0 ? (
            <p className="py-5 text-center text-slate-500">سجل التدقيق فارغ حتى الآن.</p>
          ) : (
            <table className="w-full text-right">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800">
                  <th className="pb-1.5">الوقت</th>
                  <th className="pb-1.5">المشغل</th>
                  <th className="pb-1.5">العملية</th>
                  <th className="pb-1.5">المرجع</th>
                  <th className="pb-1.5">التفاصيل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {[...auditLog]
                  .reverse()
                  .slice(0, 100)
                  .map(a => (
                    <tr key={a.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="py-1.5 font-mono-num text-[11px] text-slate-500">
                        {a.at.replace('T', ' ').slice(0, 19)}
                      </td>
                      <td className="py-1.5">{a.user}</td>
                      <td className="py-1.5 font-semibold">
                        {a.action} · {a.entity}
                      </td>
                      <td className="py-1.5 font-mono-num text-blue-700 dark:text-blue-400">{a.ref || '—'}</td>
                      <td className="py-1.5 text-slate-500">{a.detail || '—'}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
