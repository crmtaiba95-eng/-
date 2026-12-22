import React, { useState } from 'react';
import {
  Archive,
  BarChart3,
  ClipboardList,
  FileSpreadsheet,
  GitCompareArrows,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Plus,
  Receipt,
  Search,
  Settings,
  Star,
  Sun,
  Tag,
  Users,
  X
} from 'lucide-react';
import { useERP } from '../context/ERPContext';
import type { PageId } from '../types/erp';
import { brandInitials, isInventoryLowStock, safeImg } from '../lib/utils';

const PAGE_TITLES: Record<PageId, string> = {
  dashboard: 'لوحة التحكم',
  suppliers: 'الموردون',
  requests: 'طلبات الشراء',
  quote: 'عروض الأسعار',
  compare: 'مقارنة الأسعار',
  orders: 'أوامر الشراء',
  invoices: 'فواتير الموردين',
  inventory: 'المخزون',
  catalog: 'دليل الأصناف',
  archive: 'الأرشيف',
  evaluation: 'تقييم الموردين',
  reports: 'التقارير والتوفير',
  settings: 'إعدادات الشركة'
};

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    db,
    page,
    navigate,
    lockApp,
    darkMode,
    toggleDarkMode,
    compactSidebar,
    toggleCompactSidebar,
    setGlobalSearchOpen,
    openRequestModal,
    toastMsg
  } = useERP();

  const [mobileOpen, setMobileOpen] = useState(false);

  const openRequestsCount = (db.requests || []).filter(r => r.status !== 'تمت الترسية').length;
  const activeInvoicesCount = (db.purchaseInvoices || []).filter(i => !i.cancelledAt).length;
  const lowInventoryCount = (db.inventoryItems || []).filter(isInventoryLowStock).length;

  const navGroups: {
    group: string;
    items: { id: PageId; label: string; icon: React.ReactNode; badge?: number }[];
  }[] = [
    {
      group: 'مساحة العمل',
      items: [{ id: 'dashboard', label: 'لوحة التحكم', icon: <LayoutDashboard className="h-4 w-4 shrink-0" /> }]
    },
    {
      group: 'المشتريات',
      items: [
        { id: 'suppliers', label: 'الموردون', icon: <Users className="h-4 w-4 shrink-0" />, badge: db.suppliers.length },
        { id: 'requests', label: 'طلبات الشراء', icon: <ClipboardList className="h-4 w-4 shrink-0" />, badge: openRequestsCount },
        { id: 'quote', label: 'عروض الأسعار', icon: <Plus className="h-4 w-4 shrink-0" /> },
        { id: 'compare', label: 'مقارنة الأسعار', icon: <GitCompareArrows className="h-4 w-4 shrink-0" /> },
        { id: 'orders', label: 'أوامر الشراء', icon: <Receipt className="h-4 w-4 shrink-0" />, badge: db.purchaseOrders.length },
        { id: 'invoices', label: 'فواتير الموردين', icon: <FileSpreadsheet className="h-4 w-4 shrink-0" />, badge: activeInvoicesCount }
      ]
    },
    {
      group: 'المستودعات',
      items: [
        { id: 'inventory', label: 'المخزون', icon: <Package className="h-4 w-4 shrink-0" />, badge: lowInventoryCount },
        { id: 'catalog', label: 'دليل الأصناف', icon: <Tag className="h-4 w-4 shrink-0" />, badge: db.catalog.length }
      ]
    },
    {
      group: 'الإدارة والتقارير',
      items: [
        { id: 'archive', label: 'الأرشيف', icon: <Archive className="h-4 w-4 shrink-0" />, badge: db.quotes.length },
        { id: 'evaluation', label: 'تقييم الموردين', icon: <Star className="h-4 w-4 shrink-0" /> },
        { id: 'reports', label: 'التقارير والتوفير', icon: <BarChart3 className="h-4 w-4 shrink-0" /> },
        { id: 'settings', label: 'إعدادات الشركة', icon: <Settings className="h-4 w-4 shrink-0" /> }
      ]
    }
  ];

  const brandName = (db.settings?.companyName || '').trim() || 'نظام إدارة المشتريات';
  const logoSrc = safeImg(db.settings?.logo);

  const handleNavClick = (id: PageId) => {
    navigate(id);
    setMobileOpen(false);
  };

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/50 md:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 right-0 z-40 flex flex-col border-l border-slate-800 bg-slate-900 text-slate-200 transition-transform duration-200 md:sticky md:top-0 md:h-screen md:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : 'translate-x-full'
        } ${compactSidebar ? 'md:w-[60px]' : 'w-56'}`}
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-3 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md bg-slate-100 text-xs font-bold text-slate-900">
              {logoSrc ? (
                <img src={logoSrc} alt={brandName} className="h-full w-full object-contain" />
              ) : (
                brandInitials(db.settings?.companyName)
              )}
            </div>
            {!compactSidebar && (
              <div className="min-w-0">
                <p className="truncate text-xs font-bold text-white">{brandName}</p>
                <p className="truncate text-[10px] text-slate-400">المشتريات والمخزون</p>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white md:hidden"
            aria-label="إغلاق القائمة"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-2.5 overflow-y-auto px-2.5 py-2.5" aria-label="التنقل الرئيسي">
          {navGroups.map(grp => (
            <div key={grp.group}>
              {!compactSidebar && (
                <p className="mb-1 px-2 text-[10px] font-semibold text-slate-400">{grp.group}</p>
              )}
              <div className="space-y-0.5">
                {grp.items.map(item => {
                  const active = page === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={item.label}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => handleNavClick(item.id)}
                      className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-blue-700 font-semibold text-white'
                          : 'font-medium text-slate-300 hover:bg-slate-800 hover:text-white'
                      } ${compactSidebar ? 'justify-center' : ''}`}
                    >
                      {item.icon}
                      {!compactSidebar && <span className="flex-1 truncate text-right">{item.label}</span>}
                      {!compactSidebar && item.badge !== undefined && (
                        <span className="font-mono-num text-[10px] text-slate-400">
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          {/* Mobile quick actions so mobile users never lose shortcuts */}
          <div className="space-y-1.5 border-t border-slate-800 pt-3 md:hidden">
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                openRequestModal(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg bg-slate-800 px-3 py-2 text-xs font-semibold text-white"
            >
              <Plus className="h-4 w-4" />
              طلب شراء جديد
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                navigate('quote', { quoteId: null });
              }}
              className="flex w-full items-center gap-2 rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white"
            >
              <Plus className="h-4 w-4" />
              إدخال عرض سعر
            </button>
          </div>
        </nav>

        <div className="border-t border-slate-800 p-2.5">
          <button
            type="button"
            onClick={() => void lockApp()}
            title="تسجيل الخروج"
            className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs font-semibold text-slate-300 transition-colors hover:bg-slate-800 hover:text-white ${
              compactSidebar ? 'justify-center' : ''
            }`}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!compactSidebar && <span>تسجيل الخروج</span>}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-12 items-center justify-between gap-3 border-b border-slate-200 bg-white px-3 dark:border-slate-800 dark:bg-slate-900 md:px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                if (window.innerWidth < 768) setMobileOpen(o => !o);
                else toggleCompactSidebar();
              }}
              aria-label="تبديل القائمة الجانبية"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="truncate text-xs text-slate-500 dark:text-slate-400">
              <span className="hidden sm:inline">{brandName}</span>
              <span className="mx-1.5 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-slate-900 dark:text-slate-100">{PAGE_TITLES[page]}</span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setGlobalSearchOpen(true)}
              aria-label="بحث شامل"
              className="flex h-8 items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">بحث في النظام...</span>
              <kbd dir="ltr" className="hidden rounded border border-slate-200 bg-white px-1 py-0.5 text-[10px] text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 lg:inline">
                Ctrl K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => openRequestModal(null)}
              className="hidden h-8 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 md:inline-flex whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              طلب شراء
            </button>

            <button
              type="button"
              onClick={() => navigate('quote', { quoteId: null })}
              className="hidden h-8 items-center gap-1 rounded-md bg-blue-700 px-2.5 text-xs font-semibold text-white hover:bg-blue-800 md:inline-flex whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              عرض سعر
            </button>

            <button
              type="button"
              onClick={toggleDarkMode}
              aria-label={darkMode ? 'التبديل للوضع الفاتح' : 'التبديل للوضع الداكن'}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-3 md:p-4 lg:p-5">{children}</main>
      </div>

      {/* Live Toast */}
      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-5 z-50 rounded-lg border border-slate-700 bg-slate-900 px-4 py-3 text-xs font-medium text-white shadow-lg dark:border-slate-600"
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
};
