import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, Eye, EyeOff, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { useERP } from '../context/ERPContext';
import { evaluatePasswordStrength } from '../lib/crypto';
import { brandInitials } from '../lib/utils';

export const AuthGate: React.FC = () => {
  const {
    authMode,
    setAuthMode,
    authRecord,
    authInitError,
    pendingRecoveryKey,
    pendingRecoveryAck,
    setPendingRecoveryAck,
    submitAuthForm,
    confirmRecoveryStep,
    cachedBrand
  } = useERP();

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [recoveryInput, setRecoveryInput] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState(false);

  const isSetup = authMode === 'setup';
  const isRecover = authMode === 'recover';
  const showStrength = isSetup || isRecover;

  const strength = useMemo(() => evaluatePasswordStrength(password), [password]);
  const strengthBarColor =
    strength.score >= 4
      ? 'bg-emerald-600'
      : strength.score === 3
        ? 'bg-blue-600'
        : strength.score === 2
          ? 'bg-amber-500'
          : 'bg-red-500';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await submitAuthForm({ password, confirm, recoveryInput });
      setPassword('');
      setConfirm('');
      setRecoveryInput('');
    } catch (err: any) {
      setError(err?.message || 'تعذر إكمال العملية.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyRecovery = async () => {
    try {
      await navigator.clipboard.writeText(pendingRecoveryKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // ignore
    }
  };

  const handleDownloadRecovery = () => {
    const content = [
      'LABBY Procurement ERP - Recovery Key',
      `Created: ${new Date().toISOString()}`,
      `Key: ${pendingRecoveryKey}`,
      'Keep this key offline in a safe place.'
    ].join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `labby-recovery-key-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const displayBrand = cachedBrand || 'نظام إدارة المشتريات';
  const canRecover = !!(authRecord && authRecord.version >= 2 && authRecord.recovery);

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4 dark:bg-slate-950">
      <section
        className="w-full max-w-sm rounded-lg border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
        aria-labelledby="auth-heading"
      >
        <div className="mb-4 flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-slate-900 text-sm font-bold text-white dark:bg-blue-700">
            {brandInitials(cachedBrand)}
          </div>
          <div>
            <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{displayBrand}</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">إدارة المشتريات والمخزون · تشفير محلي</p>
          </div>
        </div>

        {authInitError ? (
          <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
            {authInitError}
          </div>
        ) : pendingRecoveryKey ? (
          <div>
            <div className="mb-2 flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
              <ShieldCheck className="h-5 w-5" />
              <h1 id="auth-heading" className="text-lg font-bold">
                احفظ مفتاح الاسترداد
              </h1>
            </div>
            <p className="mb-4 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              هذا المفتاح هو الطريقة الوحيدة لاستعادة الوصول إلى بياناتك المشفّرة عند نسيان كلمة المرور. يُعرض مرة واحدة
              فقط؛ احفظه خارج هذا الجهاز.
            </p>
            <div
              dir="ltr"
              className="mb-3 select-all break-all rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3.5 text-center font-mono text-base font-bold tracking-widest text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              {pendingRecoveryKey}
            </div>
            <div className="mb-4 flex gap-2">
              <button
                type="button"
                onClick={handleCopyRecovery}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                {copied ? 'تم النسخ' : 'نسخ المفتاح'}
              </button>
              <button
                type="button"
                onClick={handleDownloadRecovery}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Download className="h-4 w-4" />
                تنزيل كملف نصي
              </button>
            </div>
            <label className="mb-4 flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={pendingRecoveryAck}
                onChange={e => setPendingRecoveryAck(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-blue-700"
              />
              حفظت مفتاح الاسترداد في مكان آمن
            </label>
            <button
              type="button"
              disabled={!pendingRecoveryAck || submitting}
              onClick={async () => {
                setSubmitting(true);
                try {
                  await confirmRecoveryStep();
                } catch (err: any) {
                  setError(err?.message || 'تعذر إكمال الإعداد.');
                } finally {
                  setSubmitting(false);
                }
              }}
              className="w-full rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              متابعة والدخول للنظام
            </button>
          </div>
        ) : (
          <div>
            <div className="mb-1 flex items-center gap-2">
              {isRecover ? (
                <KeyRound className="h-4 w-4 text-blue-700 dark:text-blue-400" />
              ) : (
                <Lock className="h-4 w-4 text-blue-700 dark:text-blue-400" />
              )}
              <h1 id="auth-heading" className="text-lg font-bold text-slate-900 dark:text-slate-100">
                {isSetup ? 'إنشاء كلمة مرور' : isRecover ? 'استرداد الوصول' : 'تسجيل الدخول'}
              </h1>
            </div>
            <p className="mb-4 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
              {isSetup
                ? 'أنشئ كلمة مرور قوية لحماية بياناتك. تُشفَّر قاعدة البيانات بها محلياً عبر AES-256-GCM.'
                : isRecover
                  ? 'أدخل مفتاح الاسترداد المحفوظ ثم اختر كلمة مرور جديدة.'
                  : 'أدخل كلمة المرور لفتح مساحة عمل المشتريات والمخزون.'}
            </p>

            <form onSubmit={handleSubmit} className="space-y-3">
              {isRecover && (
                <div>
                  <label htmlFor="authRecoveryKey" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    مفتاح الاسترداد
                  </label>
                  <input
                    id="authRecoveryKey"
                    type="text"
                    dir="ltr"
                    required
                    autoComplete="off"
                    placeholder="XXXX-XXXX-XXXX-XXXX-XXXX"
                    value={recoveryInput}
                    onChange={e => setRecoveryInput(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              )}

              <div>
                <label htmlFor="authPassword" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {isSetup ? 'كلمة مرور جديدة' : isRecover ? 'كلمة المرور الجديدة' : 'كلمة المرور'}
                </label>
                <div className="relative">
                  <input
                    id="authPassword"
                    type={showPw ? 'text' : 'password'}
                    required
                    minLength={showStrength ? 8 : 1}
                    autoComplete={showStrength ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white py-1.5 pr-2.5 pl-9 text-xs text-slate-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw(s => !s)}
                    aria-label={showPw ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                    className="absolute inset-y-0 left-0 flex items-center px-2.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  >
                    {showPw ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>

                {showStrength && password.length > 0 && (
                  <div className="mt-1.5">
                    <div className="h-1 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                      <div
                        className={`h-full transition-all ${strengthBarColor}`}
                        style={{ width: `${(strength.score / 4) * 100}%` }}
                      />
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      قوة كلمة المرور: <span className="font-semibold">{strength.label}</span> (8 أحرف على الأقل)
                    </p>
                  </div>
                )}
              </div>

              {(isSetup || isRecover) && (
                <div>
                  <label htmlFor="authPasswordConfirm" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    تأكيد كلمة المرور
                  </label>
                  <input
                    id="authPasswordConfirm"
                    type={showPw ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={confirm}
                    onChange={e => setConfirm(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              )}

              {error && (
                <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-md bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-50"
              >
                {submitting ? 'جاري التحقق...' : isSetup ? 'إنشاء كلمة المرور' : isRecover ? 'استرداد وتعيين كلمة المرور' : 'دخول'}
              </button>
            </form>

            {!isSetup && canRecover && (
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setAuthMode(isRecover ? 'login' : 'recover');
                }}
                className="mt-3 w-full text-center text-[11px] font-semibold text-blue-700 hover:underline dark:text-blue-400"
              >
                {isRecover ? 'العودة إلى تسجيل الدخول' : 'نسيت كلمة المرور؟ استخدم مفتاح الاسترداد'}
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
