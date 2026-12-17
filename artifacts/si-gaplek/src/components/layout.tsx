import { Fragment, useState, useEffect, useMemo, useRef } from "react";
import { useLocation } from "wouter";
import { useTheme } from "next-themes";
import { ThemeToggle } from "./theme-toggle";
import { useAuth } from "@/lib/auth-context";
import { roleLabel } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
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
  Settings,
  ChevronDown,
  ChevronsUpDown,
  Ellipsis,
  LogOut,
  Building2,
  PanelLeft,
  PanelLeftOpen,
  Sun,
  Moon,
  Search,
  User,
  Keyboard,
  UserCog,
} from "lucide-react";
import { Buildings, ChartPieSlice, Package as PhPackage } from "@phosphor-icons/react";
import { sidebarIcons } from "./sidebar-icons";
import { cn } from "@/lib/utils";
import type { Role } from "@/lib/auth-context";
import NotificationCenter from "@/components/notification-center";
import { FloatingBottomDock } from "@/components/mobile/floating-bottom-dock";
import { percent, useDashboardData } from "@/components/dashboard/data";

/* ── Navigation Types & Config ── */
interface NavItem {
  label: string;
  href: string;
  icon: keyof typeof sidebarIcons;
  roles: Role[];
  counter?: string;
}

interface NavSection {
  title: string;
  items: NavItem[];
}

