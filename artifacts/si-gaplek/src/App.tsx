import { Switch, Route, Router as WouterRouter, Redirect } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/lib/auth-context";
import Layout from "@/components/layout";
import { useIsMobile } from "@/hooks/use-mobile";
import LoginPage from "@/pages/login";
import DashboardPage from "@/pages/dashboard";
import BarangPage from "@/pages/master/barang";
import GudangPage from "@/pages/master/gudang";
import KategoriPage from "@/pages/master/kategori";
import SatuanPage from "@/pages/master/satuan";
import SupplierPage from "@/pages/master/supplier";
import DepartemenPage from "@/pages/master/departemen";
import LokasiPage from "@/pages/master/lokasi";
import BarangMasukPage from "@/pages/transaksi/masuk";
import BarangKeluarPage from "@/pages/transaksi/keluar";
import OpnamePage from "@/pages/transaksi/opname";
import ReturPage from "@/pages/transaksi/retur";
import AtkPage from "@/pages/transaksi/atk";
import MutasiPage from "@/pages/transaksi/mutasi";
import PenyesuaianPage from "@/pages/transaksi/penyesuaian";
import LaporanStokPage from "@/pages/laporan/stok";
import LaporanTransaksiPage from "@/pages/laporan/transaksi";
import LaporanPemasanganAksesorisPage from "@/pages/laporan/pemasangan-aksesoris";
import LaporanTeknisiPage from "@/pages/laporan/teknisi";
import LaporanNilaiPage from "@/pages/laporan/nilai";
import AuditLogPage from "@/pages/laporan/log";
import PenggunaPage from "@/pages/pengguna";
import NotFound from "@/pages/not-found";
import CabangDashboardPage from "@/pages/cabang/dashboard";
import CabangReceivePage from "@/pages/cabang/receive";
import CabangPemasanganPage from "@/pages/cabang/pemasangan";
import CabangTrackingPage from "@/pages/cabang/tracking";
import StokMaterialCabangPage from "@/pages/cabang/stok-material";
import SpiDashboardPage from "@/pages/spi/dashboard";
import SpiVerifikasiPage from "@/pages/spi/verifikasi";
import SpiGisPage from "@/pages/spi/gis";
import LaporanAuditSpiPage from "@/pages/spi/laporan-audit";
import AiAssistantPage from "@/pages/ai-assistant";
import PengaturanPage from "@/pages/pengaturan";
import GlobalSearch from "@/components/global-search";
import ErrorBoundary from "@/components/error-boundary";
import { Loader2 } from "lucide-react";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      staleTime: 30_000,
    },
  },
});

import QuickMaterialScanPage from "@/pages/cabang/quick-material-scan";
import PwaCabangPage from "@/pages/cabang/pwa-cabang-page";

