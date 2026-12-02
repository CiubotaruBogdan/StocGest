import React, { useCallback, useEffect, useState } from 'react';
import { useRef } from 'react';
import { apiFetch, ApiError } from './api/client';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { useBarcodeScanner } from './hooks/useBarcodeScanner';
import { useSoundFeedback } from './hooks/useSoundFeedback';
import { AppPage, BarcodeFormat, GlobalOption, Product, Warehouse } from './types';
import { Layout } from './components/Layout';
import { ProductFormModal } from './components/ProductFormModal';
import { StockOperationModal, StockOpType } from './components/StockOperationModal';
import { LabelPrintModal } from './components/LabelPrintModal';
import { LoginPage } from './pages/LoginPage';
import { SetupWizardPage } from './pages/SetupWizardPage';
import { ForcePasswordChangePage } from './pages/ForcePasswordChangePage';
import { DashboardPage } from './pages/DashboardPage';
import { ScannerPage, ScanResultState } from './pages/ScannerPage';
import { WarehousesPage } from './pages/WarehousesPage';
import { PersonsPage, AuditScanHandler } from './pages/PersonsPage';
import { VerifierPortalPage } from './pages/VerifierPortalPage';
import { ProductsPage } from './pages/ProductsPage';
import { BarcodeGeneratorPage } from './pages/BarcodeGeneratorPage';
import { GlobalOptionsPage } from './pages/GlobalOptionsPage';
import { MovementsPage } from './pages/MovementsPage';
import { AdminPage } from './pages/AdminPage';
import { CompliancePage } from './pages/CompliancePage';
import { AuditPage } from './pages/AuditPage';

