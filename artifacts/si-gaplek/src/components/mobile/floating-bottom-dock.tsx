import { useState } from "react";
import { useLocation } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import {
  LayoutDashboard,
  Layers,
  ScanBarcode,
  MapPin,
  Plus,
  Wrench,
  RotateCcw,
  QrCode,
  X,
  Package,
  PackageMinus,
  BarChart3,
  ScrollText,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { cn } from "@/lib/utils";

interface FloatingBottomDockProps {
  onOpenQrPrint?: () => void;
}

export function FloatingBottomDock({ onOpenQrPrint }: FloatingBottomDockProps) {
  const [location, navigate] = useLocation();
  const { user } = useAuth();
  const [fabOpen, setFabOpen] = useState(false);

  if (!user) return null;

  // Role-based dock items
  let navItems: { label: string; href: string; icon: React.ElementType }[] = [];

  if (user.role === "CABANG") {
    navItems = [
      { label: "Beranda", href: "/", icon: LayoutDashboard },
      { label: "Stok", href: "/cabang/stok-material", icon: Layers },
      { label: "Terima", href: "/cabang/receive", icon: ScanBarcode },
      { label: "Lacak", href: "/cabang/tracking", icon: MapPin },
    ];
  } else if (user.role === "SPI") {
    navItems = [
      { label: "Audit", href: "/spi/dashboard", icon: BarChart3 },
      { label: "Verifikasi", href: "/spi/verifikasi", icon: ScrollText },
      { label: "Peta GIS", href: "/spi/gis", icon: MapPin },
      { label: "Stok", href: "/cabang/stok-material", icon: Layers },
    ];
  } else {
    navItems = [
      { label: "Beranda", href: "/", icon: LayoutDashboard },
      { label: "Material", href: "/master/barang", icon: Package },
      { label: "Distribusi", href: "/transaksi/keluar", icon: PackageMinus },
      { label: "Stok Cabang", href: "/cabang/stok-material", icon: Layers },
    ];
  }

  const quickActions: { label: string; hint: string; icon: React.ElementType; run: () => void }[] = [
    { label: "Catat Pasang", hint: "Bukti foto & teknisi", icon: Wrench, run: () => navigate("/cabang/pemasangan") },
    { label: "Scan Terima SJ", hint: "Barang dari pusat", icon: ScanBarcode, run: () => navigate("/cabang/receive") },
    { label: "Label Rak (QR)", hint: "Cetak kartu fisik", icon: QrCode, run: () => onOpenQrPrint?.() },
    { label: "Retur Material", hint: "Kembalikan ke pusat", icon: RotateCcw, run: () => navigate("/transaksi/retur") },
  ];

  const renderItem = (it: (typeof navItems)[number]) => {
    const isActive = it.href === "/" ? location === "/" : location.startsWith(it.href);
    const Icon = it.icon;
    return (
      <button
        key={it.href}
        type="button"
        onClick={() => navigate(it.href)}
        aria-current={isActive ? "page" : undefined}
        className={cn(
          "flex h-[52px] flex-col items-center justify-center gap-[3px] rounded-xl text-[11.5px] select-none",
          isActive ? "font-medium text-foreground" : "text-muted-foreground"
        )}
      >
        <Icon className={cn("h-[21px] w-[21px]", isActive ? "stroke-[1.9] text-primary" : "stroke-[1.6]")} />
        <span className="max-w-full truncate px-0.5">{it.label}</span>
      </button>
    );
  };

  if (user.role === "SPI") {
    return (
      <nav aria-label="Menu SPI" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 bg-card px-2 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] shadow-[0_-1px_6px_rgb(16_24_40/0.06)] lg:hidden">
        {navItems.map(renderItem)}
      </nav>
    );
  }

  return (
    <>
      {/* Lembar aksi cepat */}
      <AnimatePresence>
        {fabOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setFabOpen(false)}
              className="sm:hidden fixed inset-0 z-50 bg-black/45"
            />
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 24 }}
              transition={{ duration: 0.18, ease: "easeOut" }}
              className="sm:hidden fixed inset-x-0 bottom-0 z-50 rounded-t-[20px] bg-card px-4 pt-2.5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-foreground shadow-2xl"
            >
              <div className="mx-auto mb-3.5 h-1 w-9 rounded-full bg-muted" />
              <div className="mb-3 flex items-center justify-between">
                <span className="text-[15px] font-semibold tracking-tight">Aksi Cepat Lapangan</span>
                <button
                  type="button"
                  aria-label="Tutup"
                  onClick={() => setFabOpen(false)}
                  className="grid h-9 w-9 place-items-center rounded-full bg-muted text-muted-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {quickActions.map((a) => (
                  <button
                    key={a.label}
                    type="button"
                    onClick={() => {
                      setFabOpen(false);
                      a.run();
                    }}
                    className="flex items-center gap-3 rounded-xl bg-muted/70 p-3 text-left active:bg-muted"
                  >
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-card text-foreground">
                      <a.icon className="h-[19px] w-[19px] stroke-[1.6]" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-medium">{a.label}</span>
                      <span className="block truncate text-[12px] text-muted-foreground">{a.hint}</span>
                    </span>
                  </button>
                ))}
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Navigasi bawah: selalu berlabel, tombol aksi di tengah */}
      <nav
        aria-label="Menu utama"
        className="sm:hidden fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 items-end bg-card px-1.5 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] shadow-[0_-1px_0_hsl(var(--border))]"
      >
        {navItems.slice(0, 2).map(renderItem)}
        <button
          type="button"
          onClick={() => setFabOpen(!fabOpen)}
          aria-label="Aksi Cepat"
          aria-expanded={fabOpen}
          className="flex h-[52px] flex-col items-center justify-end gap-[3px] pb-1 text-[11.5px] text-foreground select-none"
        >
          <span className="-mt-[26px] grid h-[50px] w-[50px] place-items-center rounded-full bg-foreground text-background shadow-[0_0_0_4px_hsl(var(--card))] transition-transform active:scale-95">
            <Plus className={cn("h-[22px] w-[22px] stroke-[1.9] transition-transform", fabOpen && "rotate-45")} />
          </span>
          <span>Aksi</span>
        </button>
        {navItems.slice(2, 4).map(renderItem)}
      </nav>
    </>
  );
}
