import React, { useEffect, useRef, useState } from 'react';
import { useERP } from '../context/ERPContext';

export const DialogModal: React.FC = () => {
  const { dialog, closeDialog } = useERP();
  const [val, setVal] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const okRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!dialog) return;
    setVal(dialog.input?.initialValue || '');
    const t = window.setTimeout(() => {
      if (dialog.input) inputRef.current?.focus();
      else okRef.current?.focus();
    }, 10);
    return () => window.clearTimeout(t);
  }, [dialog]);

  useEffect(() => {
    if (!dialog) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeDialog(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dialog, closeDialog]);

  if (!dialog) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dlg-title"
      onClick={e => {
        if (e.target === e.currentTarget && !dialog.hideCancel) closeDialog(false);
      }}
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
        <h3 id="dlg-title" className="mb-2 text-base font-bold text-slate-900 dark:text-slate-100">
          {dialog.title || 'تأكيد'}
        </h3>
        <p className="mb-4 whitespace-pre-wrap text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          {dialog.message}
        </p>

        {dialog.code && (
          <div
            dir="ltr"
            className="mb-4 select-all break-all rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3.5 text-center font-mono text-base font-bold tracking-widest text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            {dialog.code}
          </div>
        )}

        {dialog.input && (
          <input
            ref={inputRef}
            type={dialog.input.type || 'text'}
            placeholder={dialog.input.placeholder || ''}
            value={val}
            onChange={e => setVal(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault();
                closeDialog(true, val);
              }
            }}
            className="mb-4 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        )}

        <div className="flex items-center gap-2.5">
          <button
            ref={okRef}
            type="button"
            onClick={() => closeDialog(true, dialog.input ? val : null)}
            className={`rounded-lg px-4 py-2 text-sm font-semibold text-white transition-colors ${
              dialog.danger
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-blue-700 hover:bg-blue-800'
            }`}
          >
            {dialog.okText || 'موافق'}
          </button>
          {!dialog.hideCancel && (
            <button
              type="button"
              onClick={() => closeDialog(false)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              {dialog.cancelText || 'إلغاء'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
