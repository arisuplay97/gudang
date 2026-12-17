import { Fragment, useState, useEffect, useMemo } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/lib/auth-context";
import { roleLabel } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import {
  LayoutDashboard,
  Package,
  PackagePlus,
  PackageMinus,
  ArrowLeftRight,
  ClipboardList,
  BarChart3,
  Users,
  Settings,
  ChevronDown,
  Menu,
  LogOut,
  Warehouse,
  Tags,
  Building2,
  Ruler,
  Truck,
  MapPin,
  ScanBarcode,
  FileSpreadsheet,
  ScrollText,
  ChevronRight,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  Sun,
  Moon,
  Search,
  Bell,
  User,
  Keyboard,
  ShieldCheck,
  AlertTriangle,
  Timer,
  Layers,
  Activity,
  Archive,
  BookOpen,
  Wrench,
  Sparkles,
  Smartphone,
  UserCog,
} from "lucide-react";
import {
  ArrowUUpLeft,
  Buildings,
  ChartBar,
  ChartPieSlice,
  ClipboardText,
  ClockCounterClockwise,
  Coins,
  MapTrifold,
  Path,
  Package as PhPackage,
  Ruler as PhRuler,
  Truck as PhTruck,
  Wrench as PhWrench,
  Pipe,
  QrCode,
  Receipt,
  SealCheck,
  Sparkle,
  SquaresFour,
  Stack,
  Tag,
  UserGear,
  UserList,
  UsersThree,
  type Icon as PhosphorIcon,
} from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import type { Role } from "@/lib/auth-context";
import NotificationCenter from "@/components/notification-center";
import { FloatingBottomDock } from "@/components/mobile/floating-bottom-dock";

/* ── Navigation Types & Config ── */
interface NavItem {
  label: string;
  href: string;
  icon: PhosphorIcon;
  roles: Role[];
  badge?: string;
}

interface NavSection {
  title: string;
  items: NavItem[];
}

