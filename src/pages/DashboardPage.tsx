import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpLeft,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  FileText,
  GitCompareArrows,
  Package,
  Plus,
  Receipt,
  Users
} from 'lucide-react';
import { useERP } from '../context/ERPContext';
import {
  convertCurrency,
  currencyLabel,
  fmt,
  getLocalDateStr,
  isInventoryLowStock,
  isQuoteExpired,
  totals
} from '../lib/utils';
import { collectUnlinkedLines } from '../lib/storage';

const MONTHS_AR = [
  'كانون2',
  'شباط',
  'آذار',
  'نيسان',
  'أيار',
  'حزيران',
  'تموز',
  'آب',
  'أيلول',
  'تشرين1',
  'تشرين2',
  'كانون1'
];

export const DashboardPage: React.FC = () => {
  const { db, navigate, openRequestModal } = useERP();
  const [alertsExpanded, setAlertsExpanded] = useState(false);

  const baseCur = db.fx?.base || 'USD';
  const today = getLocalDateStr();

  const openRequests = useMemo(
    () => (db.requests || []).filter(r => r.status !== 'تمت الترسية'),
    [db.requests]
  );

  // Build 6-month approved PO spend chart data
  const spendChart = useMemo(() => {
    const now = new Date();
    const months: { key: string; label: string; amount: number; count: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      months.push({
        key: ym,
        label: MONTHS_AR[dt.getMonth()] || ym,
        amount: 0,
        count: 0
      });
    }

    const approvedPOs = (db.purchaseOrders || []).filter(p => p.approvalStatus !== 'مرفوض');
    for (const po of approvedPOs) {
      const ym = String(po.date || '').slice(0, 7);
      const bucket = months.find(m => m.key === ym);
      if (!bucket) continue;
      const t = po.totals?.total ?? totals(po.items || [], po.discount, po.tax).total;
      const converted = convertCurrency(t, po.currency, baseCur, db.fx, po.fxSnapshot?.ratesToUSD);
      if (Number.isFinite(converted)) {
        bucket.amount += converted;
        bucket.count += 1;
      }
    }

    const max = Math.max(1, ...months.map(m => m.amount));
    const total6m = months.reduce((s, m) => s + m.amount, 0);
    return { months, max, total6m };
  }, [baseCur, db.fx, db.purchaseOrders]);

  // Actionable alerts
  const alerts = useMemo(() => {
    const list: { id: string; title: string; detail: string; actionLabel: string; onClick: () => void }[] = [];

    const expiredOpen = (db.quotes || []).filter(q => !q.awarded && isQuoteExpired(q));
    if (expiredOpen.length > 0) {
      list.push({
        id: 'expired-quotes',
        title: `${expiredOpen.length} عروض أسعار منتهية الصلاحية`,
        detail: 'عروض غير مرساة انتهى تاريخ صلاحيتها وقد تحتاج تحديثاً من المورد.',
        actionLabel: 'مراجعة الأرشيف',
        onClick: () => navigate('archive')
      });
    }

    const pendingReqs = (db.requests || []).filter(r => r.approvalStatus === 'بانتظار الاعتماد');
    if (pendingReqs.length > 0) {
      list.push({
        id: 'pending-reqs',
        title: `${pendingReqs.length} طلبات شراء بانتظار الاعتماد`,
        detail: 'طلبات جديدة أو معدّلة تنتظر موافقة الإدارة قبل الترسية.',
        actionLabel: 'عرض الطلبات',
        onClick: () => navigate('requests')
      });
    }

    const pendingPOs = (db.purchaseOrders || []).filter(p => p.approvalStatus === 'بانتظار الاعتماد');
    if (pendingPOs.length > 0) {
      list.push({
        id: 'pending-pos',
        title: `${pendingPOs.length} أوامر شراء بانتظار الاعتماد`,
        detail: 'تحتاج اعتماداً قبل الترسية النهائية أو الاستلام المخزني.',
        actionLabel: 'مراجعة الأوامر',
        onClick: () => navigate('orders')
      });
    }

    const overduePOs = (db.purchaseOrders || []).filter(
      p => p.status !== 'مستلم بالكامل' && p.approvalStatus !== 'مرفوض' && p.expectedDate && p.expectedDate < today
    );
    if (overduePOs.length > 0) {
      list.push({
        id: 'overdue-pos',
        title: `${overduePOs.length} أوامر شراء متأخرة عن التوريد`,
        detail: 'تجاوزت تاريخ التسليم المتوقع ولم تستلم بالكامل بعد.',
        actionLabel: 'متابعة الأوامر',
        onClick: () => navigate('orders')
      });
    }

    const lowStock = (db.inventoryItems || []).filter(isInventoryLowStock);
    if (lowStock.length > 0) {
      list.push({
        id: 'low-stock',
        title: `${lowStock.length} أصناف مخزنية وصلت للحد الأدنى`,
        detail: 'تتطلب إعادة طلب لتجنب نفاد الرصيد.',
        actionLabel: 'فتح المخزون',
        onClick: () => navigate('inventory')
      });
    }

    const unlinked = collectUnlinkedLines(db);
    if (unlinked.length > 0) {
      list.push({
        id: 'unlinked-lines',
        title: `${unlinked.length} بنود غير مربوطة بدليل الأصناف`,
        detail: 'اربطها برموز SKU لتتبع تغيّر الأسعار التاريخي بدقة.',
        actionLabel: 'ربط الأصناف',
        onClick: () => navigate('catalog')
      });
    }

    const staleFx =
      !db.fx?.updatedAt ||
      (Date.now() - new Date(db.fx.updatedAt).getTime()) / (1000 * 60 * 60 * 24) > 14;
    if (staleFx && (db.quotes?.length || 0) > 0) {
      list.push({
        id: 'stale-fx',
        title: 'أسعار الصرف غير محدّثة مؤخراً',
        detail: 'حدّث أسعار الصرف لضمان دقة مقارنة العروض متعددة العملات.',
        actionLabel: 'تحديث الصرف',
        onClick: () => navigate('compare')
      });
    }

    return list;
  }, [db, navigate, today]);

  const recentRequests = useMemo(() => (db.requests || []).slice(0, 5), [db.requests]);
  const recentQuotes = useMemo(() => (db.quotes || []).slice(0, 5), [db.quotes]);

  return (
    <div className="space-y-3.5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">لوحة التحكم التنفيذية</h1>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            متابعة دورة المشتريات من الطلب وحتى الاستلام المخزني والفوترة
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openRequestModal(null)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            طلب شراء جديد
          </button>
          <button
            type="button"
            onClick={() => navigate('quote', { quoteId: null })}
            className="inline-flex items-center gap-1 rounded-md bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            عرض سعر جديد
          </button>
        </div>
      </div>

      {/* Collapsible Action Alerts Strip */}
      {alerts.length > 0 && (
        <section className="rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 dark:border-amber-900/50 dark:bg-amber-950/20">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-700 dark:text-amber-400" />
              <div className="text-xs">
                <span className="font-bold text-slate-900 dark:text-slate-100">
                  تنبيهات تشغيلية ({alerts.length})
                </span>
                <span className="mx-1.5 text-slate-400">·</span>
                <span className="text-slate-700 dark:text-slate-300">{alerts[0].title}</span>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={alerts[0].onClick}
                className="rounded-md border border-amber-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100/60 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-300 whitespace-nowrap shrink-0"
              >
                {alerts[0].actionLabel}
              </button>
              {alerts.length > 1 && (
                <button
                  type="button"
                  onClick={() => setAlertsExpanded(v => !v)}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-amber-100/60 dark:text-slate-300 dark:hover:bg-amber-900/30 whitespace-nowrap shrink-0"
                >
                  {alertsExpanded ? 'طيّ' : 'عرض الكل'}
                  {alertsExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                </button>
              )}
            </div>
          </div>

          {alertsExpanded && (
            <div className="mt-2 grid grid-cols-1 gap-1.5 border-t border-amber-200/80 pt-2 md:grid-cols-2 dark:border-amber-900/50">
              {alerts.map(al => (
                <div
                  key={al.id}
                  className="flex items-center justify-between gap-2 rounded-md bg-white/80 px-2.5 py-1.5 dark:bg-slate-900/70"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">{al.title}</p>
                    <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">{al.detail}</p>
                  </div>
                  <button
                    type="button"
                    onClick={al.onClick}
                    className="shrink-0 text-[11px] font-semibold text-blue-700 hover:underline dark:text-blue-400"
                  >
                    {al.actionLabel}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 4 KPI Cards */}
      <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => navigate('requests')}
          className="rounded-lg border border-slate-200 bg-white p-3 text-right transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            <span>طلبات شراء نشطة</span>
            <ClipboardList className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
          </div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <p className="font-mono-num text-2xl font-bold text-slate-900 dark:text-slate-100">
              {openRequests.length}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              الإجمالي: <span className="font-mono-num font-semibold">{db.requests.length}</span>
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => navigate('archive')}
          className="rounded-lg border border-slate-200 bg-white p-3 text-right transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            <span>عروض الأسعار</span>
            <FileText className="h-3.5 w-3.5 text-indigo-700 dark:text-indigo-400" />
          </div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <p className="font-mono-num text-2xl font-bold text-slate-900 dark:text-slate-100">
              {db.quotes.length}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              مرّساة: <span className="font-mono-num font-semibold">{db.quotes.filter(q => q.awarded).length}</span>
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => navigate('orders')}
          className="rounded-lg border border-slate-200 bg-white p-3 text-right transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            <span>أوامر الشراء</span>
            <Receipt className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
          </div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <p className="font-mono-num text-2xl font-bold text-slate-900 dark:text-slate-100">
              {db.purchaseOrders.length}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              مستلمة:{' '}
              <span className="font-mono-num font-semibold">
                {db.purchaseOrders.filter(p => p.status === 'مستلم بالكامل').length}
              </span>
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => navigate('suppliers')}
          className="rounded-lg border border-slate-200 bg-white p-3 text-right transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            <span>الموردون المعتمدون</span>
            <Users className="h-3.5 w-3.5 text-slate-700 dark:text-slate-300" />
          </div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <p className="font-mono-num text-2xl font-bold text-slate-900 dark:text-slate-100">
              {db.suppliers.length}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              أصناف المخزون: <span className="font-mono-num font-semibold">{db.inventoryItems.length}</span>
            </p>
          </div>
        </button>
      </section>

      {/* Spend Chart + Workflow Queue */}
      <section className="grid grid-cols-1 gap-3.5 lg:grid-cols-3">
        <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-3.5 lg:col-span-2 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2 dark:border-slate-800">
            <div>
              <h2 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                حجم الإنفاق الشهري المعتمد (آخر 6 أشهر)
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                محول تلقائياً إلى العملة الأساسية ({currencyLabel(baseCur)})
              </p>
            </div>
            <div className="text-left">
              <span className="font-mono-num text-sm font-bold text-slate-900 dark:text-slate-100">
                {fmt(spendChart.total6m)} {currencyLabel(baseCur)}
              </span>
            </div>
          </div>

          <div className="relative mt-3 flex h-40 items-end gap-2.5 border-b border-slate-200 pb-1.5 pt-3 dark:border-slate-800">
            {/* Subtle horizontal gridlines */}
            <div className="pointer-events-none absolute inset-x-0 top-3 bottom-1.5 flex flex-col justify-between">
              <div className="border-t border-dashed border-slate-200/70 dark:border-slate-800" />
              <div className="border-t border-dashed border-slate-200/70 dark:border-slate-800" />
              <div className="border-t border-dashed border-slate-200/70 dark:border-slate-800" />
            </div>

            {spendChart.months.map(m => {
              const pct = spendChart.max > 0 ? Math.max(m.amount > 0 ? 6 : 2, Math.round((m.amount / spendChart.max) * 100)) : 2;
              return (
                <div key={m.key} className="group relative z-10 flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                  <div className="pointer-events-none absolute -top-5 hidden rounded bg-slate-900 px-1.5 py-0.5 font-mono-num text-[10px] text-white group-hover:block dark:bg-slate-700">
                    {fmt(m.amount)} ({m.count})
                  </div>
                  <div
                    className={`w-full max-w-[38px] rounded-t transition-all ${
                      m.amount > 0 ? 'bg-blue-700 group-hover:bg-blue-600' : 'bg-slate-200 dark:bg-slate-800'
                    }`}
                    style={{ height: `${pct}%` }}
                  />
                  <span className="text-[10px] font-medium text-slate-600 dark:text-slate-400">{m.label}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Workflow Shortcuts */}
        <div className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="border-b border-slate-100 pb-2 text-xs font-bold text-slate-900 dark:border-slate-800 dark:text-slate-100">
            مسار العمل السريع
          </h2>
          <div className="mt-2.5 space-y-1.5">
            {[
              {
                label: 'تسجيل مورد جديد',
                sub: 'بيانات التواصل وشروط الدفع',
                icon: Users,
                onClick: () => navigate('suppliers')
              },
              {
                label: 'فتح طلب شراء (RFQ)',
                sub: 'تحديد الأصناف والأولوية',
                icon: ClipboardList,
                onClick: () => openRequestModal(null)
              },
              {
                label: 'إدخال عرض سعر مورد',
                sub: 'تسعير البنود والصور والعملة',
                icon: FileText,
                onClick: () => navigate('quote', { quoteId: null })
              },
              {
                label: 'مقارنة الأسعار والترسية',
                sub: 'مصفوفة مقارنة حتى 5 موردين',
                icon: GitCompareArrows,
                onClick: () => navigate('compare')
              },
              {
                label: 'استلام وصرف المخزون',
                sub: 'توريد الأوامر وأذونات التسليم',
                icon: Package,
                onClick: () => navigate('inventory')
              }
            ].map(item => {
              const Icon = item.icon;
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={item.onClick}
                  className="flex w-full items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-right transition-colors hover:border-blue-300 hover:bg-blue-50/40 dark:border-slate-800 dark:bg-slate-800/50 dark:hover:border-blue-800 dark:hover:bg-blue-950/30"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Icon className="h-3.5 w-3.5 shrink-0 text-blue-700 dark:text-blue-400" />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">{item.label}</p>
                      <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">{item.sub}</p>
                    </div>
                  </div>
                  <ArrowUpLeft className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Recent Requests & Recent Quotes */}
      <section className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
            <h2 className="text-xs font-bold text-slate-900 dark:text-slate-100">أحدث طلبات الشراء</h2>
            <button
              type="button"
              onClick={() => navigate('requests')}
              className="text-[11px] font-semibold text-blue-700 hover:underline dark:text-blue-400"
            >
              عرض الكل
            </button>
          </div>
          {recentRequests.length === 0 ? (
            <div className="py-5 text-center text-xs text-slate-500 dark:text-slate-400">
              لا توجد طلبات شراء مسجلة بعد.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {recentRequests.map(r => (
                <div key={r.id} className="flex items-center justify-between gap-2.5 py-2 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-900 dark:text-slate-100">{r.title}</p>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-mono-num">{r.rfq}</span> · {r.dept} · {r.items?.length || 0} بنود
                    </p>
                  </div>
                  <span
                    className={`shrink-0 text-[11px] font-semibold ${
                      r.status === 'تمت الترسية'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {r.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
            <h2 className="text-xs font-bold text-slate-900 dark:text-slate-100">أحدث عروض الأسعار</h2>
            <button
              type="button"
              onClick={() => navigate('archive')}
              className="text-[11px] font-semibold text-blue-700 hover:underline dark:text-blue-400"
            >
              الأرشيف
            </button>
          </div>
          {recentQuotes.length === 0 ? (
            <div className="py-5 text-center text-xs text-slate-500 dark:text-slate-400">
              لا توجد عروض أسعار مسجلة بعد.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {recentQuotes.map(q => {
                const totalVal = q.totals?.total ?? totals(q.items || [], q.discount, q.tax).total;
                return (
                  <div key={q.id} className="flex items-center justify-between gap-2.5 py-2 text-xs">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900 dark:text-slate-100">
                        {q.supplier || 'مورد غير محدد'}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="font-mono-num">{q.no}</span> ·{' '}
                        <span className="font-mono-num">{q.rfq}</span> ·{' '}
                        <span className="font-mono-num">{q.date}</span>
                      </p>
                    </div>
                    <div className="shrink-0 text-left">
                      <p className="font-mono-num font-bold text-slate-900 dark:text-slate-100">
                        {fmt(totalVal)} {currencyLabel(q.currency)}
                      </p>
                      {q.awarded && (
                        <p className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">مرّسى</p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
