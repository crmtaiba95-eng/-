import React, { useMemo, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { useERP } from '../context/ERPContext';
import {
  convertCurrency,
  currencyLabel,
  downloadCSV,
  fmt,
  getReceivedQuantity,
  isInventoryLowStock,
  totals
} from '../lib/utils';
import { printHtmlTableReport } from '../lib/print';

type ReportTab = 'spend' | 'pending_po' | 'stock' | 'issues' | 'savings';

export const ReportsPage: React.FC = () => {
  const { db } = useERP();
  const [tab, setTab] = useState<ReportTab>('spend');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const baseCur = db.fx?.base || 'USD';

  const inRange = (d?: string) => {
    const val = String(d || '');
    if (fromDate && val < fromDate) return false;
    if (toDate && val > toDate) return false;
    return true;
  };

  // Report 1: Spend by supplier
  const spendRows = useMemo(() => {
    const bySup = new Map<string, { supplier: string; count: number; totalBase: number }>();
    for (const po of db.purchaseOrders || []) {
      if (po.approvalStatus === 'مرفوض' || !inRange(po.date)) continue;
      const t = po.totals?.total ?? totals(po.items || [], po.discount, po.tax).total;
      const conv = convertCurrency(t, po.currency, baseCur, db.fx, po.fxSnapshot?.ratesToUSD);
      const cur = bySup.get(po.supplier) || { supplier: po.supplier, count: 0, totalBase: 0 };
      cur.count += 1;
      cur.totalBase += Number.isFinite(conv) ? conv : 0;
      bySup.set(po.supplier, cur);
    }
    return [...bySup.values()].sort((a, b) => b.totalBase - a.totalBase);
  }, [baseCur, db.fx, db.purchaseOrders, fromDate, toDate]); // eslint-disable-line react-hooks/exhaustive-deps

  // Report 2: Pending POs
  const pendingPoRows = useMemo(() => {
    return (db.purchaseOrders || [])
      .filter(p => p.approvalStatus === 'معتمد' && p.status !== 'مستلم بالكامل' && inRange(p.date))
      .map(p => {
        const ordered = (p.items || []).reduce((s, it) => s + (Number(it.qty) || 0), 0);
        const rec = (p.items || []).reduce((s, _, idx) => s + getReceivedQuantity(db, p, idx), 0);
        return {
          poNumber: p.poNumber,
          supplier: p.supplier,
          date: p.date,
          expectedDate: p.expectedDate || '—',
          ordered,
          rec,
          remaining: Math.max(0, ordered - rec)
        };
      });
  }, [db, fromDate, toDate]); // eslint-disable-line react-hooks/exhaustive-deps

  // Report 3: Stock balances
  const stockRows = useMemo(
    () =>
      (db.inventoryItems || []).map(i => ({
        name: i.name,
        unit: i.unit,
        stock: i.stock,
        minStock: i.minStock,
        status: i.stock <= 0 ? 'نفد' : isInventoryLowStock(i) ? 'منخفض' : 'متوفر'
      })),
    [db.inventoryItems]
  );

  // Report 4: Issues by department
  const issueDeptRows = useMemo(() => {
    const byDept = new Map<string, { dept: string; vouchers: number; units: number }>();
    for (const v of db.inventoryIssues || []) {
      if (!inRange(v.date)) continue;
      const cur = byDept.get(v.department) || { dept: v.department, vouchers: 0, units: 0 };
      cur.vouchers += 1;
      cur.units += (v.items || []).reduce((s, it) => s + (Number(it.quantity) || 0), 0);
      byDept.set(v.department, cur);
    }
    return [...byDept.values()].sort((a, b) => b.units - a.units);
  }, [db.inventoryIssues, fromDate, toDate]); // eslint-disable-line react-hooks/exhaustive-deps

  // Report 5: Negotiation Savings (Highest bid vs Awarded bid per RFQ)
  const savingsRows = useMemo(() => {
    const byRfq = new Map<string, typeof db.quotes>();
    for (const q of db.quotes || []) {
      if (!q.rfq || !inRange(q.date)) continue;
      const arr = byRfq.get(q.rfq) || [];
      arr.push(q);
      byRfq.set(q.rfq, arr);
    }
    const list: {
      rfq: string;
      winner: string;
      bidsCount: number;
      highest: number;
      awarded: number;
      savings: number;
    }[] = [];

    for (const [rfq, quotes] of byRfq.entries()) {
      const winner = quotes.find(q => q.awarded);
      if (!winner || quotes.length < 2) continue;
      const vals = quotes.map(q => {
        const t = q.totals?.total ?? totals(q.items || [], q.discount, q.tax).total;
        return convertCurrency(t, q.currency, baseCur, db.fx, q.fxSnapshot?.ratesToUSD);
      });
      const highest = Math.max(...vals.filter(Number.isFinite));
      const winVal = convertCurrency(
        winner.totals?.total ?? totals(winner.items || [], winner.discount, winner.tax).total,
        winner.currency,
        baseCur,
        db.fx,
        winner.fxSnapshot?.ratesToUSD
      );
      if (Number.isFinite(highest) && Number.isFinite(winVal)) {
        list.push({
          rfq,
          winner: winner.supplier,
          bidsCount: quotes.length,
          highest,
          awarded: winVal,
          savings: Math.max(0, highest - winVal)
        });
      }
    }
    return list;
  }, [baseCur, db.fx, db.quotes, fromDate, toDate]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeTableData = useMemo((): {
    title: string;
    headers: string[];
    rows: (string | number)[][];
    filename: string;
  } => {
    if (tab === 'spend') {
      return {
        title: `المشتريات حسب المورد (${currencyLabel(baseCur)})`,
        headers: ['المورد', 'عدد الأوامر', `إجمالي المشتريات (${currencyLabel(baseCur)})`],
        rows: spendRows.map(r => [r.supplier, r.count, fmt(r.totalBase)]),
        filename: 'spend-by-supplier.csv'
      };
    }
    if (tab === 'pending_po') {
      return {
        title: 'أوامر شراء بانتظار الاستلام',
        headers: ['رقم الأمر', 'المورد', 'تاريخ الأمر', 'الاستلام المتوقع', 'المطلوب', 'المستلم', 'المتبقي'],
        rows: pendingPoRows.map(r => [r.poNumber, r.supplier, r.date, r.expectedDate, fmt(r.ordered), fmt(r.rec), fmt(r.remaining)]),
        filename: 'pending-pos.csv'
      };
    }
    if (tab === 'stock') {
      return {
        title: 'أرصدة المخزون الحالية',
        headers: ['الصنف', 'الوحدة', 'الرصيد المتاح', 'الحد الأدنى', 'الحالة'],
        rows: stockRows.map(r => [r.name, r.unit, fmt(r.stock), r.minStock, r.status]),
        filename: 'inventory-balances.csv'
      };
    }
    if (tab === 'issues') {
      return {
        title: 'الصرف المخزني حسب القسم',
        headers: ['القسم المستفيد', 'عدد أذونات التسليم', 'إجمالي الوحدات المصروفة'],
        rows: issueDeptRows.map(r => [r.dept, r.vouchers, fmt(r.units)]),
        filename: 'issues-by-department.csv'
      };
    }
    return {
      title: `تقرير التوفير والترسيات (${currencyLabel(baseCur)})`,
      headers: ['RFQ', 'المورد الفائز', 'عدد العروض', 'أعلى عرض', 'قيمة الترسية', 'التوفير المحقق'],
      rows: savingsRows.map(r => [r.rfq, r.winner, r.bidsCount, fmt(r.highest), fmt(r.awarded), fmt(r.savings)]),
      filename: 'procurement-savings.csv'
    };
  }, [baseCur, issueDeptRows, pendingPoRows, savingsRows, spendRows, stockRows, tab]);

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">التقارير التشغيلية وتحليل التوفير</h1>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            تقارير تحليلية شاملة قابلة للطباعة أو التصدير بصيغة CSV
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => downloadCSV(activeTableData.headers, activeTableData.rows, activeTableData.filename)}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Download className="h-3.5 w-3.5" />
            تصدير CSV
          </button>
          <button
            type="button"
            onClick={() =>
              printHtmlTableReport(
                activeTableData.title,
                fromDate || toDate ? `الفترة: ${fromDate || '...'} إلى ${toDate || '...'}` : 'جميع الفترات',
                activeTableData.headers,
                activeTableData.rows,
                db.settings
              )
            }
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-blue-700 px-3 py-1.5 font-semibold text-white hover:bg-blue-800"
          >
            <Printer className="h-3.5 w-3.5" />
            طباعة التقرير
          </button>
        </div>
      </div>

      {/* Filters & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white p-2.5 text-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap gap-1">
          {(
            [
              { id: 'spend', label: 'المشتريات حسب المورد' },
              { id: 'pending_po', label: 'أوامر بانتظار الاستلام' },
              { id: 'stock', label: 'أرصدة المخزون' },
              { id: 'issues', label: 'الصرف حسب القسم' },
              { id: 'savings', label: 'التوفير والترسيات' }
            ] as const
          ).map(t => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                tab === t.id
                  ? 'bg-blue-700 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <input
            type="date"
            dir="ltr"
            value={fromDate}
            onChange={e => setFromDate(e.target.value)}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono-num dark:border-slate-700 dark:bg-slate-800"
          />
          <span className="text-slate-400">إلى</span>
          <input
            type="date"
            dir="ltr"
            value={toDate}
            onChange={e => setToDate(e.target.value)}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono-num dark:border-slate-700 dark:bg-slate-800"
          />
        </div>
      </div>

      {/* Report Table */}
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white p-3.5 text-xs dark:border-slate-800 dark:bg-slate-900">
        <h2 className="mb-2.5 text-xs font-bold text-slate-900 dark:text-slate-100">{activeTableData.title}</h2>
        <table className="w-full text-right">
          <thead>
            <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800">
              {activeTableData.headers.map(h => (
                <th key={h} className="pb-1.5">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {activeTableData.rows.length === 0 ? (
              <tr>
                <td colSpan={activeTableData.headers.length} className="py-6 text-center text-slate-500">
                  لا توجد بيانات مطابقة ضمن هذا التقرير.
                </td>
              </tr>
            ) : (
              activeTableData.rows.map((r, i) => (
                <tr key={i} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                  {r.map((cell, j) => (
                    <td key={j} className={`py-1.5 ${j > 0 ? 'font-mono-num' : 'font-semibold'}`}>
                      {cell}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
