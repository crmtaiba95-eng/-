import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ClipboardList,
  FileSpreadsheet,
  Package,
  Receipt,
  Search,
  Tag,
  Users
} from 'lucide-react';
import { useERP } from '../context/ERPContext';
import type { PageId } from '../types/erp';
import { supplierInvoiceMatch } from '../lib/utils';

interface SearchEntry {
  id: string;
  type: string;
  title: string;
  detail: string;
  page: PageId;
  searchText: string;
}

export const GlobalSearch: React.FC = () => {
  const { db, globalSearchOpen, setGlobalSearchOpen, navigate } = useERP();
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (globalSearchOpen) {
      setQuery('');
      setSelectedIdx(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [globalSearchOpen]);

  const results = useMemo<SearchEntry[]>(() => {
    const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    if (query.trim().length < 2) return [];
    const list: SearchEntry[] = [];

    const check = (fields: (string | number | undefined)[]) => {
      const hay = fields.filter(Boolean).join(' ').toLocaleLowerCase();
      return terms.every(t => hay.includes(t));
    };

    for (const s of db.suppliers || []) {
      if (check([s.name, s.category, s.contact, s.phone, s.email, s.location, s.taxId])) {
        list.push({
          id: s.id,
          type: 'مورد',
          title: s.name,
          detail: [s.category, s.contact, s.phone].filter(Boolean).join(' · '),
          page: 'suppliers',
          searchText: query.trim()
        });
      }
    }
    for (const r of db.requests || []) {
      if (check([r.rfq, r.title, r.dept, r.status, r.approvalStatus])) {
        list.push({
          id: r.id,
          type: 'طلب شراء',
          title: r.title,
          detail: [r.rfq, r.dept, r.status].filter(Boolean).join(' · '),
          page: 'requests',
          searchText: query.trim()
        });
      }
    }
    for (const q of db.quotes || []) {
      if (check([q.rfq, q.no, q.supplier, q.currency, q.date])) {
        list.push({
          id: q.id,
          type: 'عرض سعر',
          title: q.supplier,
          detail: [q.no, q.rfq, q.date, q.currency].filter(Boolean).join(' · '),
          page: 'archive',
          searchText: query.trim()
        });
      }
    }
    for (const p of db.purchaseOrders || []) {
      if (check([p.poNumber, p.supplier, p.rfq, p.quoteNo, p.status])) {
        list.push({
          id: p.id,
          type: 'أمر شراء',
          title: p.poNumber,
          detail: [p.supplier, p.rfq, p.status].filter(Boolean).join(' · '),
          page: 'orders',
          searchText: query.trim()
        });
      }
    }
    for (const inv of db.purchaseInvoices || []) {
      const po = (db.purchaseOrders || []).find(p => p.id === inv.poId);
      const status = supplierInvoiceMatch(db, inv, po).flags.join(' · ');
      if (check([inv.invoiceNumber, inv.supplier, inv.poNumber, inv.invoiceDate, status])) {
        list.push({
          id: inv.id,
          type: 'فاتورة مورد',
          title: inv.invoiceNumber,
          detail: [inv.supplier, inv.poNumber, status].filter(Boolean).join(' · '),
          page: 'invoices',
          searchText: query.trim()
        });
      }
    }
    for (const c of db.catalog || []) {
      if (check([c.sku, c.name, c.category, c.unit])) {
        list.push({
          id: c.id,
          type: 'صنف',
          title: c.name,
          detail: [c.sku, c.unit, c.category].filter(Boolean).join(' · '),
          page: 'catalog',
          searchText: query.trim()
        });
      }
    }
    for (const it of db.inventoryItems || []) {
      if (check([it.name, it.unit])) {
        list.push({
          id: it.id,
          type: 'مخزون',
          title: it.name,
          detail: [it.unit, `الرصيد: ${Number(it.stock) || 0}`].join(' · '),
          page: 'inventory',
          searchText: query.trim()
        });
      }
    }
    return list.slice(0, 30);
  }, [db, query]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [results.length]);

  if (!globalSearchOpen) return null;

  const openResult = (entry: SearchEntry) => {
    setGlobalSearchOpen(false);
    navigate(entry.page, { searchQuery: entry.searchText, highlightId: entry.id });
  };

  const iconForPage = (p: PageId) => {
    switch (p) {
      case 'suppliers':
        return <Users className="h-4 w-4" />;
      case 'requests':
        return <ClipboardList className="h-4 w-4" />;
      case 'archive':
        return <Archive className="h-4 w-4" />;
      case 'orders':
        return <Receipt className="h-4 w-4" />;
      case 'invoices':
        return <FileSpreadsheet className="h-4 w-4" />;
      case 'catalog':
        return <Tag className="h-4 w-4" />;
      default:
        return <Package className="h-4 w-4" />;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 px-4 pt-[12vh] backdrop-blur-xs"
      role="presentation"
      onClick={e => {
        if (e.target === e.currentTarget) setGlobalSearchOpen(false);
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label="البحث الشامل"
        className="flex max-h-[70vh] w-full max-w-lg flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center gap-2.5 border-b border-slate-200 px-3.5 py-2.5 dark:border-slate-800">
          <Search className="h-4 w-4 shrink-0 text-blue-600" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setGlobalSearchOpen(false);
              } else if (e.key === 'ArrowDown' && results.length) {
                e.preventDefault();
                setSelectedIdx(i => (i + 1) % results.length);
              } else if (e.key === 'ArrowUp' && results.length) {
                e.preventDefault();
                setSelectedIdx(i => (i - 1 + results.length) % results.length);
              } else if (e.key === 'Enter' && results[selectedIdx]) {
                e.preventDefault();
                openResult(results[selectedIdx]);
              }
            }}
            placeholder="ابحث عن مورد، طلب، عرض، أمر شراء، فاتورة، أو صنف..."
            className="w-full bg-transparent text-xs text-slate-900 outline-none placeholder:text-slate-400 dark:text-slate-100"
          />
        </div>

        <div className="flex-1 overflow-y-auto p-1.5">
          {query.trim().length < 2 ? (
            <p className="py-5 text-center text-xs text-slate-400">اكتب حرفين على الأقل لبدء البحث الشامل</p>
          ) : results.length === 0 ? (
            <p className="py-5 text-center text-xs text-slate-400">لا توجد نتائج مطابقة لـ «{query}»</p>
          ) : (
            results.map((entry, idx) => (
              <button
                key={`${entry.page}-${entry.id}`}
                type="button"
                onClick={() => openResult(entry)}
                className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-right transition-colors ${
                  idx === selectedIdx
                    ? 'bg-blue-50 text-slate-900 dark:bg-blue-950/60 dark:text-slate-100'
                    : 'text-slate-700 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/70'
                }`}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-slate-100 text-blue-700 dark:bg-slate-800 dark:text-blue-400">
                  {iconForPage(entry.page)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold">{entry.title}</span>
                  <span className="block truncate text-[11px] text-slate-500 dark:text-slate-400">
                    {entry.type} · {entry.detail}
                  </span>
                </span>
              </button>
            ))
          )}
        </div>

        <div className="flex items-center gap-4 border-t border-slate-200 bg-slate-50 px-3.5 py-1.5 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
          <span>↑↓ للتنقل</span>
          <span>Enter للفتح</span>
          <span>Esc للإغلاق</span>
        </div>
      </section>
    </div>
  );
};
