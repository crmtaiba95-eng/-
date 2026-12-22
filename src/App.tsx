import React from 'react';
import { ERPProvider, useERP } from './context/ERPContext';
import { AuthGate } from './components/AuthGate';
import { DialogModal } from './components/DialogModal';
import { GlobalSearch } from './components/GlobalSearch';
import { Layout } from './components/Layout';
import { PurchaseRequestModal } from './components/PurchaseRequestModal';
import { ArchivePage } from './pages/ArchivePage';
import { CatalogPage } from './pages/CatalogPage';
import { ComparePage } from './pages/ComparePage';
import { DashboardPage } from './pages/DashboardPage';
import { EvaluationPage } from './pages/EvaluationPage';
import { InventoryPage } from './pages/InventoryPage';
import { InvoicesPage } from './pages/InvoicesPage';
import { OrdersPage } from './pages/OrdersPage';
import { QuotePage } from './pages/QuotePage';
import { ReportsPage } from './pages/ReportsPage';
import { RequestsPage } from './pages/RequestsPage';
import { SettingsPage } from './pages/SettingsPage';
import { SuppliersPage } from './pages/SuppliersPage';

const ActivePage: React.FC = () => {
  const { page } = useERP();
  switch (page) {
    case 'dashboard':
      return <DashboardPage />;
    case 'suppliers':
      return <SuppliersPage />;
    case 'requests':
      return <RequestsPage />;
    case 'quote':
      return <QuotePage />;
    case 'compare':
      return <ComparePage />;
    case 'orders':
      return <OrdersPage />;
    case 'invoices':
      return <InvoicesPage />;
    case 'inventory':
      return <InventoryPage />;
    case 'catalog':
      return <CatalogPage />;
    case 'archive':
      return <ArchivePage />;
    case 'evaluation':
      return <EvaluationPage />;
    case 'reports':
      return <ReportsPage />;
    case 'settings':
      return <SettingsPage />;
    default:
      return <DashboardPage />;
  }
};

const AppShell: React.FC = () => {
  const { isAuthenticated } = useERP();

  return (
    <>
      {!isAuthenticated ? (
        <AuthGate />
      ) : (
        <Layout>
          <ActivePage />
        </Layout>
      )}
      <PurchaseRequestModal />
      <GlobalSearch />
      <DialogModal />
    </>
  );
};

export default function App() {
  return (
    <ERPProvider>
      <AppShell />
    </ERPProvider>
  );
}