const NAV_SECTIONS: NavSection[] = [
  {
    title: "DASHBOARD",
    items: [
      {
        label: "Dashboard Utama",
        href: "/",
        icon: SquaresFour,
        roles: ["ADMIN", "GUDANG", "CABANG", "SPI"],
      },
    ],
  },
  {
    title: "MASTER",
    items: [
      { label: "Material", href: "/master/barang", icon: PhPackage, roles: ["ADMIN", "GUDANG"] },
      { label: "Kategori", href: "/master/kategori", icon: Tag, roles: ["ADMIN", "GUDANG"] },
      { label: "Satuan", href: "/master/satuan", icon: PhRuler, roles: ["ADMIN", "GUDANG"] },
      { label: "Cabang", href: "/master/gudang", icon: Buildings, roles: ["ADMIN"] },
    ],
  },
  {
    title: "INVENTARIS CABANG",
    items: [
      {
        label: "Sisa Stok Cabang",
        href: "/cabang/stok-material",
        icon: Stack,
        roles: ["ADMIN", "GUDANG", "CABANG", "SPI"],
      },
    ],
  },
  {
    title: "TRANSAKSI",
    items: [
      { label: "Distribusi (Keluar)", href: "/transaksi/keluar", icon: PhTruck, roles: ["ADMIN", "GUDANG"] },
      { label: "Penerimaan (Scan QR)", href: "/cabang/receive", icon: QrCode, roles: ["ADMIN", "CABANG"] },
      { label: "Pemasangan Material", href: "/cabang/pemasangan", icon: PhWrench, roles: ["ADMIN", "CABANG"] },
      { label: "Retur Material", href: "/transaksi/retur", icon: ArrowUUpLeft, roles: ["ADMIN", "GUDANG", "CABANG"] },
    ],
  },
  {
    title: "TRACKING",
    items: [
      { label: "Material Tracking", href: "/cabang/tracking", icon: Path, roles: ["ADMIN", "GUDANG", "CABANG"] },
    ],
  },
  {
    title: "AUDIT / SPI",
    items: [
      { label: "Dashboard Audit", href: "/spi/dashboard", icon: ChartPieSlice, roles: ["ADMIN", "SPI"] },
      { label: "Verifikasi", href: "/spi/verifikasi", icon: SealCheck, roles: ["ADMIN", "SPI"] },
      { label: "Peta Material", href: "/spi/gis", icon: MapTrifold, roles: ["ADMIN", "SPI"] },
      { label: "Laporan Audit SPI", href: "/spi/laporan-audit", icon: ClipboardText, roles: ["ADMIN", "SPI"] },
    ],
  },
  {
    title: "LAPORAN",
    items: [
      { label: "Stok Cabang", href: "/laporan/stok", icon: ChartBar, roles: ["ADMIN", "GUDANG", "SPI"] },
      { label: "Produktivitas Teknisi", href: "/laporan/teknisi", icon: UsersThree, roles: ["ADMIN", "GUDANG", "CABANG", "SPI"] },
      { label: "Transaksi", href: "/laporan/transaksi", icon: Receipt, roles: ["ADMIN", "GUDANG", "SPI"] },
      { label: "Pemasangan Aksesoris", href: "/laporan/pemasangan-aksesoris", icon: Pipe, roles: ["ADMIN", "GUDANG", "CABANG", "SPI"] },
      { label: "Nilai Inventaris", href: "/laporan/nilai", icon: Coins, roles: ["ADMIN", "GUDANG", "SPI"] },
      { label: "Audit Log", href: "/laporan/log", icon: ClockCounterClockwise, roles: ["ADMIN", "SPI"] },
    ],
  },
  {
    title: "LAINNYA",
    items: [
      {
        label: "Tiara Assistant",
        href: "/ai-assistant",
        icon: Sparkle,
        roles: ["ADMIN"],
        badge: "AI",
      },
      {
        label: "Pengguna",
        href: "/pengguna",
        icon: UserList,
        roles: ["ADMIN"],
      },
    ],
  },
  {
    title: "AKUN",
    items: [
      {
        label: "Pengaturan Akun",
        href: "/pengaturan?tab=profil",
        icon: UserGear,
        roles: ["ADMIN", "GUDANG", "CABANG", "SPI"],
      },
    ],
  },
];

/* ── Breadcrumb Route Map ── */
const ROUTE_LABELS: Record<string, string> = {
  "/": "Dashboard Utama",
  "/master/barang": "Material",
  "/master/kategori": "Kategori",
  "/master/satuan": "Satuan",
  "/master/supplier": "Supplier",
  "/master/gudang": "Cabang & Gudang",
  "/master/departemen": "Departemen",
  "/master/lokasi": "Lokasi Gudang",
  "/cabang/stok-material": "Sisa Stok Cabang",
  "/inventaris/cabang": "Sisa Stok Cabang",
  "/transaksi/masuk": "Material Masuk",
  "/transaksi/keluar": "Distribusi",
  "/transaksi/opname": "Stock Opname",
  "/transaksi/retur": "Retur",
  "/transaksi/mutasi": "Mutasi Stok",
  "/transaksi/penyesuaian": "Penyesuaian",
  "/cabang/dashboard": "Dashboard Cabang",
  "/cabang/receive": "Penerimaan",
  "/cabang/pemasangan": "Pemasangan",
  "/cabang/tracking": "Material Tracking",
  "/spi/dashboard": "Dashboard Audit",
  "/spi/verifikasi": "Verifikasi",
  "/spi/gis": "Peta Material",
  "/spi/laporan-audit": "Laporan Audit SPI",
  "/laporan/stok": "Laporan Stok",
  "/laporan/teknisi": "Laporan Produktivitas Teknisi",
  "/laporan/transaksi": "Laporan Transaksi",
  "/laporan/pemasangan-aksesoris": "Laporan Pemasangan Aksesoris",
  "/laporan/nilai": "Nilai Inventaris",
  "/laporan/log": "Audit Log",
  "/ai-assistant": "Tiara Assistant",
  "/pengguna": "Pengguna",
  "/pengaturan": "Pengaturan Akun",
  "/profil": "Profil Pengguna",
};