const MainApp: React.FC = () => {
  const { user, loading, setupCompleted, settings, refreshSession, refreshSetupStatus } = useAuth();
  const { playSuccess, playError } = useSoundFeedback();

  const [activePage, setActivePage] = useState<AppPage>('dashboard');
  const [installerOpen, setInstallerOpen] = useState(false);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [globalOptions, setGlobalOptions] = useState<GlobalOption[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [soundEnabled, setSoundEnabled] = useState(true);

  // Global scanner result state
  const [scanState, setScanState] = useState<ScanResultState>({ status: 'idle', code: '' });

  // Modals
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [prefillBarcode, setPrefillBarcode] = useState<string | undefined>(undefined);
  const [printProduct, setPrintProduct] = useState<Product | null>(null);
  const [stockModal, setStockModal] = useState<{
    product: Product;
    type: StockOpType;
    warehouseId?: number;
  } | null>(null);
  const [personsModalOpen, setPersonsModalOpen] = useState(false);
  const auditScanHandlerRef = useRef<AuditScanHandler | null>(null);

  const registerAuditScanHandler = useCallback((handler: AuditScanHandler | null) => {
    auditScanHandlerRef.current = handler;
  }, []);

  const loadCoreData = useCallback(async () => {
    if (!user) return;
    try {
      const [whRes, optRes, prodRes] = await Promise.all([
        apiFetch<{ warehouses: Warehouse[] }>('/api/warehouses'),
        apiFetch<{ options: GlobalOption[] }>('/api/global-options'),
        apiFetch<{ products: Product[] }>('/api/products'),
      ]);
      setWarehouses(whRes.warehouses);
      setGlobalOptions(optRes.options);
      setProducts(prodRes.products);
    } catch {
      // ignore transient errors
    }
  }, [user]);

  useEffect(() => {
    loadCoreData();
  }, [loadCoreData]);

  // Execute barcode lookup against backend
  const handleBarcodeScan = useCallback(
    async (rawCode: string, source: 'hid' | 'serial' | 'manual' = 'hid') => {
      const code = rawCode.trim();
      if (!code || !user) return;

      // If an active person inventory checklist is open, route scans straight into the checklist!
      if (auditScanHandlerRef.current) {
        await auditScanHandlerRef.current(code, source);
        return;
      }

      setActivePage('scanner');
      setScanState({ status: 'loading', code, source });

      try {
        const res = await apiFetch<{
          found: boolean;
          product: Product;
          serial_unit?: ProductSerialUnit | null;
          scanned_at: string;
        }>(
          `/api/products/scan/${encodeURIComponent(code)}?source=${source}`
        );
        if (soundEnabled) playSuccess();
        setScanState({
          status: 'found',
          code,
          source,
          scannedAt: res.scanned_at,
          product: res.product,
          serialUnit: res.serial_unit || null,
        });
      } catch (err: unknown) {
        if (soundEnabled) playError();
        const message =
          err instanceof ApiError
            ? err.message
            : `EROARE: Produsul cu codul de bare "${code}" nu este introdus în aplicație!`;
        setScanState({
          status: 'error',
          code,
          source,
          scannedAt: new Date().toISOString(),
          errorMessage: message,
        });
      }
    },
    [user, soundEnabled, playSuccess, playError]
  );

  // Global USB HID + Web Serial listener active whenever logged in and no form modal is open
  const scannerHook = useBarcodeScanner({
    enabled: Boolean(user) && !installerOpen && !productModalOpen && !stockModal && !personsModalOpen,
    onScan: (code, source) => handleBarcodeScan(code, source),
  });

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-night-bg text-slate-400 text-sm">
        Se încarcă StocGest...
      </div>
    );
  }

  // Automatic Platform Installer Walkthrough on fresh on-premises deployment
  // When platform is not initialized yet, first authenticate with admin / admin, then open Installer
  if (!setupCompleted) {
    if (!user) {
      return <LoginPage />;
    }
    return (
      <SetupWizardPage
        isInitialInstall={true}
        onCompleted={async () => {
          await refreshSetupStatus();
          await refreshSession();
          await loadCoreData();
        }}
      />
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  // Force mandatory strong password change for any user whose password must be updated
  if (user.must_change_password) {
    return <ForcePasswordChangePage />;
  }

  // Re-open Platform Installer Walkthrough by Administrator anytime
  if (installerOpen && user?.role === 'administrator') {
    return (
      <SetupWizardPage
        isInitialInstall={false}
        onClose={() => setInstallerOpen(false)}
        onCompleted={async () => {
          setInstallerOpen(false);
          await refreshSession();
          await loadCoreData();
        }}
      />
    );
  }

  // Dedicated simplified portal for Verificator (Comisie inventar) role!
  if (user.role === 'verificator') {
    return (
      <VerifierPortalPage
        standalone={true}
        soundEnabled={soundEnabled}
        onToggleSound={() => setSoundEnabled((v) => !v)}
        serialConnected={scannerHook.serialConnected}
        serialError={scannerHook.serialError}
        webSerialSupported={scannerHook.webSerialSupported}
        onConnectSerial={(baud) => scannerHook.connectSerial(baud)}
        onDisconnectSerial={() => scannerHook.disconnectSerial()}
        registerScanHandler={registerAuditScanHandler}
      />
    );
  }

  const openNewProductModal = (barcode?: string) => {
    setEditingProduct(null);
    setPrefillBarcode(barcode);
    setProductModalOpen(true);
  };

  const openEditProductModal = (product: Product) => {
    setEditingProduct(product);
    setPrefillBarcode(undefined);
    setProductModalOpen(true);
  };

  const refreshAndSyncScan = async () => {
    await loadCoreData();
    if (scanState.status === 'found' && scanState.code) {
      try {
        const res = await apiFetch<{ product: Product }>(
          `/api/products/scan/${encodeURIComponent(scanState.code)}?source=refresh`
        );
        setScanState((prev) => ({ ...prev, product: res.product }));
      } catch {
        // ignore
      }
    }
  };

  const defaultFormat = (['CODE128', 'EAN13', 'CODE39', 'QR'].includes(
    settings.barcode_default_format
  )
    ? settings.barcode_default_format
    : 'CODE128') as BarcodeFormat;

  return (
    <Layout
      activePage={activePage}
      onNavigate={setActivePage}
      onQuickScan={(code) => handleBarcodeScan(code, 'manual')}
      scannerActive={Boolean(user) && !productModalOpen && !stockModal && !personsModalOpen}
    >
      {activePage === 'dashboard' && (
        <DashboardPage
          onNavigate={setActivePage}
          onOpenNewProduct={() => openNewProductModal()}
        />
      )}

      {activePage === 'scanner' && (
        <ScannerPage
          scanState={scanState}
          onTriggerScan={handleBarcodeScan}
          onClearScan={() => setScanState({ status: 'idle', code: '' })}
          soundEnabled={soundEnabled}
          onToggleSound={() => setSoundEnabled((v) => !v)}
          serialConnected={scannerHook.serialConnected}
          serialError={scannerHook.serialError}
          webSerialSupported={scannerHook.webSerialSupported}
          onConnectSerial={(baud) => scannerHook.connectSerial(baud)}
          onDisconnectSerial={() => scannerHook.disconnectSerial()}
          warehouses={warehouses}
          onQuickCreateFromBarcode={(code) => openNewProductModal(code)}
          onEditProduct={openEditProductModal}
          onPrintLabel={(p) => setPrintProduct(p)}
          onStockOp={(p, type) => setStockModal({ product: p, type })}
        />
      )}

      {activePage === 'warehouses' && (
        <WarehousesPage
          warehouses={warehouses}
          allProducts={products}
          onRefreshAll={loadCoreData}
          onOpenStockOp={(p, type, whId) =>
            setStockModal({ product: p, type, warehouseId: whId })
          }
        />
      )}

      {activePage === 'persons' && (
        <PersonsPage
          warehouses={warehouses}
          products={products}
          onRefreshCore={loadCoreData}
          soundEnabled={soundEnabled}
          onToggleSound={() => setSoundEnabled((v) => !v)}
          serialConnected={scannerHook.serialConnected}
          serialError={scannerHook.serialError}
          webSerialSupported={scannerHook.webSerialSupported}
          onConnectSerial={(baud) => scannerHook.connectSerial(baud)}
          onDisconnectSerial={() => scannerHook.disconnectSerial()}
          registerAuditScanHandler={registerAuditScanHandler}
          onModalStateChange={setPersonsModalOpen}
        />
      )}

      {activePage === 'verifications' && (
        <VerifierPortalPage
          standalone={false}
          soundEnabled={soundEnabled}
          onToggleSound={() => setSoundEnabled((v) => !v)}
          serialConnected={scannerHook.serialConnected}
          serialError={scannerHook.serialError}
          webSerialSupported={scannerHook.webSerialSupported}
          onConnectSerial={(baud) => scannerHook.connectSerial(baud)}
          onDisconnectSerial={() => scannerHook.disconnectSerial()}
          registerScanHandler={registerAuditScanHandler}
        />
      )}

      {activePage === 'compliance' && (
        <CompliancePage
          warehouses={warehouses}
          products={products}
          onRefreshCore={loadCoreData}
        />
      )}

      {activePage === 'products' && (
        <ProductsPage
          products={products}
          warehouses={warehouses}
          globalOptions={globalOptions}
          onRefresh={loadCoreData}
          onNewProduct={() => openNewProductModal()}
          onEditProduct={openEditProductModal}
          onPrintLabel={(p) => setPrintProduct(p)}
          onStockOp={(p) => setStockModal({ product: p, type: 'IN' })}
        />
      )}

      {activePage === 'barcodes' && (
        <BarcodeGeneratorPage
          products={products}
          onRefresh={loadCoreData}
          onPrintLabel={(p) => setPrintProduct(p)}
          onCreateProductWithCode={(code) => openNewProductModal(code)}
        />
      )}

      {activePage === 'options' && (
        <GlobalOptionsPage options={globalOptions} onRefresh={loadCoreData} />
      )}

      {activePage === 'movements' && <MovementsPage warehouses={warehouses} />}

      {activePage === 'audit' && <AuditPage />}

      {activePage === 'admin' && (
        <AdminPage
          onOpenInstaller={() => setInstallerOpen(true)}
          onDataMutated={loadCoreData}
        />
      )}

      {/* Modals */}
      {productModalOpen && (
        <ProductFormModal
          product={editingProduct}
          prefillBarcode={prefillBarcode}
          globalOptions={globalOptions}
          warehouses={warehouses}
          defaultBarcodeFormat={defaultFormat}
          onClose={() => setProductModalOpen(false)}
          onSaved={async (saved) => {
            setProductModalOpen(false);
            await loadCoreData();
            if (activePage === 'scanner') {
              setScanState({
                status: 'found',
                code: saved.barcode,
                source: 'manual',
                scannedAt: new Date().toISOString(),
                product: saved,
              });
            }
          }}
        />
      )}

      {stockModal && (
        <StockOperationModal
          product={stockModal.product}
          warehouses={warehouses}
          initialType={stockModal.type}
          initialWarehouseId={stockModal.warehouseId}
          onClose={() => setStockModal(null)}
          onDone={async () => {
            setStockModal(null);
            await refreshAndSyncScan();
          }}
        />
      )}

      {printProduct && (
        <LabelPrintModal product={printProduct} onClose={() => setPrintProduct(null)} />
      )}
    </Layout>
  );
};

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <MainApp />
      </AuthProvider>
    </ThemeProvider>
  );
}
import { ProductSerialUnit } from './types';