function AppRouter() {
  const { user, loading } = useAuth();
  const isMobile = useIsMobile();

  // Detect PWA / Mobile mode:
  // 1. Mobile viewport (screen width < 768px)
  // 2. Standalone display-mode (installed PWA)
  // 3. Query param ?mode=pwa
  // 4. Dedicated routes /pwa or /app-cabang
  const isPwa =
    typeof window !== "undefined" &&
    (isMobile ||
      window.matchMedia("(display-mode: standalone)").matches ||
      new URLSearchParams(window.location.search).get("mode") === "pwa" ||
      window.location.pathname === "/pwa" ||
      window.location.pathname.startsWith("/app-cabang"));

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  const pwaEntry = user?.role === "SPI"
    ? <Redirect to="/spi/verifikasi?mode=pwa" replace />
    : <PwaCabangPage />;
  return (
    <Switch>
      {/* ── Dedicated PWA Routes ── */}
      <Route path="/pwa">{pwaEntry}</Route>
      <Route path="/app-cabang">{pwaEntry}</Route>

      {/* Public quick scan routes */}
      <Route path="/scan/material" component={QuickMaterialScanPage} />
      <Route path="/cabang/quick-material" component={QuickMaterialScanPage} />

      {/* ── When accessed on Mobile or PWA standalone mode, the default URL "/" renders the PWA Monitoring Aksesoris ── */}
      {isPwa && <Route path="/">{pwaEntry}</Route>}

      {!user ? (
        <Switch>
          <Route path="/login" component={LoginPage} />
          <Route><Redirect to="/login" /></Route>
        </Switch>
      ) : (
        <Layout>
          <GlobalSearch />
          <Switch>
            <Route path="/" component={DashboardPage} />
            <Route path="/dashboard" component={DashboardPage} />
            <Route path="/admin"><Redirect to="/dashboard" /></Route>

            {/* Gudang Routes - Master */}
            <Route path="/master/barang" component={BarangPage} />
            <Route path="/master/gudang" component={GudangPage} />
            <Route path="/master/kategori" component={KategoriPage} />
            <Route path="/master/satuan" component={SatuanPage} />
            <Route path="/master/supplier" component={SupplierPage} />
            <Route path="/master/departemen" component={DepartemenPage} />
            <Route path="/master/lokasi" component={LokasiPage} />

            {/* Gudang Routes - Transaksi */}
            <Route path="/transaksi/masuk" component={BarangMasukPage} />
            <Route path="/transaksi/keluar" component={BarangKeluarPage} />
            <Route path="/transaksi/opname" component={OpnamePage} />
            <Route path="/transaksi/retur" component={ReturPage} />
            <Route path="/transaksi/atk">
              {user.role === "ADMIN" || user.role === "GUDANG" ? <AtkPage /> : <Redirect to="/dashboard" />}
            </Route>
            <Route path="/transaksi/mutasi" component={MutasiPage} />
            <Route path="/transaksi/penyesuaian" component={PenyesuaianPage} />

            {/* Laporan */}
            <Route path="/laporan/stok" component={LaporanStokPage} />
            <Route path="/laporan/transaksi" component={LaporanTransaksiPage} />
            <Route path="/laporan/pemasangan-aksesoris" component={LaporanPemasanganAksesorisPage} />
            <Route path="/laporan/teknisi" component={LaporanTeknisiPage} />
            <Route path="/laporan/nilai" component={LaporanNilaiPage} />
            <Route path="/laporan/log" component={AuditLogPage} />

            {/* Cabang & Inventaris Routes */}
            <Route path="/cabang/stok-material" component={StokMaterialCabangPage} />
            <Route path="/inventaris/cabang" component={StokMaterialCabangPage} />
            <Route path="/cabang/dashboard" component={CabangDashboardPage} />
            <Route path="/cabang/receive" component={CabangReceivePage} />
            <Route path="/cabang/pemasangan" component={CabangPemasanganPage} />
            <Route path="/cabang/tracking" component={CabangTrackingPage} />
            <Route path="/cabang"><Redirect to="/cabang/dashboard" /></Route>

            {/* SPI Routes */}
            <Route path="/spi/dashboard" component={SpiDashboardPage} />
            <Route path="/spi/verifikasi">
              {user.role === "SPI" || user.role === "ADMIN" ? <SpiVerifikasiPage /> : <Redirect to="/dashboard" />}
            </Route>
            <Route path="/spi/gis" component={SpiGisPage} />
            <Route path="/spi/laporan-audit" component={LaporanAuditSpiPage} />

            {/* AI Assistant */}
            <Route path="/ai-assistant">
              <AiAssistantPage key={`${user.id}:${user.role}:${user.branchId}`} />
            </Route>

            {/* Pengaturan & Profil */}
            <Route path="/pengaturan" component={PengaturanPage} />
            <Route path="/profil" component={PengaturanPage} />

            <Route path="/pengguna" component={PenggunaPage} />
            <Route path="/login"><Redirect to="/" /></Route>
            <Route component={NotFound} />
          </Switch>
        </Layout>
      )}
    </Switch>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <AuthProvider>
            <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
              <AppRouter />
            </WouterRouter>
            <Toaster />
          </AuthProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

export default App;