const ROUTE_GROUPS: Record<string, string> = {
  "/master": "Master",
  "/cabang/stok-material": "Inventaris Cabang",
  "/transaksi": "Transaksi",
  "/cabang": "Operasional",
  "/spi": "Audit SPI",
  "/laporan": "Laporan",
};

/* ── NavLink Component ── */
function NavLink({
  item,
  collapsed = false,
  onNavigate,
}: {
  item: NavItem;
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const [location, navigate] = useLocation();
  const { user } = useAuth();

  if (!user || !item.roles.includes(user.role)) return null;

  const hrefPath = item.href.split("?")[0];
  const isActive = hrefPath === "/" ? location === "/" : location === hrefPath || location.startsWith(`${hrefPath}/`);

  const linkContent = (
    <button
      type="button"
      aria-current={isActive ? "page" : undefined}
      onClick={(e) => {
        e.preventDefault();
        navigate(item.href);
        onNavigate?.();
      }}
      className={cn(
        "group relative flex w-full items-center gap-3 rounded-[10px] text-[13.5px] transition-colors duration-150 select-none",
        collapsed ? "h-10 justify-center" : "h-9 px-2.5",
        isActive
          ? "bg-primary/[0.09] font-semibold text-primary dark:bg-primary/[0.16]"
          : "font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
      )}
    >
      {isActive && !collapsed && (
        <span className="absolute -left-3 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-primary" />
      )}
      <item.icon
        weight={isActive ? "fill" : "duotone"}
        className={cn(
          "h-[19px] w-[19px] shrink-0 transition-colors",
          isActive ? "text-primary" : "text-muted-foreground group-hover:text-foreground"
        )}
      />
      {!collapsed && <span className="flex-1 truncate text-left">{item.label}</span>}
      {item.badge && !collapsed && (
        <span className="ml-auto rounded-full bg-gradient-to-r from-sky-500 to-indigo-600 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
          {item.badge}
        </span>
      )}
    </button>
  );

  if (collapsed) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          {linkContent}
        </TooltipTrigger>
        <TooltipContent side="right" sideOffset={8}>
          {item.label}
        </TooltipContent>
      </Tooltip>
    );
  }

  return linkContent;
}