const NAV_SECTIONS: NavSection[] = [
  {
    title: "Beranda",
    items: [
      {
        label: "Beranda",
        href: "/",
        icon: "home",
        roles: ["ADMIN", "GUDANG", "CABANG", "SPI"],
      },
      { label: "Tanya Tiara", href: "/ai-assistant", icon: "tiara", roles: ["ADMIN"] },
    ],
  },
  {
    title: "Material",
    items: [
      { label: "Material", href: "/master/barang", icon: "material", counter: "items", roles: ["ADMIN", "GUDANG"] },
      { label: "Kategori", href: "/master/kategori", icon: "categories", counter: "categories", roles: ["ADMIN", "GUDANG"] },
      { label: "Satuan", href: "/master/satuan", icon: "unit", roles: ["ADMIN", "GUDANG"] },
      { label: "Cabang", href: "/master/gudang", icon: "branches", counter: "branches", roles: ["ADMIN"] },
      { label: "Bidang", href: "/master/departemen", icon: "departments", roles: ["ADMIN", "GUDANG"] },
      {
        label: "Sisa Stok Cabang",
        href: "/cabang/stok-material",
        icon: "stock",
        counter: "stock",
        roles: ["ADMIN", "GUDANG", "CABANG", "SPI"],
      },
      { label: "Pelacakan Material", href: "/cabang/tracking", icon: "tracking", counter: "tracking", roles: ["ADMIN", "GUDANG", "CABANG"] },
    ],
  },
  {
    title: "Transaksi",
    items: [
      { label: "Distribusi (Keluar)", href: "/transaksi/keluar", icon: "outgoing", roles: ["ADMIN", "GUDANG"] },
      { label: "Terima Kiriman", href: "/cabang/receive", icon: "receive", counter: "inTransit", roles: ["ADMIN", "CABANG"] },
      { label: "Pemasangan Material", href: "/cabang/pemasangan", icon: "install", roles: ["ADMIN", "CABANG"] },
      { label: "Retur Material", href: "/transaksi/retur", icon: "returns", roles: ["ADMIN", "GUDANG", "CABANG"] },
      { label: "Penerimaan ATK", href: "/transaksi/atk", icon: "atk", roles: ["ADMIN", "GUDANG"] },
    ],
  },
  {
    title: "Audit SPI",
    items: [
      { label: "Dashboard Audit", href: "/spi/dashboard", icon: "overview", roles: ["ADMIN"] },
      { label: "Verifikasi", href: "/spi/verifikasi", icon: "verification", counter: "pending", roles: ["ADMIN", "SPI"] },
      { label: "Peta Material", href: "/spi/gis", icon: "map", roles: ["ADMIN", "SPI"] },
      { label: "Laporan Audit SPI", href: "/spi/laporan-audit", icon: "inspection", roles: ["ADMIN", "SPI"] },
    ],
  },
  {
    title: "Laporan",
    items: [
      { label: "Stok Cabang", href: "/laporan/stok", icon: "stockReport", roles: ["ADMIN", "GUDANG", "SPI"] },
      { label: "Produktivitas Teknisi", href: "/laporan/teknisi", icon: "technicians", roles: ["ADMIN", "GUDANG", "CABANG", "SPI"] },
      { label: "Transaksi", href: "/laporan/transaksi", icon: "transactions", roles: ["ADMIN", "GUDANG", "SPI"] },
      { label: "Pemasangan Aksesoris", href: "/laporan/pemasangan-aksesoris", icon: "accessories", roles: ["ADMIN", "GUDANG", "CABANG", "SPI"] },
      { label: "Nilai Inventaris", href: "/laporan/nilai", icon: "value", roles: ["ADMIN", "GUDANG", "SPI"] },
      { label: "Audit Log", href: "/laporan/log", icon: "log", roles: ["ADMIN", "SPI"] },
    ],
  },
  {
    title: "Akun",
    items: [
      {
        label: "Pengguna",
        href: "/pengguna",
        icon: "users",
        roles: ["ADMIN"],
      },
      {
        label: "Pengaturan Akun",
        href: "/pengaturan?tab=profil",
        icon: "settings",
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
  "/transaksi/atk": "Penerimaan ATK",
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
  count,
}: {
  item: NavItem;
  collapsed?: boolean;
  count?: number;
}) {
  const [location, navigate] = useLocation();
  const { user } = useAuth();

  if (!user || !item.roles.includes(user.role)) return null;

  const hrefPath = item.href.split("?")[0];
  const isActive = hrefPath === "/"
    ? location === "/" || location === "/dashboard" || location === "/cabang/dashboard" || (user.role === "SPI" && location === "/spi/dashboard")
    : location === hrefPath || location.startsWith(`${hrefPath}/`);
  const shortcut = hrefPath === "/" || hrefPath === "/ai-assistant";

  const linkContent = (
    <button
      type="button"
      aria-current={isActive ? "page" : undefined}
      aria-label={item.label}
      onClick={() => navigate(item.href)}
      className={cn(
        "group flex min-w-0 items-center gap-2.5 rounded-lg text-[13.5px] tracking-[-0.015em] transition-colors select-none",
        collapsed ? "h-10 w-full justify-center" : "h-9 w-full px-2.5",
        shortcut && !collapsed && "w-auto gap-1.5 rounded-full px-2.5 text-[13px]",
        isActive
          ? "bg-black/[.05] font-medium text-zinc-950 dark:bg-white/10 dark:text-zinc-50"
          : "text-zinc-800 hover:bg-black/[.035] dark:text-zinc-200 dark:hover:bg-white/5"
      )}
    >
      {sidebarIcons[item.icon]}
      {!collapsed && <span className="truncate text-left">{item.label}</span>}
      {!collapsed && count != null && <span className="ml-auto text-[12px] font-normal tabular-nums text-zinc-500 dark:text-zinc-400">{count.toLocaleString("id-ID")}</span>}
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
  const [collapsed, setCollapsed] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const { data: totals } = useDashboardData<Record<string, number>>("dashboard/navigation");
  const verified = (user?.role === "ADMIN" || user?.role === "SPI") && totals?.trackedUnits && totals.verified != null
    ? percent(totals.verified, totals.trackedUnits)
    : null;
  const isDashboard = ["/", "/dashboard", "/cabang/dashboard", "/spi/dashboard", "/transaksi/atk"].includes(location);
  const content = useRef<HTMLElement>(null);
  useEffect(() => { content.current?.scrollTo(0, 0); }, [location]);

  const { resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme === "dark";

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

  const sidebar = (
    <div className="flex h-full flex-col border-r border-black/[.065] bg-[#fafafa] dark:border-white/10 dark:bg-card" style={{ fontFamily: '"Inter Dashboard", var(--app-font-sans)' }}>
      <div className={cn("flex items-center pt-3.5 pb-3", collapsed ? "flex-col gap-2" : "gap-0.5 px-4")}>
        <img
          src="/logo-perumdam.png"
          alt="Logo Perumdam Tirta Ardhia Rinjani"
          className="size-8 shrink-0 object-contain"
        />
        {!collapsed && (
          <DropdownMenu>
            <DropdownMenuTrigger className="ml-1.5 flex flex-1 items-center gap-1 text-[16px] font-semibold tracking-tight" aria-label="Pilih dashboard">
              Aksesoris <ChevronsUpDown size={14} className="text-zinc-500" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuLabel>Perumdam Tirta Ardhia Rinjani</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {["ADMIN", "GUDANG"].includes(user.role) && <DropdownMenuItem onSelect={() => navigate("/dashboard")}><PhPackage />Dashboard gudang</DropdownMenuItem>}
              {["ADMIN", "CABANG"].includes(user.role) && <DropdownMenuItem onSelect={() => navigate("/cabang/dashboard")}><Buildings />Dashboard cabang</DropdownMenuItem>}
              {["ADMIN", "SPI"].includes(user.role) && <DropdownMenuItem onSelect={() => navigate("/spi/dashboard")}><ChartPieSlice />Dashboard SPI</DropdownMenuItem>}
              <DropdownMenuItem onSelect={() => navigate("/pengaturan?tab=profil")}><UserCog />Pengaturan akun</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <NotificationCenter compact />
        <button
          type="button"
          className="grid size-8 place-items-center rounded-lg text-zinc-600 hover:bg-black/5 dark:text-zinc-300 dark:hover:bg-white/10"
          aria-label="Pencarian"
          onClick={() => window.dispatchEvent(new CustomEvent("open-command-palette"))}
        >
          <Search size={17} />
        </button>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => setCollapsed(!collapsed)}
              aria-label={collapsed ? "Perbesar sidebar" : "Kecilkan sidebar"}
              className="grid size-8 place-items-center rounded-lg text-zinc-600 hover:bg-black/5 dark:text-zinc-300 dark:hover:bg-white/10"
            >
              {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeft size={17} />}
            </button>
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={8}>
            {collapsed ? "Perbesar Sidebar" : "Kecilkan Sidebar"}
          </TooltipContent>
        </Tooltip>
      </div>

      <nav aria-label="Menu utama" className={cn("flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto py-2", collapsed ? "px-2" : "px-3")}>
        {NAV_SECTIONS.map((section, sIdx) => {
          const visibleItems = section.items.filter((item) => user && item.roles.includes(user.role));
          if (visibleItems.length === 0) return null;
          const foldable = !collapsed && (section.title === "Laporan" || (section.title === "Audit SPI" && user.role === "ADMIN"));
          const active = visibleItems.some(item => item.href === location);
          const open = expanded[section.title] ?? active;

          return (
            <div key={section.title} className={section.title === "Akun" ? "mt-auto" : undefined}>
              {section.title === "Akun" && !collapsed && verified !== null && (
                <button type="button" className="mb-3 flex h-10 w-full items-center gap-2 rounded-[10px] bg-card px-2.5 text-[12px] font-medium shadow-[0_0_0_1px_#0000000e,0_6px_13px_#00000008] hover:bg-zinc-50 dark:bg-white/5 dark:hover:bg-white/10"
                  onClick={() => navigate(user.role === "SPI" ? "/spi/dashboard" : "/cabang/tracking")}>
                  <span className="grid size-[18px] place-items-center rounded-full" style={{ background: `conic-gradient(#f65535 ${verified}%, #e5e2df 0)` }}>
                    <span className="size-[13px] rounded-full bg-card" />
                  </span>
                  Terverifikasi SPI <span className="ml-auto">{verified}%</span>
                </button>
              )}
              {foldable ? (
                <button type="button" aria-expanded={open} onClick={() => setExpanded(prev => ({ ...prev, [section.title]: !open }))}
                  className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-[13.5px] hover:bg-black/[.035] dark:hover:bg-white/5">
                  {section.title === "Laporan" ? sidebarIcons.reports : sidebarIcons.audit}
                  {section.title}
                  <ChevronDown className={cn("ml-auto text-zinc-500", open && "rotate-180")} size={14} />
                </button>
              ) : !collapsed && sIdx > 1 && section.title !== "Akun" && (
                <div className="px-2.5 pb-1.5 text-[12.5px] font-medium text-zinc-500 select-none dark:text-zinc-400">
                  {section.title}
                </div>
              )}

              {(!foldable || open) && <div className={cn(sIdx === 0 && !collapsed && "flex items-center gap-1", foldable && "pl-3")}>
                {visibleItems.map((item) => (
                  <NavLink key={item.href} item={item} collapsed={collapsed} count={item.counter ? totals?.[item.counter] : undefined} />
                ))}
              </div>}
            </div>
          );
        })}
      </nav>

      <div className={cn("shrink-0 pb-3 pt-1", collapsed ? "px-2" : "px-3")}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={`Menu akun ${user.fullName}`}
            className="flex w-full items-center justify-center gap-2.5 rounded-[11px] bg-black/[.045] p-2.5 text-left hover:bg-black/[.075] dark:bg-white/10 dark:hover:bg-white/15"
          >
            <Avatar className="size-8 shrink-0 rounded-[7px] ring-1 ring-white/80">
              <AvatarFallback className="rounded-[7px] bg-linear-to-br from-sky-200 to-indigo-200 text-xs font-semibold text-slate-800">
                {initials}
              </AvatarFallback>
            </Avatar>
            {!collapsed && (
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium leading-tight">{user.fullName}</span>
                <span className="block truncate text-[12px] text-muted-foreground">
                  {user.branchName || roleLabel(user.role)}
                </span>
              </span>
            )}
            {!collapsed && <Ellipsis size={17} className="text-muted-foreground" />}
          </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="top" className="w-56">
            <DropdownMenuLabel>{user.fullName}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => navigate("/pengaturan?tab=profil")}><UserCog />Pengaturan Akun</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => navigate("/pengaturan?tab=instansi")}><Settings />Pengaturan Sistem</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setTheme(isDark ? "light" : "dark")}>
              {isDark ? <Sun /> : <Moon />}{isDark ? "Mode Terang" : "Mode Gelap"}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="text-rose-600" onSelect={logout}><LogOut />Keluar</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );

  return (
    <div className="flex h-dvh bg-background overflow-hidden">
      {/* Desktop sidebar: menempel penuh di tepi layar (tidak floating) */}
      <aside
        className={cn(
          "hidden shrink-0 transition-[width] duration-300 ease-in-out lg:block",
          collapsed ? "w-[68px]" : "w-[268px]"
        )}
      >
        {sidebar}
      </aside>

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* ── TOPBAR ── */}
        <header className={cn("z-30 flex h-16 shrink-0 items-center gap-3 bg-background/85 px-4 backdrop-blur-md lg:px-6", isDashboard && "lg:hidden")}>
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
              <ThemeToggle className="inline-flex" />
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
          {!isDashboard && <div className="hidden lg:flex items-center gap-3 w-full">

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

          {/* Branch badge for Cabang users */}
          {user.branchName && (
            <Badge variant="outline" className="hidden h-8 items-center gap-1.5 border-transparent bg-sky-500/10 px-3 text-xs font-semibold text-sky-700 md:flex dark:text-sky-300">
              <Building2 className="w-3.5 h-3.5 text-sky-600" />
              {user.branchName}
            </Badge>
          )}

          <ThemeToggle className="inline-flex" />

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
          </div>}
        </header>

        <main ref={content} className={cn("flex-1 overflow-y-auto relative", user.role === "SPI" ? "pb-[calc(4rem+env(safe-area-inset-bottom))] lg:pb-0" : "pb-28 sm:pb-0", isDashboard && "bg-card")}>
          {children}
        </main>
      </div>

      {/* Floating Island Bottom Dock & Action FAB (Khusus Smartphone & PWA ala Linear/iOS) */}
      <FloatingBottomDock />
    </div>
  );
}