/* ── Main Layout ── */
export default function Layout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const [location, navigate] = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  const [isDark, setIsDark] = useState(() => {
    if (typeof window !== "undefined") {
      return document.documentElement.classList.contains("dark") ||
        localStorage.getItem("theme") === "dark";
    }
    return false;
  });

  useEffect(() => {
    if (isDark) {
      document.documentElement.classList.add("dark");
      localStorage.setItem("theme", "dark");
    } else {
      document.documentElement.classList.remove("dark");
      localStorage.setItem("theme", "light");
    }
  }, [isDark]);

  const initials = (user?.fullName ?? "")
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const greetingText = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 11) return "Selamat Pagi";
    if (hour < 15) return "Selamat Siang";
    if (hour < 18) return "Selamat Sore";
    return "Selamat Malam";
  }, []);

  /* ── Breadcrumb computation ── */
  const breadcrumbItems = useMemo(() => {
    if (location === "/") return [{ label: "Dashboard", href: "/" }];
    const parts = location.split("/").filter(Boolean);
    const items: { label: string; href: string }[] = [];

    // Find group
    if (location === "/cabang/stok-material" || location === "/inventaris/cabang") {
      items.push({ label: "Inventaris Cabang", href: "/cabang/stok-material" });
    } else {
      const firstSegment = `/${parts[0]}`;
      if (ROUTE_GROUPS[firstSegment]) {
        items.push({ label: ROUTE_GROUPS[firstSegment], href: firstSegment });
      }
    }

    // Full path label
    const fullLabel = ROUTE_LABELS[location];
    if (fullLabel) {
      items.push({ label: fullLabel, href: location });
    }

    return items;
  }, [location]);

  if (!user) return null;

  /* ── Sidebar content ── */
  const SidebarContent = ({ isCollapsed }: { isCollapsed: boolean }) => (
    <div className="flex h-full flex-col">
      <div className={cn("flex items-center", isCollapsed ? "flex-col gap-2 px-2 pb-2 pt-4" : "gap-2.5 px-4 pb-3 pt-4")}>
        <img
          src="/logo-perumdam.png"
          alt="Logo Perumdam Tirta Ardhia Rinjani"
          className="h-9 w-9 shrink-0 object-contain"
        />
        {!isCollapsed && (
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13.5px] font-bold leading-tight tracking-[-0.01em] text-foreground">Monitoring Aksesoris</p>
            <p className="truncate text-[11px] text-muted-foreground">Perumdam Tirta Ardhia Rinjani</p>
          </div>
        )}
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => setCollapsed(!isCollapsed)}
              aria-label={isCollapsed ? "Perbesar sidebar" : "Kecilkan sidebar"}
              className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground lg:flex"
            >
              {isCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </button>
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={8}>
            {isCollapsed ? "Perbesar Sidebar" : "Kecilkan Sidebar"}
          </TooltipContent>
        </Tooltip>
      </div>

      <nav className={cn("flex-1 space-y-4 overflow-y-auto pb-3 pt-1", isCollapsed ? "px-2" : "px-3")}>
        {NAV_SECTIONS.map((section, sIdx) => {
          const visibleItems = section.items.filter((item) => user && item.roles.includes(user.role));
          if (visibleItems.length === 0) return null;

          return (
            <div key={section.title}>
              {!isCollapsed ? (
                <div className="px-2.5 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.09em] text-muted-foreground/70 select-none">
                  {section.title}
                </div>
              ) : (
                sIdx > 0 && <div className="mx-auto mb-3 h-px w-6 rounded-full bg-border" />
              )}

              <div className="space-y-0.5">
                {visibleItems.map((item) => (
                  <NavLink
                    key={item.href}
                    item={item}
                    collapsed={isCollapsed}
                    onNavigate={() => setSidebarOpen(false)}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Kartu akun */}
      <div className={cn("p-2", isCollapsed && "flex flex-col items-center gap-1")}>
        <div
          className={cn(
            "flex items-center rounded-xl bg-muted/70",
            isCollapsed ? "flex-col gap-1 p-1.5" : "gap-2.5 p-2"
          )}
        >
          <button
            type="button"
            onClick={() => {
              navigate("/pengaturan?tab=profil");
              setSidebarOpen(false);
            }}
            title="Pengaturan Akun"
            className={cn(
              "flex min-w-0 items-center gap-2.5 rounded-lg text-left transition-opacity hover:opacity-80",
              !isCollapsed && "flex-1"
            )}
          >
            <Avatar className="h-9 w-9 shrink-0">
              <AvatarFallback className="bg-primary text-[11px] font-bold text-primary-foreground">
                {initials}
              </AvatarFallback>
            </Avatar>
            {!isCollapsed && (
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold leading-tight text-foreground">{user.fullName}</span>
                <span className="block truncate text-[11px] text-muted-foreground">
                  {user.branchName || roleLabel(user.role)}
                </span>
              </span>
            )}
          </button>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={logout}
                aria-label="Keluar"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-rose-500/10 hover:text-rose-600"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent side={isCollapsed ? "right" : "top"} sideOffset={8}>Keluar</TooltipContent>
          </Tooltip>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen bg-background overflow-hidden">
      {/* Desktop sidebar: menempel penuh di tepi layar (tidak floating) */}
      <aside
        className={cn(
          "hidden shrink-0 transition-[width] duration-300 ease-in-out lg:block",
          collapsed ? "w-[84px]" : "w-[276px]"
        )}
      >
        <div className="h-full overflow-hidden bg-card">
          <SidebarContent isCollapsed={collapsed} />
        </div>
      </aside>

      {/* Mobile sidebar overlay (Non-Cabang) */}
      {sidebarOpen && user.role !== "CABANG" && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-950/45 backdrop-blur-[3px]" onClick={() => setSidebarOpen(false)} />
          <aside className="relative z-10 m-2 w-[272px] overflow-hidden rounded-2xl bg-card shadow-2xl">
            <SidebarContent isCollapsed={false} />
          </aside>
        </div>
      )}

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* ── TOPBAR ── */}
        <header className="z-30 flex h-16 shrink-0 items-center gap-3 bg-background/85 px-4 backdrop-blur-md lg:px-6">
          {/* Mobile Native Header ala Image 1 (Khusus Layar HP / PWA - 0% Hamburger, 0% Desktop Sidebar) */}
          <div className="flex lg:hidden items-center justify-between w-full">
            <div className="flex items-center gap-2.5 min-w-0">
              <Avatar className="w-8 h-8 rounded-xl shrink-0 shadow-[var(--surface-shadow)]">
                <AvatarFallback className="text-xs font-bold bg-sky-600 text-white rounded-xl">
                  {initials}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block truncate">
                  {user.branchName || roleLabel(user.role)}
                </span>
                <h1 className="text-sm font-bold text-foreground truncate leading-tight">
                  {greetingText}, {user.fullName?.split(" ")[0]}
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <NotificationCenter />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="w-8 h-8 rounded-xl hover:bg-muted">
                    <Settings className="w-4 h-4 text-muted-foreground" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48 rounded-2xl shadow-xl p-1.5">
                  <DropdownMenuLabel className="text-xs">
                    <p className="font-semibold">{user.fullName}</p>
                    <p className="text-[10px] text-muted-foreground">@{user.username} • {user.branchName || roleLabel(user.role)}</p>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => setIsDark(!isDark)} className="text-xs cursor-pointer">
                    {isDark ? <Sun className="w-3.5 h-3.5 mr-2 text-amber-500" /> : <Moon className="w-3.5 h-3.5 mr-2" />}
                    {isDark ? "Mode Terang" : "Mode Gelap"}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => navigate("/pengaturan?tab=profil")} className="text-xs cursor-pointer">
                    <User className="w-3.5 h-3.5 mr-2" />
                    Profil Saya
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={logout} className="text-xs text-rose-600 cursor-pointer font-medium">
                    <LogOut className="w-3.5 h-3.5 mr-2" />
                    Keluar
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          {/* Desktop Topbar (Hidden on Mobile) */}
          <div className="hidden lg:flex items-center gap-3 w-full">
            {/* Left: sidebar toggle + breadcrumb */}
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden shrink-0"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu className="w-5 h-5" />
            </Button>

          <Breadcrumb className="hidden sm:flex">
            <BreadcrumbList>
              {breadcrumbItems.map((item, i) => (
                <Fragment key={`${i}-${item.href}`}>
                  {/* Pemisah adalah <li> sendiri; tidak boleh berada di dalam <li> BreadcrumbItem. */}
                  {i > 0 && <BreadcrumbSeparator />}
                  <BreadcrumbItem>
                  {i === breadcrumbItems.length - 1 ? (
                    <BreadcrumbPage>{item.label}</BreadcrumbPage>
                  ) : (
                    <BreadcrumbLink
                      className="cursor-pointer text-muted-foreground hover:text-foreground"
                      onClick={() => navigate(item.href)}
                    >
                      {item.label}
                    </BreadcrumbLink>
                  )}
                  </BreadcrumbItem>
                </Fragment>
              ))}
            </BreadcrumbList>
          </Breadcrumb>

          {/* Mobile: show page title */}
          <div className="flex sm:hidden items-center gap-2">
            <img src="/logo-perumdam.png" alt="Logo" className="w-6 h-6 object-contain" />
            <span className="font-bold text-sm">
              {ROUTE_LABELS[location] || "Monitoring Aksesoris"}
            </span>
          </div>

          <div className="flex-1" />

          {/* Center-Right: Global Search trigger */}
          <button
            id="global-search-trigger"
            onClick={() => {
              // Dispatch event for GlobalSearch component to handle
              window.dispatchEvent(new CustomEvent("open-command-palette"));
            }}
            className="hidden h-10 w-full max-w-[340px] items-center gap-2.5 rounded-xl bg-card px-3.5 text-sm text-muted-foreground shadow-[0_0_0_1px_rgb(16_24_40/0.06),0_1px_2px_rgb(16_24_40/0.05)] transition-shadow hover:shadow-[0_0_0_1px_rgb(16_24_40/0.1),0_4px_12px_-4px_rgb(16_24_40/0.12)] md:flex dark:shadow-[0_0_0_1px_rgb(255_255_255/0.08)]"
          >
            <Search className="h-4 w-4 shrink-0" />
            <span className="flex-1 truncate text-left">Cari material, transaksi, menu…</span>
            <kbd className="hidden items-center gap-0.5 rounded-md bg-muted px-1.5 py-0.5 text-[10.5px] font-semibold text-muted-foreground lg:inline-flex">
              <span className="text-xs">⌘</span>K
            </kbd>
          </button>

          {/* Search icon for mobile */}
          <Button
            variant="ghost"
            size="icon"
            className="md:hidden shrink-0"
            onClick={() => window.dispatchEvent(new CustomEvent("open-command-palette"))}
          >
            <Search className="w-5 h-5" />
          </Button>

          {/* Active Notification Center */}
          <NotificationCenter />

          {/* Branch badge for Cabang users */}
          {user.branchName && (
            <Badge variant="outline" className="hidden h-8 items-center gap-1.5 border-transparent bg-sky-500/10 px-3 text-xs font-semibold text-sky-700 md:flex dark:text-sky-300">
              <Building2 className="w-3.5 h-3.5 text-sky-600" />
              {user.branchName}
            </Badge>
          )}

          {/* Dark mode toggle */}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="shrink-0"
                onClick={() => setIsDark(!isDark)}
                aria-label="Toggle dark mode"
              >
                {isDark ? <Sun className="w-5 h-5 text-yellow-500" /> : <Moon className="w-5 h-5" />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{isDark ? "Mode Terang" : "Mode Gelap"}</TooltipContent>
          </Tooltip>

          {/* User avatar / menu */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="h-10 shrink-0 gap-2 rounded-xl px-1.5 pr-2.5">
                <Avatar className="h-8 w-8">
                  <AvatarFallback className="text-[10px] bg-primary text-primary-foreground">
                    {initials}
                  </AvatarFallback>
                </Avatar>
                <span className="hidden lg:block text-sm font-medium max-w-[120px] truncate">
                  {user.fullName}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-muted-foreground hidden lg:block" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuLabel>
                <p className="font-medium">{user.fullName}</p>
                <p className="text-xs text-muted-foreground font-normal">@{user.username}</p>
                <Badge variant="secondary" className="text-xs h-4 px-1.5 mt-1">
                  {roleLabel(user.role)}
                </Badge>
                {user.branchName && (
                  <p className="text-[11px] text-sky-600 dark:text-sky-400 font-semibold mt-1.5 flex items-center gap-1">
                    <Building2 className="w-3 h-3" />
                    {user.branchName}
                  </p>
                )}
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="cursor-pointer"
                onClick={() => navigate("/pengaturan?tab=profil")}
              >
                <UserCog className="w-4 h-4 mr-2" />
                Pengaturan Akun
              </DropdownMenuItem>
              <DropdownMenuItem
                className="cursor-pointer"
                onClick={() => navigate("/pengaturan?tab=instansi")}
              >
                <Settings className="w-4 h-4 mr-2" />
                Pengaturan Sistem
              </DropdownMenuItem>
              <DropdownMenuItem
                className="cursor-pointer"
                onClick={() => window.dispatchEvent(new CustomEvent("open-command-palette"))}
              >
                <Keyboard className="w-4 h-4 mr-2" />
                Keyboard Shortcuts
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={logout} className="text-red-600 cursor-pointer">
                <LogOut className="w-4 h-4 mr-2" />
                Keluar
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto relative pb-28 sm:pb-0">
          {children}
        </main>
      </div>

      {/* Floating Island Bottom Dock & Action FAB (Khusus Smartphone & PWA ala Linear/iOS) */}
      <FloatingBottomDock />
    </div>
  );
}


