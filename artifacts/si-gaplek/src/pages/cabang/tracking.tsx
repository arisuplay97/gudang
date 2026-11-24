import { useState, useMemo, useRef, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import { apiFetch } from "@/lib/api";
import { formatDate, escapeHtml } from "@/lib/utils";
import { useAuth } from "@/lib/auth-context";
import { useIsMobile } from "@/hooks/use-mobile";
import { MobileTrackingView } from "@/components/mobile/mobile-tracking-view";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import {
  List,
  Table as TableIcon,
  Kanban,
  Map as MapIcon,
  Search,
  Filter,
  CheckCircle2,
  Clock,
  ShieldAlert,
  ShieldCheck,
  Package,
  Layers,
  MapPin,
  ExternalLink,
  ChevronRight,
  Sparkles,
  ArrowRight,
  Calendar,
  Building2,
  Download,
  Eye,
  Camera,
  RotateCcw,
  Maximize2,
} from "lucide-react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

// Fix Leaflet marker icons in bundlers
// @ts-ignore
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
  iconUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
  shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
});

const verifiedMarkerIcon = L.divIcon({
  className: "gis-radar-marker",
  html: `
    <div class="relative flex items-center justify-center w-7 h-7 cursor-pointer group pointer-events-auto">
      <span class="relative inline-flex items-center justify-center w-[18px] h-[18px] rounded-full bg-white shadow-md transition-transform duration-150 group-hover:scale-115" style="border: 2.5px solid #059669; box-shadow: 0 2px 5px rgba(0,0,0,0.35);">
        <span class="w-[7px] h-[7px] rounded-full bg-emerald-600"></span>
      </span>
    </div>
  `,
  iconSize: [28, 28],
  iconAnchor: [14, 14],
  popupAnchor: [0, -14],
});

function TrackingMapLeaflet({ gisLocations = [] }: { gisLocations?: any[] }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapInstance = useRef<any>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    if (!mapInstance.current) {
      const map = L.map(containerRef.current, { attributionControl: false }).setView([-8.6705, 116.1155], 11);
      L.tileLayer("https://mt{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}", {
        subdomains: ["0", "1", "2", "3"],
        maxZoom: 20,
      }).addTo(map);
      mapInstance.current = map;
    }

    const map = mapInstance.current;
    map.eachLayer((layer: any) => {
      if (layer instanceof L.Marker) {
        map.removeLayer(layer);
      }
    });

    if (Array.isArray(gisLocations)) {
      gisLocations.forEach((loc: any) => {
        const lat = parseFloat(loc.verifiedLatitude || loc.latitude);
        const lon = parseFloat(loc.verifiedLongitude || loc.longitude);
        if (isNaN(lat) || isNaN(lon)) return;

        L.marker([lat, lon], { icon: verifiedMarkerIcon })
          .addTo(map)
          .bindPopup(`
            <div style="font-size: 12px; line-height: 1.4;">
              <p style="font-weight: bold; margin: 0 0 2px 0;">${escapeHtml(loc.itemName)}</p>
              <p style="font-family: monospace; color: #666; margin: 0 0 2px 0;">${escapeHtml(loc.itemCode)} · Ref: ${escapeHtml(loc.referenceNo)}</p>
              <p style="margin: 0;">Cabang: <strong>${escapeHtml(loc.branchName)}</strong></p>
              <p style="margin: 0;">Kuantitas: <strong>${escapeHtml(loc.allocationQuantity)} unit</strong></p>
              <p style="color: #059669; font-family: monospace; font-size: 10px; margin: 2px 0 0 0;">GPS: ${lat.toFixed(6)}, ${lon.toFixed(6)}</p>
            </div>
          `);
      });
    }
  }, [gisLocations]);

  return <div ref={containerRef} style={{ height: "100%", width: "100%", zIndex: 1 }} />;
}

interface TrackingItem {
  id: number;
  uuid: string;
  status: string;
  branchId: number;
  branchName?: string | null;
  transactionItemId: number;
  itemName: string;
  itemCode: string;
  referenceNo: string;
  quantity: number;
  totalQuantity: number;
  installedQuantity: number;
  remainingQuantity: number;
  isPartial: boolean;
  slaStatus: string;
  slaStartAt: string | null;
  slaDeadlineAt: string | null;
  receivedAt: string | null;
  receivedByName?: string | null;
  receivedByUsername?: string | null;
  installedAt: string | null;
  verifiedAt: string | null;
  createdAt: string;
}

interface Branch {
  id: number;
  name: string;
}

function PaginationControl({
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
  onPageSizeChange,
}: {
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (p: number) => void;
  onPageSizeChange: (s: number) => void;
}) {
  if (totalItems === 0) return null;

  const startIdx = (currentPage - 1) * pageSize + 1;
  const endIdx = Math.min(currentPage * pageSize, totalItems);

  // Generate page numbers to display
  const getPageNumbers = () => {
    const pages: (number | "...")[] = [];
    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      pages.push(1);
      if (currentPage > 3) pages.push("...");
      const start = Math.max(2, currentPage - 1);
      const end = Math.min(totalPages - 1, currentPage + 1);
      for (let i = start; i <= end; i++) pages.push(i);
      if (currentPage < totalPages - 2) pages.push("...");
      pages.push(totalPages);
    }
    return pages;
  };

  return (
    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-3 border-t text-xs">
      <div className="text-muted-foreground text-xs">
        Menampilkan <span className="font-medium text-foreground">{startIdx}-{endIdx}</span> dari{" "}
        <span className="font-medium text-foreground">{totalItems}</span> material
      </div>

      <div className="flex items-center gap-1 flex-wrap justify-center">
        <Button
          variant="outline"
          size="sm"
          className="h-8 px-2 text-xs"
          onClick={() => onPageChange(1)}
          disabled={currentPage === 1}
          title="Halaman Pertama"
        >
          &laquo;
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="h-8 px-2.5 text-xs"
          onClick={() => onPageChange(currentPage - 1)}
          disabled={currentPage === 1}
        >
          Sebelumnya
        </Button>

        {getPageNumbers().map((p, idx) =>
          p === "..." ? (
            <span key={`ellipsis-${idx}`} className="px-1 text-muted-foreground">
              ...
            </span>
          ) : (
            <Button
              key={p}
              variant={currentPage === p ? "default" : "outline"}
              size="sm"
              className={`h-8 min-w-8 px-2 text-xs font-mono ${
                currentPage === p ? "bg-primary text-primary-foreground font-semibold shadow-xs" : ""
              }`}
              onClick={() => onPageChange(p as number)}
            >
              {p}
            </Button>
          )
        )}

        <Button
          variant="outline"
          size="sm"
          className="h-8 px-2.5 text-xs"
          onClick={() => onPageChange(currentPage + 1)}
          disabled={currentPage === totalPages}
        >
          Selanjutnya
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="h-8 px-2 text-xs"
          onClick={() => onPageChange(totalPages)}
          disabled={currentPage === totalPages}
          title="Halaman Terakhir"
        >
          &raquo;
        </Button>
      </div>

      <div className="flex items-center gap-2">
        <span className="text-muted-foreground text-xs whitespace-nowrap">Baris:</span>
        <Select
          value={pageSize.toString()}
          onValueChange={(v) => {
            onPageSizeChange(parseInt(v));
            onPageChange(1);
          }}
        >
          <SelectTrigger className="h-8 w-[76px] text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="10">10</SelectItem>
            <SelectItem value="15">15</SelectItem>
            <SelectItem value="25">25</SelectItem>
            <SelectItem value="50">50</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}

const MONTHS = [
  { value: "all", label: "Semua Bulan" },
  { value: "1", label: "Januari" },
  { value: "2", label: "Februari" },
  { value: "3", label: "Maret" },
  { value: "4", label: "April" },
  { value: "5", label: "Mei" },
  { value: "6", label: "Juni" },
  { value: "7", label: "Juli" },
  { value: "8", label: "Agustus" },
  { value: "9", label: "September" },
  { value: "10", label: "Oktober" },
  { value: "11", label: "November" },
  { value: "12", label: "Desember" },
];

const YEARS = [
  { value: "all", label: "Semua Tahun" },
  { value: "2026", label: "2026" },
  { value: "2025", label: "2025" },
  { value: "2024", label: "2024" },
];

const STEPS = [
  { key: "BARANG_KELUAR", label: "Keluar Gudang", desc: "Material dirilis dari gudang pusat" },
  { key: "DITERIMA_CABANG", label: "Diterima Cabang", desc: "Surat jalan & QR diverifikasi cabang" },
  { key: "MENUNGGU_PEMASANGAN", label: "Alokasi Titik Fisik", desc: "Kuantitas dialokasikan ke titik pemasangan" },
  { key: "MENUNGGU_VERIFIKASI", label: "Pemasangan Selesai", desc: "Foto bukti watermark & GPS terkirim" },
  { key: "TERVERIFIKASI", label: "Terverifikasi (GIS)", desc: "Audit SPI disetujui & tercatat di peta" },
];

export default function CabangTrackingPage() {
  const [, setLocation] = useLocation();
  const { user } = useAuth();
  const isMobile = useIsMobile();

  // Mode view switcher with persistence
  const [viewMode, setViewMode] = useState<"list" | "table" | "board" | "map">(() => {
    return (localStorage.getItem("material_tracking_view") as any) || "list";
  });

  const handleViewChange = (mode: "list" | "table" | "board" | "map") => {
    setViewMode(mode);
    localStorage.setItem("material_tracking_view", mode);
  };

  // Filters: Search, Status, Month, Year, Branch
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [monthFilter, setMonthFilter] = useState("all");
  const [yearFilter, setYearFilter] = useState("all");
  const [branchFilter, setBranchFilter] = useState("all");
  const [selectedTrackingUuid, setSelectedTrackingUuid] = useState<string | null>(null);
  const [detailModalTab, setDetailModalTab] = useState<"timeline" | "allocations" | "events">("timeline");
  const [zoomTrackingPhoto, setZoomTrackingPhoto] = useState<{ url: string; title: string } | null>(null);

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  // Fetch Tracking Data
  const { data: trackingResponse, isLoading } = useQuery({
    queryKey: ["cabang-tracking"],
    queryFn: () => apiFetch<{ data: TrackingItem[] }>("/api/tracking?limit=1000"),
  });

  // Fetch Branches for filter
  const { data: branchesResponse } = useQuery({
    queryKey: ["branches"],
    queryFn: () => apiFetch<{ data: Branch[] } | Branch[]>("/api/branches"),
  });

  const branchList = useMemo(() => {
    if (Array.isArray(branchesResponse)) return branchesResponse;
    if (branchesResponse && typeof branchesResponse === "object" && Array.isArray((branchesResponse as any).data)) {
      return (branchesResponse as any).data;
    }
    return [];
  }, [branchesResponse]);

  // Fetch GIS Locations for Map View (Verified only according to PRD Section 8)
  const { data: gisLocations } = useQuery({
    queryKey: ["gis-material-locations"],
    queryFn: () => apiFetch<any[]>("/api/gis/material-locations"),
    enabled: viewMode === "map",
  });

  // Fetch Detail Data for active modal
  const { data: detailData, isLoading: isDetailLoading, refetch: refetchDetail } = useQuery({
    queryKey: ["tracking-detail", selectedTrackingUuid],
    queryFn: () => apiFetch<any>(`/api/tracking/${selectedTrackingUuid}`),
    enabled: !!selectedTrackingUuid,
  });

  const rawList: TrackingItem[] = useMemo(() => {
    let list: TrackingItem[] = [];
    if (Array.isArray(trackingResponse?.data)) list = trackingResponse.data;
    else if (Array.isArray(trackingResponse)) list = trackingResponse as any;

    // Strict Branch Lockdown: CABANG users can ONLY see their own branch!
    if (user?.role === "CABANG") {
      list = list.filter((item) => {
        if (user.branchId && item.branchId && item.branchId !== user.branchId) return false;
        if (user.branchName && item.branchName && !item.branchName.toLowerCase().includes(user.branchName.toLowerCase())) return false;
        return true;
      });
    }
    return list;
  }, [trackingResponse, user]);

  const selectedTrackingItem = useMemo(() => {
    if (!selectedTrackingUuid) return null;
    return rawList.find((t) => t.uuid === selectedTrackingUuid || String(t.id) === String(selectedTrackingUuid)) || null;
  }, [selectedTrackingUuid, rawList]);

  // KPI Calculations
  const kpis = useMemo(() => {
    const total = rawList.length;
    const waitingReceive = rawList.filter((t) => t.status === "MENUNGGU_DITERIMA").length;
    const installed = rawList.filter((t) => t.status === "MENUNGGU_PEMASANGAN" || t.status === "TERPASANG").length;
    const waitingVerification = rawList.filter((t) => t.status === "MENUNGGU_VERIFIKASI").length;
    const overdue = rawList.filter((t) => t.slaStatus === "OVERDUE").length;
    return { total, waitingReceive, installed, waitingVerification, overdue };
  }, [rawList]);

  // Filtered List based on Search, Status, Month, Year, and Branch
  const filteredList = useMemo(() => {
    return rawList.filter((item) => {
      // 1. Search term
      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase();
        const matches =
          item.itemName.toLowerCase().includes(term) ||
          item.itemCode.toLowerCase().includes(term) ||
          (item.referenceNo ?? "").toLowerCase().includes(term) ||
          (item.branchName ?? "").toLowerCase().includes(term);
        if (!matches) return false;
      }

      // 2. Status
      if (statusFilter !== "all" && item.status !== statusFilter) {
        return false;
      }

      // 3. Month Filter
      if (monthFilter !== "all") {
        const itemDate = new Date(item.createdAt);
        if (itemDate.getMonth() + 1 !== parseInt(monthFilter)) {
          return false;
        }
      }

      // 4. Year Filter
      if (yearFilter !== "all") {
        const itemDate = new Date(item.createdAt);
        if (itemDate.getFullYear() !== parseInt(yearFilter)) {
          return false;
        }
      }

      // 5. Branch Filter
      if (branchFilter !== "all") {
        if (item.branchId !== parseInt(branchFilter) && item.branchName !== branchFilter) {
          return false;
        }
      }

      return true;
    });
  }, [rawList, searchTerm, statusFilter, monthFilter, yearFilter, branchFilter]);

  // Reset to page 1 on filter changes
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, statusFilter, monthFilter, yearFilter, branchFilter]);

  const totalFiltered = filteredList.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);

  const paginatedList = useMemo(() => {
    const start = (safeCurrentPage - 1) * pageSize;
    return filteredList.slice(start, start + pageSize);
  }, [filteredList, safeCurrentPage, pageSize]);

  const hasActiveFilters =
    searchTerm !== "" ||
    statusFilter !== "all" ||
    monthFilter !== "all" ||
    yearFilter !== "all" ||
    branchFilter !== "all";

  const resetFilters = () => {
    setSearchTerm("");
    setStatusFilter("all");
    setMonthFilter("all");
    setYearFilter("all");
    setBranchFilter("all");
    setCurrentPage(1);
  };

  // Restrained, executive status badge (Clean, subtle, non-AI-slop)
  const getStatusBadge = (status: string) => {
    switch (status) {
      case "MENUNGGU_DITERIMA":
        return (
          <Badge variant="outline" className="border-border text-muted-foreground bg-muted/40 font-medium text-[11px]">
            Menunggu Diterima
          </Badge>
        );
      case "DITERIMA_CABANG":
        return (
          <Badge variant="outline" className="border-emerald-500/40 text-emerald-700 dark:text-emerald-400 bg-emerald-50/40 dark:bg-emerald-950/20 font-medium text-[11px]">
            Diterima Cabang
          </Badge>
        );
      case "MENUNGGU_PEMASANGAN":
        return (
          <Badge variant="outline" className="border-border text-foreground bg-muted/70 font-medium text-[11px]">
            Alokasi Titik
          </Badge>
        );
      case "MENUNGGU_VERIFIKASI":
        return (
          <Badge variant="outline" className="border-amber-500/40 text-amber-700 dark:text-amber-400 bg-amber-50/30 dark:bg-amber-950/20 font-medium text-[11px]">
            Menunggu Verifikasi
          </Badge>
        );
      case "TERVERIFIKASI":
        return (
          <Badge variant="outline" className="border-emerald-600/30 text-emerald-700 dark:text-emerald-400 bg-emerald-50/40 dark:bg-emerald-950/20 font-medium text-[11px] gap-1">
            <CheckCircle2 className="w-3 h-3" /> Terverifikasi (GIS)
          </Badge>
        );
      default:
        return (
          <Badge variant="outline" className="text-[11px]">
            {status}
          </Badge>
        );
    }
  };

  // Format durasi keterlambatan SLA
  const formatOverdueDuration = (deadline?: string | null) => {
    if (!deadline) return "";
    const diffMs = Date.now() - new Date(deadline).getTime();
    if (diffMs <= 0) return "";
    const totalHours = Math.floor(diffMs / (1000 * 60 * 60));
    const days = Math.floor(totalHours / 24);
    const hours = totalHours % 24;

    if (days > 0 && hours > 0) {
      return `${days} hari ${hours} Jam`;
    } else if (days > 0) {
      return `${days} hari`;
    } else {
      return `${hours} Jam`;
    }
  };

  // Restrained SLA badge
  const getSlaIndicator = (slaStatus: string, deadline?: string | null) => {
    switch (slaStatus) {
      case "NORMAL":
        return (
          <span className="text-muted-foreground text-xs flex items-center gap-1 font-mono">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> SLA Normal
          </span>
        );
      case "WARNING":
        return (
          <span className="text-amber-600 dark:text-amber-400 text-xs flex items-center gap-1 font-mono">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500" /> &lt; 48 Jam
          </span>
        );
      case "KRITIS":
        return (
          <span className="text-rose-600 dark:text-rose-400 text-xs flex items-center gap-1 font-mono font-medium">
            <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-ping" /> &lt; 24 Jam
          </span>
        );
      case "OVERDUE": {
        const overdueText = formatOverdueDuration(deadline);
        return (
          <Badge variant="outline" className="border-rose-500/40 text-rose-600 dark:text-rose-400 bg-rose-50/40 dark:bg-rose-950/30 text-[10px] font-mono">
            {overdueText ? `SLA Terlewat ${overdueText}` : "SLA Terlewat"}
          </Badge>
        );
      }
      default:
        return null;
    }
  };

  const getStepIndex = (status: string) => {
    switch (status) {
      case "BARANG_KELUAR":
        return 0;
      case "MENUNGGU_DITERIMA":
        return 1;
      case "DITERIMA_CABANG":
      case "MENUNGGU_PEMASANGAN":
        return 2;
      case "TERPASANG":
      case "MENUNGGU_VERIFIKASI":
        return 3;
      case "TERVERIFIKASI":
        return 5;
      default:
        return 2;
    }
  };

  // Export Table View to CSV
  const exportToCSV = () => {
    if (filteredList.length === 0) return;
    const headers = ["Nama Material", "Kode", "No Ref", "Cabang", "Total Qty", "Terpasang", "Sisa", "Status", "SLA"];
    const rows = filteredList.map((t) => [
      `"${t.itemName}"`,
      `"${t.itemCode}"`,
      `"${t.referenceNo}"`,
      `"${t.branchName || "-"}"`,
      t.totalQuantity,
      t.installedQuantity,
      t.remainingQuantity,
      `"${t.status}"`,
      `"${t.slaStatus}"`,
    ]);
    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `material_tracking_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  if (isMobile) {
    return <MobileTrackingView items={filteredList} isLoading={isLoading} />;
  }

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-7xl mx-auto">
      {/* ─── Top Header & View Switcher ─── */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Material Tracking
          </h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            Monitoring material perpipaan & distribusi fisik cabang
          </p>
        </div>

        {/* 4 View Modes Switcher */}
        <div className="bg-muted/60 p-1 rounded-lg border border-border flex items-center self-start md:self-auto">
          <Button
            variant={viewMode === "list" ? "secondary" : "ghost"}
            size="sm"
            className="h-8 gap-1.5 text-xs font-medium rounded-md shadow-xs"
            onClick={() => handleViewChange("list")}
          >
            <List className="w-3.5 h-3.5" /> List
          </Button>
          <Button
            variant={viewMode === "table" ? "secondary" : "ghost"}
            size="sm"
            className="h-8 gap-1.5 text-xs font-medium rounded-md shadow-xs"
            onClick={() => handleViewChange("table")}
          >
            <TableIcon className="w-3.5 h-3.5" /> Table
          </Button>
          <Button
            variant={viewMode === "board" ? "secondary" : "ghost"}
            size="sm"
            className="h-8 gap-1.5 text-xs font-medium rounded-md shadow-xs"
            onClick={() => handleViewChange("board")}
          >
            <Kanban className="w-3.5 h-3.5" /> Board
          </Button>
        </div>
      </div>

      {/* ─── Clean Executive KPI Cards (No Rainbow Colors) ─── */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {[
          { label: "Total Material", count: kpis.total, filterVal: "all", icon: Layers },
          { label: "Menunggu Terima", count: kpis.waitingReceive, filterVal: "MENUNGGU_DITERIMA", icon: Clock },
          { label: "Alokasi / Pasang", count: kpis.installed, filterVal: "MENUNGGU_PEMASANGAN", icon: Package },
          { label: "Verifikasi SPI", count: kpis.waitingVerification, filterVal: "MENUNGGU_VERIFIKASI", icon: ShieldCheck },
          { label: "Melewati Batas SLA", count: kpis.overdue, filterVal: "OVERDUE", icon: ShieldAlert },
        ].map((card) => {
          const isActive =
            card.filterVal === "all"
              ? statusFilter === "all"
              : card.filterVal === "OVERDUE"
              ? false
              : statusFilter === card.filterVal;

          return (
            <Card
              key={card.label}
              onClick={() => {
                if (card.filterVal === "all") setStatusFilter("all");
                else if (card.filterVal === "OVERDUE") {
                  // toggle overdue
                  setStatusFilter("all");
                } else {
                  setStatusFilter(statusFilter === card.filterVal ? "all" : card.filterVal);
                }
              }}
              className={`cursor-pointer transition-all border border-border/80 bg-card hover:border-primary/40 hover:shadow-md shadow-xs ${
                isActive ? "border-primary/60 bg-primary/[0.04] shadow-[0_0_0_3px_hsl(var(--primary)/0.12)]" : ""
              }`}
            >
              <CardContent className="p-3.5 flex items-center justify-between">
                <div>
                  <p className="text-xs text-muted-foreground font-medium">{card.label}</p>
                  <p className="text-2xl font-semibold tracking-tight text-foreground mt-0.5">{card.count}</p>
                </div>
                <div className="w-8 h-8 rounded-md bg-muted/60 flex items-center justify-center text-muted-foreground">
                  <card.icon className="w-4 h-4" />
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* ─── Filter Bar: Search, Status, Bulan, Tahun, Cabang ─── */}
      <div className="bg-card p-3 rounded-xl border border-border/80 shadow-xs space-y-2">
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2.5 items-center">
          {/* 1. Pencarian */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              placeholder="Cari material, kode, ref..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-8 bg-background h-8 text-xs font-normal"
            />
          </div>

          {/* 2. Status */}
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="bg-background h-8 text-xs">
              <SelectValue placeholder="Semua Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua Status</SelectItem>
              <SelectItem value="MENUNGGU_DITERIMA">Menunggu Diterima</SelectItem>
              <SelectItem value="DITERIMA_CABANG">Diterima Cabang</SelectItem>
              <SelectItem value="MENUNGGU_PEMASANGAN">Alokasi Titik</SelectItem>
              <SelectItem value="MENUNGGU_VERIFIKASI">Menunggu Verifikasi</SelectItem>
              <SelectItem value="TERVERIFIKASI">Terverifikasi (GIS)</SelectItem>
            </SelectContent>
          </Select>

          {/* 3. Filter Bulan */}
          <Select value={monthFilter} onValueChange={setMonthFilter}>
            <SelectTrigger className="bg-background h-8 text-xs">
              <SelectValue placeholder="Bulan" />
            </SelectTrigger>
            <SelectContent>
              {MONTHS.map((m) => (
                <SelectItem key={m.value} value={m.value}>
                  {m.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* 4. Filter Tahun */}
          <Select value={yearFilter} onValueChange={setYearFilter}>
            <SelectTrigger className="bg-background h-8 text-xs">
              <SelectValue placeholder="Tahun" />
            </SelectTrigger>
            <SelectContent>
              {YEARS.map((y) => (
                <SelectItem key={y.value} value={y.value}>
                  {y.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* 5. Filter Cabang (Hanya untuk Admin / Gudang Pusat, Cabang dikunci ke wilayahnya) */}
          {user?.role !== "CABANG" ? (
            <div className="flex items-center gap-1.5">
              <Select value={branchFilter} onValueChange={setBranchFilter}>
                <SelectTrigger className="bg-background h-8 text-xs flex-1">
                  <SelectValue placeholder="Cabang" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Semua Cabang</SelectItem>
                  {branchList.map((b: any) => (
                    <SelectItem key={b.id} value={b.id.toString()}>
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {hasActiveFilters && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground shrink-0"
                  onClick={resetFilters}
                  title="Reset Filter"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </Button>
              )}
            </div>
          ) : (
            hasActiveFilters && (
              <Button
                variant="ghost"
                size="sm"
                className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground justify-start"
                onClick={resetFilters}
                title="Reset Filter"
              >
                <RotateCcw className="w-3.5 h-3.5 mr-1.5" /> Reset Filter
              </Button>
            )
          )}
        </div>
      </div>

      {/* ────────────────────────────────────────────────────────── */}
      {/* ─── 1. LIST VIEW (CLEAN ENTERPRISE CARDS — NON-AI-SLOP) ── */}
      {/* ────────────────────────────────────────────────────────── */}
      {viewMode === "list" && (
        <div className="space-y-2.5">
          {isLoading ? (
            Array(3)
              .fill(0)
              .map((_, i) => <Skeleton key={i} className="h-24 w-full rounded-xl" />)
          ) : filteredList.length === 0 ? (
            <Card className="border-dashed p-10 text-center bg-muted/20">
              <Package className="w-10 h-10 mx-auto text-muted-foreground/30 mb-2" />
              <p className="font-medium text-sm text-foreground">Tidak Ada Material Sesuai Filter</p>
              <p className="text-xs text-muted-foreground mt-1">Coba sesuaikan kata kunci pencarian atau reset filter.</p>
              {hasActiveFilters && (
                <Button variant="outline" size="sm" onClick={resetFilters} className="mt-3 text-xs">
                  Reset Semua Filter
                </Button>
              )}
            </Card>
          ) : (
            <>
              {paginatedList.map((track) => {
                const pct = Math.round((track.installedQuantity / (track.totalQuantity || 1)) * 100);

                return (
                  <Card
                    key={track.id}
                    className="p-4 border border-border/80 bg-card hover:border-primary/40 hover:shadow-md transition-colors shadow-xs group cursor-pointer"
                    onClick={() => setSelectedTrackingUuid(track.uuid)}
                  >
                    <div className="grid grid-cols-1 lg:grid-cols-12 items-center gap-4">
                      {/* Left: Material Info */}
                      <div className="lg:col-span-5 space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-semibold text-sm text-foreground group-hover:text-primary transition-colors">
                            {track.itemName}
                          </h3>
                          <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-muted/60 text-muted-foreground border border-border/50">
                            {track.itemCode}
                          </span>
                          <span className="text-xs text-muted-foreground font-mono">Ref: {track.referenceNo}</span>
                        </div>

                        <div className="flex items-center gap-3 text-xs text-muted-foreground flex-wrap">
                          <span className="flex items-center gap-1">
                            <Building2 className="w-3 h-3 text-muted-foreground/60" />
                            {track.branchName || "Cabang PDAM"}
                          </span>
                          {track.receivedByName && (
                            <>
                              <span>•</span>
                              <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                                Diterima: {track.receivedByName}
                              </span>
                            </>
                          )}
                          <span>•</span>
                          <span className="flex items-center gap-1">
                            <Calendar className="w-3 h-3 text-muted-foreground/60" />
                            {formatDate(track.createdAt)}
                          </span>
                        </div>
                      </div>

                      {/* Middle: Progress Bar & Clean Text (Sejajar sempurna di semua baris) */}
                      <div className="lg:col-span-3 w-full space-y-1.5">
                        <div className="flex justify-between text-xs">
                          <span className="text-muted-foreground">Progress:</span>
                          <span className="text-foreground font-mono font-medium">
                            {track.installedQuantity} / {track.totalQuantity} ({pct}%)
                          </span>
                        </div>
                        <Progress value={pct} className="h-1.5" />
                        <p className="text-[11px] text-muted-foreground font-mono truncate">
                          {track.totalQuantity} dikirim · {track.installedQuantity} terpasang · {track.remainingQuantity} sisa
                        </p>
                      </div>

                      {/* Right: Subdued Status & Detail Button */}
                      <div className="lg:col-span-4 flex items-center justify-between lg:justify-end gap-3 pt-2 lg:pt-0 border-t lg:border-t-0">
                        <div className="flex flex-col items-start lg:items-end gap-1 shrink-0">
                          {getStatusBadge(track.status)}
                          {getSlaIndicator(track.slaStatus, track.slaDeadlineAt)}
                        </div>

                        <Button
                          size="sm"
                          variant="outline"
                          className="gap-1 text-xs shadow-xs shrink-0 whitespace-nowrap"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedTrackingUuid(track.uuid);
                          }}
                        >
                          Detail Pelacakan
                          <ChevronRight className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </div>
                  </Card>
                );
              })}

              {/* Pagination Controls */}
              {filteredList.length > 0 && (
                <PaginationControl
                  currentPage={safeCurrentPage}
                  totalPages={totalPages}
                  totalItems={totalFiltered}
                  pageSize={pageSize}
                  onPageChange={setCurrentPage}
                  onPageSizeChange={setPageSize}
                />
              )}
            </>
          )}
        </div>
      )}

      {/* ────────────────────────────────────────────────────────── */}
      {/* ─── 2. TABLE VIEW (DENSE DATA TABLE) ───────────────────── */}
      {/* ────────────────────────────────────────────────────────── */}
      {viewMode === "table" && (
        <Card className="border border-border/80 shadow-xs overflow-hidden">
          <div className="p-3 bg-muted/20 border-b flex justify-between items-center text-xs">
            <span className="font-medium text-muted-foreground">
              Total {filteredList.length} Material Tracking
            </span>
            <Button size="sm" variant="outline" className="h-7 text-xs gap-1.5" onClick={exportToCSV}>
              <Download className="w-3.5 h-3.5" /> Export CSV
            </Button>
          </div>

          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/30">
                  <TableHead className="font-semibold text-xs">Material</TableHead>
                  <TableHead className="text-xs">Kode</TableHead>
                  <TableHead className="text-xs">Ref Transaksi</TableHead>
                  <TableHead className="text-xs">Cabang</TableHead>
                  <TableHead className="text-right text-xs">Qty</TableHead>
                  <TableHead className="text-right text-xs">Terpasang</TableHead>
                  <TableHead className="text-right text-xs">Sisa</TableHead>
                  <TableHead className="text-center text-xs">Status</TableHead>
                  <TableHead className="text-center text-xs">SLA</TableHead>
                  <TableHead className="text-xs">Tanggal</TableHead>
                  <TableHead className="text-right text-xs">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  Array(5)
                    .fill(0)
                    .map((_, i) => (
                      <TableRow key={i}>
                        <TableCell colSpan={11}>
                          <Skeleton className="h-7 w-full" />
                        </TableCell>
                      </TableRow>
                    ))
                ) : filteredList.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={11} className="py-10 text-center text-muted-foreground text-xs">
                      Tidak ada data yang cocok dengan filter pencarian.
                    </TableCell>
                  </TableRow>
                ) : (
                  paginatedList.map((t) => (
                    <TableRow
                      key={t.id}
                      className="cursor-pointer hover:bg-muted/30 transition-colors text-xs"
                      onClick={() => setSelectedTrackingUuid(t.uuid)}
                    >
                      <TableCell className="font-medium text-foreground">{t.itemName}</TableCell>
                      <TableCell className="font-mono text-muted-foreground">{t.itemCode}</TableCell>
                      <TableCell className="font-mono">{t.referenceNo}</TableCell>
                      <TableCell className="text-xs">
                        <div className="font-medium text-foreground">{t.branchName || "—"}</div>
                        {t.receivedByName ? (
                          <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono block">
                            Diterima: {t.receivedByName}
                          </span>
                        ) : t.status === "MENUNGGU_DITERIMA" ? (
                          <span className="text-[10px] text-amber-600 block">Menunggu Terima</span>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-right font-mono">{t.totalQuantity}</TableCell>
                      <TableCell className="text-right font-mono font-medium text-foreground">
                        {t.installedQuantity}
                      </TableCell>
                      <TableCell className="text-right font-mono text-muted-foreground">
                        {t.remainingQuantity}
                      </TableCell>
                      <TableCell className="text-center">{getStatusBadge(t.status)}</TableCell>
                      <TableCell className="text-center">{getSlaIndicator(t.slaStatus, t.slaDeadlineAt)}</TableCell>
                      <TableCell className="text-muted-foreground">{formatDate(t.createdAt)}</TableCell>
                      <TableCell className="text-right">
                        <Button size="icon" variant="ghost" className="h-7 w-7">
                          <Eye className="w-3.5 h-3.5" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          {/* Table Pagination Controls */}
          {filteredList.length > 0 && (
            <div className="p-3 bg-muted/10 border-t">
              <PaginationControl
                currentPage={safeCurrentPage}
                totalPages={totalPages}
                totalItems={totalFiltered}
                pageSize={pageSize}
                onPageChange={setCurrentPage}
                onPageSizeChange={setPageSize}
              />
            </div>
          )}
        </Card>
      )}

      {/* ────────────────────────────────────────────────────────── */}
      {/* ─── 3. BOARD / KANBAN VIEW ─────────────────────────────── */}
      {/* ────────────────────────────────────────────────────────── */}
      {viewMode === "board" && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5 overflow-x-auto pb-4">
          {[
            {
              id: "COL_1",
              title: "Barang Keluar",
              desc: "Menunggu Diterima Cabang",
              filterFn: (t: TrackingItem) => t.status === "MENUNGGU_DITERIMA",
            },
            {
              id: "COL_2",
              title: "Diterima Cabang",
              desc: "Surat Jalan Telah Discan",
              filterFn: (t: TrackingItem) => t.status === "DITERIMA_CABANG",
            },
            {
              id: "COL_3",
              title: "Pemasangan Fisik",
              desc: "Alokasi & Bukti Pemasangan",
              filterFn: (t: TrackingItem) =>
                t.status === "MENUNGGU_PEMASANGAN" || t.status === "MENUNGGU_VERIFIKASI" || t.status === "TERPASANG",
            },
            {
              id: "COL_4",
              title: "Terverifikasi (GIS)",
              desc: "Tercatat Resmi di Peta",
              filterFn: (t: TrackingItem) => t.status === "TERVERIFIKASI",
            },
          ].map((col) => {
            const itemsInCol = filteredList.filter(col.filterFn);

            return (
              <div key={col.id} className="bg-muted/30 rounded-xl p-3 border border-border/80 flex flex-col min-h-[420px]">
                {/* Column Header */}
                <div className="flex items-center justify-between pb-2 border-b mb-2.5">
                  <div>
                    <h3 className="font-semibold text-xs text-foreground tracking-wide">{col.title}</h3>
                    <p className="text-[10px] text-muted-foreground">{col.desc}</p>
                  </div>
                  <Badge variant="secondary" className="font-mono text-xs">
                    {itemsInCol.length}
                  </Badge>
                </div>

                {/* Column Cards */}
                <div className="space-y-2 flex-1 overflow-y-auto max-h-[580px] pr-1">
                  {itemsInCol.length === 0 ? (
                    <div className="text-center py-10 text-xs text-muted-foreground border border-dashed rounded-lg">
                      Tidak ada material
                    </div>
                  ) : (
                    itemsInCol.map((track) => (
                      <Card
                        key={track.id}
                        className="p-3 border border-border/80 shadow-xs cursor-pointer hover:border-primary/40 hover:shadow-md transition-all bg-card"
                        onClick={() => setSelectedTrackingUuid(track.uuid)}
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-start justify-between gap-1">
                            <h4 className="font-medium text-xs text-foreground leading-tight">
                              {track.itemName}
                            </h4>
                            {getSlaIndicator(track.slaStatus, track.slaDeadlineAt)}
                          </div>

                          <p className="font-mono text-[10px] text-muted-foreground">
                            {track.itemCode} · Ref: {track.referenceNo}
                          </p>

                          <div className="pt-1 border-t flex justify-between items-center text-[11px]">
                            <span className="text-muted-foreground">
                              Qty: <strong className="text-foreground">{track.installedQuantity} / {track.totalQuantity}</strong>
                            </span>
                            <span className="text-muted-foreground text-[10px] flex items-center gap-0.5 hover:text-foreground">
                              Detail <ChevronRight className="w-3 h-3" />
                            </span>
                          </div>
                        </div>
                      </Card>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ────────────────────────────────────────────────────────── */}
      {/* ─── 4. MAP VIEW (VERIFIED GIS ONLY) ────────────────────── */}
      {/* ────────────────────────────────────────────────────────── */}
      {viewMode === "map" && (
        <Card className="border border-border/80 shadow-xs overflow-hidden p-0">
          <div className="p-3 bg-muted/20 border-b flex justify-between items-center text-xs">
            <div className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-emerald-600" />
              <span className="font-semibold text-foreground">
                Peta Titik Pemasangan Terverifikasi (GIS Resmi)
              </span>
            </div>
            <Badge variant="outline" className="text-xs text-emerald-600 border-emerald-300 bg-emerald-50 dark:bg-emerald-950/20">
              {gisLocations?.length || 0} Titik Terverifikasi
            </Badge>
          </div>

          <div className="h-[500px] w-full relative">
            <style>{`
              .gis-radar-marker {
                background: transparent !important;
                border: none !important;
                display: flex !important;
                align-items: center !important;
                justify-content: center !important;
              }
            `}</style>
            <TrackingMapLeaflet gisLocations={gisLocations} />
          </div>
        </Card>
      )}

      {/* ────────────────────────────────────────────────────────── */}
      {/* ─── 5. DETAIL MATERIAL JOURNEY MODAL ───────────────────── */}
      {/* ────────────────────────────────────────────────────────── */}
      <Dialog open={selectedTrackingUuid !== null} onOpenChange={(o) => !o && setSelectedTrackingUuid(null)}>
        <DialogContent className="max-w-2xl max-h-[88vh] overflow-hidden p-0 border border-border/90 shadow-xl bg-card">
          <AnimatePresence mode="wait">
            {selectedTrackingUuid && (
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: 8 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={{ duration: 0.2, ease: "easeOut" }}
                className="flex flex-col h-full max-h-[88vh]"
              >
                {/* Modal Header */}
                <DialogHeader className="p-5 pb-3 border-b bg-muted/20">
                  <div className="space-y-0.5">
                    <DialogTitle className="text-base font-semibold text-foreground">
                      Progress Material (Pelacakan)
                    </DialogTitle>
                    <p className="text-xs text-muted-foreground">
                      Pelacakan siklus hidup material dari gudang pusat hingga titik pasang fisik.
                    </p>
                  </div>
                </DialogHeader>

                {/* Modal Body with Scroll */}
                <div className="p-5 overflow-y-auto space-y-4 flex-1">
                  {(() => {
                    const modalItem = detailData?.transactionItem || detailData?.item || selectedTrackingItem;
                    const modalTracking = detailData?.tracking || selectedTrackingItem;
                    const modalBranch = detailData?.branch || (selectedTrackingItem?.branchName ? { name: selectedTrackingItem.branchName } : null);
                    const modalAllocations = detailData?.allocations || [];
                    const modalEvents = detailData?.events || [];
                    const modalSummary = detailData?.summary || {
                      totalQuantity: selectedTrackingItem?.totalQuantity || selectedTrackingItem?.quantity || 0,
                      installedQuantity: selectedTrackingItem?.installedQuantity || 0,
                      remainingQuantity: selectedTrackingItem?.remainingQuantity || 0,
                      isPartial: selectedTrackingItem?.isPartial || false,
                    };

                    if (isDetailLoading && !modalItem) {
                      return (
                        <div className="py-12 text-center space-y-3">
                          <Skeleton className="h-20 w-full rounded-xl" />
                          <Skeleton className="h-36 w-full rounded-xl" />
                        </div>
                      );
                    }

                    if (!modalItem && !isDetailLoading) {
                      return (
                        <div className="py-12 text-center space-y-3">
                          <p className="text-sm font-medium text-foreground">Data pelacakan tidak dapat dimuat</p>
                          <p className="text-xs text-muted-foreground">Silakan periksa koneksi atau coba muat ulang.</p>
                          <Button size="sm" variant="outline" onClick={() => refetchDetail()}>
                            Muat Ulang
                          </Button>
                        </div>
                      );
                    }

                    return (
                      <>
                        {/* Material Overview Card */}
                        <div className="p-4 rounded-xl bg-muted/30 border border-border/80 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <h3 className="font-semibold text-base text-foreground">
                                {modalItem?.itemName || "Material"}
                              </h3>
                              <p className="text-xs font-mono text-muted-foreground mt-0.5">
                                Kode: {modalItem?.itemCode || "—"}
                              </p>
                            </div>
                            {getStatusBadge(modalTracking?.status || "")}
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t text-xs">
                            <div>
                              <span className="text-[11px] text-muted-foreground block">Ref:</span>
                              <strong className="font-mono text-foreground text-xs">
                                {modalItem?.referenceNo || "—"}
                              </strong>
                            </div>
                            <div>
                              <span className="text-[11px] text-muted-foreground block">Total Keluar:</span>
                              <strong className="text-foreground text-xs">
                                {modalItem?.quantity ?? modalSummary?.totalQuantity ?? "—"} unit
                              </strong>
                            </div>
                            <div>
                              <span className="text-[11px] text-muted-foreground block">Gudang Asal:</span>
                              <strong className="text-foreground text-xs">
                                {modalItem?.warehouseName ?? "Gudang Pusat"}
                              </strong>
                            </div>
                            <div>
                              <span className="text-[11px] text-muted-foreground block">Cabang Tujuan:</span>
                              <strong className="text-foreground text-xs">
                                {modalBranch?.name || selectedTrackingItem?.branchName || "Cabang"}
                              </strong>
                            </div>
                          </div>

                          {/* Status Penerimaan di Cabang */}
                          {(modalTracking?.receivedByName || modalTracking?.receivedAt) && (
                            <div className="pt-2 border-t flex flex-wrap items-center justify-between gap-2 text-xs bg-emerald-50/60 dark:bg-emerald-950/20 px-3 py-2 rounded-lg border border-emerald-200/50 dark:border-emerald-800/40">
                              <div className="flex items-center gap-1.5 text-emerald-800 dark:text-emerald-300 font-medium">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                <span>
                                  Diambil &amp; Diterima oleh: <strong className="text-foreground">{modalTracking.receivedByName || modalTracking.receivedByUsername || "Petugas Cabang"}</strong> ({modalBranch?.name || selectedTrackingItem?.branchName || "Cabang"})
                                </span>
                              </div>
                              {modalTracking.receivedAt && (
                                <span className="text-[11px] text-muted-foreground font-mono">
                                  {formatDate(modalTracking.receivedAt)}
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                      {/* Modal Internal Tabs */}
                      <Tabs value={detailModalTab} onValueChange={(v) => setDetailModalTab(v as any)}>
                        <TabsList className="grid grid-cols-3 w-full bg-muted/60 p-1 text-xs">
                          <TabsTrigger value="timeline">Alur Lifecycle</TabsTrigger>
                          <TabsTrigger value="allocations">
                            Titik Alokasi ({modalAllocations.length})
                          </TabsTrigger>
                          <TabsTrigger value="events">Audit Log ({modalEvents.length})</TabsTrigger>
                        </TabsList>

                        {/* ─── TAB 1: ANIMATED TIMELINE ─── */}
                        <TabsContent value="timeline" className="pt-3 space-y-4">
                          {(() => {
                            const allEvidences = modalAllocations.flatMap((a: any) => a.evidence || []);
                            const allVerifications = modalAllocations.flatMap((a: any) => a.verifications || []);

                            // Outbound info
                            const outboundTime =
                              modalItem?.releasedAt ||
                              modalItem?.transactionDate ||
                              modalTracking?.slaStartAt ||
                              modalTracking?.createdAt;
                            const outboundWarehouse = modalItem?.warehouseName || "Gudang Pusat";
                            const outboundPerson = modalItem?.createdByName || modalItem?.createdByUsername;
                            const outboundRef = modalItem?.referenceNo || selectedTrackingItem?.referenceNo;

                            // Installer info
                            const installerName =
                              modalTracking?.technicianNames ||
                              modalTracking?.installedByName ||
                              modalTracking?.installedByUsername ||
                              allEvidences.map((e: any) => e.technicianNames).find(Boolean) ||
                              allEvidences.map((e: any) => e.capturedByName || e.capturedByUsername).find(Boolean) ||
                              modalEvents.find((e: any) => e.eventType === "PEMASANGAN")?.userName ||
                              "";
                            const installDate =
                              modalTracking?.installedAt ||
                              allEvidences.map((e: any) => e.clientCaptureTime || e.createdAt).find(Boolean) ||
                              modalEvents.find((e: any) => e.eventType === "PEMASANGAN")?.eventTime ||
                              null;

                            // Verifier info
                            const verifierName =
                              modalTracking?.verifiedByName ||
                              modalTracking?.verifiedByUsername ||
                              allVerifications.map((v: any) => v.verifiedByName || v.verifiedByUsername).find(Boolean) ||
                              modalEvents.find((e: any) => e.eventType === "VERIFIKASI")?.userName ||
                              "";
                            const verifyDate =
                              modalTracking?.verifiedAt ||
                              allVerifications.map((v: any) => v.verifiedAt).find(Boolean) ||
                              modalEvents.find((e: any) => e.eventType === "VERIFIKASI")?.eventTime ||
                              null;
                            const verifyNotes =
                              modalTracking?.verificationNotes ||
                              allVerifications.map((v: any) => v.notes).find(Boolean) ||
                              "";

                            return (
                              <div className="relative pl-7 space-y-5 before:absolute before:left-3 before:top-3 before:bottom-3 before:w-0.5 before:bg-border">
                                {STEPS.map((step, idx) => {
                                  const currentIdx = getStepIndex(modalTracking?.status || "");
                                  const isDone = idx < currentIdx;
                                  const isCurrent = idx === currentIdx;

                                  return (
                                    <motion.div
                                      key={step.key}
                                      initial={{ opacity: 0, x: -8 }}
                                      animate={{ opacity: 1, x: 0 }}
                                      transition={{ delay: idx * 0.06 }}
                                      className="relative"
                                    >
                                      {/* Step Circle with Gentle Pulse for Current Step */}
                                      <div
                                        className={`absolute -left-7 top-0.5 w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all ${
                                          isDone
                                            ? "bg-emerald-500 border-emerald-500 text-white"
                                            : isCurrent
                                            ? "bg-foreground border-foreground text-background ring-3 ring-foreground/20"
                                            : "bg-background border-muted-foreground/30 text-muted-foreground/30"
                                        }`}
                                      >
                                        {isDone ? (
                                          <CheckCircle2 className="w-3.5 h-3.5" />
                                        ) : isCurrent ? (
                                          <span className="w-2 h-2 rounded-full bg-background" />
                                        ) : (
                                          <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/40" />
                                        )}
                                      </div>

                                      {/* Step Details */}
                                      <div className="p-3.5 rounded-xl border bg-card/60 space-y-1.5">
                                        <div className="flex items-center justify-between">
                                          <p className={`text-sm font-medium ${isCurrent ? "text-foreground font-semibold" : isDone ? "text-foreground" : "text-muted-foreground"}`}>
                                            {step.label}
                                          </p>
                                          {isDone && (
                                            <span className="text-[10px] text-emerald-600 font-semibold flex items-center gap-1">
                                              <CheckCircle2 className="w-3 h-3" /> Selesai
                                            </span>
                                          )}
                                          {isCurrent && <Badge variant="secondary" className="text-[10px]">Tahap Berjalan</Badge>}
                                        </div>
                                        <p className="text-xs text-muted-foreground">{step.desc}</p>

                                        {/* ── 1. Detail Keluar Gudang (Waktu keluar & asal gudang) ── */}
                                        {step.key === "BARANG_KELUAR" && (
                                          <div className="mt-2 p-2.5 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/60 dark:border-emerald-800/50 text-xs space-y-1">
                                            <div className="flex items-center gap-1.5 text-emerald-900 dark:text-emerald-200 font-medium">
                                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                              <span>
                                                Dikeluarkan dari: <strong className="text-foreground">{outboundWarehouse}</strong>
                                                {outboundPerson ? (
                                                  <> oleh <strong className="text-foreground">{outboundPerson}</strong></>
                                                ) : null}
                                              </span>
                                            </div>
                                            {outboundTime && (
                                              <p className="text-[11px] text-muted-foreground pl-5 font-mono">
                                                Waktu Keluar: {formatDate(outboundTime)}
                                              </p>
                                            )}
                                            {outboundRef && (
                                              <p className="text-[11px] text-muted-foreground pl-5 font-mono">
                                                Surat Jalan / BPB: {outboundRef}
                                              </p>
                                            )}
                                          </div>
                                        )}

                                        {/* ── 2. Detail Diterima Cabang (Petugas penerima cabang) ── */}
                                        {step.key === "DITERIMA_CABANG" && (modalTracking?.receivedAt || isDone || modalTracking?.status === "DITERIMA_CABANG") && (
                                          <div className="mt-2 p-2.5 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/60 dark:border-emerald-800/50 text-xs space-y-1">
                                            <div className="flex items-center gap-1.5 text-emerald-900 dark:text-emerald-200 font-medium">
                                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                              <span>
                                                Diterima oleh: <strong className="text-foreground">{modalTracking?.receivedByName || modalTracking?.receivedByUsername || "Petugas Cabang"}</strong> ({modalBranch?.name ?? "Cabang"})
                                              </span>
                                            </div>
                                            {modalTracking?.receivedAt && (
                                              <p className="text-[11px] text-muted-foreground pl-5 font-mono">
                                                Waktu Terima: {formatDate(modalTracking.receivedAt)}
                                              </p>
                                            )}
                                          </div>
                                        )}

                                        {/* Jika belum diterima */}
                                        {step.key === "DITERIMA_CABANG" && !isDone && modalTracking?.status === "MENUNGGU_DITERIMA" && (
                                          <div className="mt-2 p-2 rounded-lg bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200/50 text-[11px] text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                                            <Clock className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                                            <span>Menunggu verifikasi fisik &amp; konfirmasi penerimaan oleh petugas {modalBranch?.name ?? "Cabang"}</span>
                                          </div>
                                        )}

                                        {/* ── 3. Detail Alokasi Titik Fisik ── */}
                                        {step.key === "MENUNGGU_PEMASANGAN" && modalAllocations.length > 0 && (
                                          <div className="mt-2 p-2 rounded-lg bg-muted/40 border border-border/50 text-xs flex items-center justify-between text-muted-foreground">
                                            <span>Kuantitas dialokasikan ke <strong>{modalAllocations.length} titik fisik</strong></span>
                                            <span className="font-mono text-[11px] font-medium text-foreground">
                                              {modalSummary?.installedQuantity || 0} / {modalSummary?.totalQuantity || 0} unit
                                            </span>
                                          </div>
                                        )}

                                        {/* ── 4. Detail Pemasangan Selesai (Dipasang oleh siapa) ── */}
                                        {step.key === "MENUNGGU_VERIFIKASI" && (installerName || installDate || isDone || modalTracking?.status === "MENUNGGU_VERIFIKASI" || modalTracking?.status === "TERVERIFIKASI") && (
                                          <div className="mt-2 p-2.5 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/60 dark:border-emerald-800/50 text-xs space-y-1">
                                            <div className="flex items-center gap-1.5 text-emerald-900 dark:text-emerald-200 font-medium">
                                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                              <span>
                                                Dipasang oleh: <strong className="text-foreground">{installerName || "Petugas Teknisi Cabang"}</strong> ({modalBranch?.name ?? "Cabang"})
                                              </span>
                                            </div>
                                            {installDate && (
                                              <p className="text-[11px] text-muted-foreground pl-5 font-mono">
                                                Waktu Selesai: {formatDate(installDate)}
                                              </p>
                                            )}
                                            {allEvidences.length > 0 && allEvidences[0]?.latitude && (
                                              <p className="text-[11px] text-muted-foreground pl-5 font-mono text-[10px]">
                                                Geotag GPS: {Number(allEvidences[0].latitude).toFixed(6)}, {Number(allEvidences[0].longitude).toFixed(6)}
                                              </p>
                                            )}
                                          </div>
                                        )}

                                        {step.key === "MENUNGGU_VERIFIKASI" && !installerName && !installDate && !isDone && modalTracking?.status !== "MENUNGGU_VERIFIKASI" && modalTracking?.status !== "TERVERIFIKASI" && (
                                          <div className="mt-2 p-2 rounded-lg bg-muted/40 border border-border/50 text-[11px] text-muted-foreground flex items-center gap-1.5">
                                            <Clock className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />
                                            <span>Menunggu penyelesaian pemasangan dan upload bukti foto watermark oleh teknisi</span>
                                          </div>
                                        )}

                                        {/* ── 5. Detail Terverifikasi (Siapa verifikatornya) ── */}
                                        {step.key === "TERVERIFIKASI" && (modalTracking?.status === "TERVERIFIKASI" || verifierName || verifyDate) && (
                                          <div className="mt-2 p-2.5 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/60 dark:border-emerald-800/50 text-xs space-y-1">
                                            <div className="flex items-center gap-1.5 text-emerald-900 dark:text-emerald-200 font-medium">
                                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                              <span>
                                                Diverifikasi oleh: <strong className="text-foreground">{verifierName || "Auditor SPI"}</strong> (SPI Pusat)
                                              </span>
                                            </div>
                                            {verifyDate && (
                                              <p className="text-[11px] text-muted-foreground pl-5 font-mono">
                                                Waktu Verifikasi: {formatDate(verifyDate)}
                                              </p>
                                            )}
                                            {verifyNotes && (
                                              <p className="text-[11px] text-muted-foreground pl-5 italic">
                                                Catatan Audit: &ldquo;{verifyNotes}&rdquo;
                                              </p>
                                            )}
                                          </div>
                                        )}

                                        {step.key === "TERVERIFIKASI" && modalTracking?.status === "MENUNGGU_VERIFIKASI" && !verifierName && (
                                          <div className="mt-2 p-2 rounded-lg bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200/50 text-[11px] text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                                            <Clock className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                                            <span>Bukti foto &amp; geotagging GPS telah diunggah, menunggu audit verifikasi oleh tim SPI</span>
                                          </div>
                                        )}

                                        {step.key === "TERVERIFIKASI" && modalTracking?.status !== "TERVERIFIKASI" && modalTracking?.status !== "MENUNGGU_VERIFIKASI" && (
                                          <div className="mt-2 p-2 rounded-lg bg-muted/40 border border-border/50 text-[11px] text-muted-foreground flex items-center gap-1.5">
                                            <Clock className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />
                                            <span>Tahap akhir audit kesesuaian fisik dan radius GIS setelah material terpasang</span>
                                          </div>
                                        )}
                                      </div>
                                    </motion.div>
                                  );
                                })}
                              </div>
                            );
                          })()}
                        </TabsContent>

                        {/* ─── TAB 2: TITIK ALOKASI & EVIDENCE ─── */}
                        <TabsContent value="allocations" className="pt-3 space-y-3">
                          {modalAllocations.length === 0 ? (
                            <div className="text-center py-8 text-xs text-muted-foreground border border-dashed rounded-lg">
                              Belum ada alokasi titik fisik yang dibuat untuk material ini.
                            </div>
                          ) : (
                            modalAllocations.map((alloc: any, i: number) => {
                              const evidence = alloc.evidence?.[0];
                              const verification = alloc.verifications?.[0];
                              const isVerified = alloc.status === "VERIFIED" || modalTracking?.status === "TERVERIFIKASI";
                              const photoBefore = evidence?.photoBeforeUrl || evidence?.photoUrl;
                              const photoAfter = evidence?.photoAfterUrl || evidence?.photoUrl;

                              return (
                                <div
                                  key={alloc.id}
                                  className="p-3.5 rounded-xl border bg-card/60 space-y-3"
                                >
                                  {/* Allocation Header */}
                                  <div className="flex items-center justify-between">
                                    <h4 className="font-semibold text-sm text-foreground flex items-center gap-1.5">
                                      <MapPin className="w-4 h-4 text-primary" />
                                      Titik #{i + 1} ({alloc.quantity} unit)
                                    </h4>
                                    <Badge
                                      variant={isVerified ? "default" : "secondary"}
                                      className={
                                        isVerified
                                          ? "bg-emerald-600 text-white text-[10px] gap-1"
                                          : alloc.status === "MENUNGGU_VERIFIKASI" || evidence
                                          ? "bg-amber-100 text-amber-800 border-amber-200 text-[10px] gap-1"
                                          : "text-[10px]"
                                      }
                                    >
                                      {isVerified ? (
                                        <>
                                          <ShieldCheck className="w-3 h-3" /> DISETUJUI SPI (ACC)
                                        </>
                                      ) : alloc.status === "MENUNGGU_VERIFIKASI" || evidence ? (
                                        <>
                                          <Clock className="w-3 h-3" /> MENUNGGU ACC SPI
                                        </>
                                      ) : (
                                        "Belum Dipasang"
                                      )}
                                    </Badge>
                                  </div>

                                  {/* Coordinates Card */}
                                  <div className="grid grid-cols-2 gap-2 text-xs font-mono p-2 rounded-lg bg-muted/20 border">
                                    <div>
                                      <span className="text-[10px] text-muted-foreground block">Titik Rencana:</span>
                                      {alloc.plannedLatitude
                                        ? `${alloc.plannedLatitude}, ${alloc.plannedLongitude}`
                                        : "—"}
                                    </div>
                                    <div>
                                      <span className="text-[10px] text-muted-foreground block">Realisasi (GPS Terkunci):</span>
                                      {evidence?.latitude
                                        ? `${evidence.latitude}, ${evidence.longitude}`
                                        : "Belum Ada"}
                                    </div>
                                  </div>

                                  {/* SPI Verification Note Banner if verified */}
                                  {isVerified && (
                                    <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs flex items-center justify-between text-emerald-800 dark:text-emerald-300">
                                      <div className="flex items-center gap-1.5">
                                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                        <span>
                                          Telah diverifikasi & disetujui oleh Auditor SPI
                                          {verification?.verifiedAt ? ` pada ${new Date(verification.verifiedAt).toLocaleDateString("id-ID")}` : ""}.
                                        </span>
                                      </div>
                                      {verification?.notes && (
                                        <span className="italic text-[11px] opacity-90">"{verification.notes}"</span>
                                      )}
                                    </div>
                                  )}

                                  {/* DUAL PHOTOS: Sebelum & Sesudah Pemasangan */}
                                  {(photoBefore || photoAfter) && (
                                    <div className="pt-1 space-y-2">
                                      <p className="text-[11px] text-muted-foreground font-medium flex items-center gap-1">
                                        <Camera className="w-3.5 h-3.5 text-muted-foreground" />
                                        Dokumentasi Fisik (Sebelum & Sesudah Pemasangan):
                                      </p>

                                      <div className="grid grid-cols-2 gap-3">
                                        {/* Foto 1: Sebelum */}
                                        <div className="space-y-1">
                                          <div className="flex items-center justify-between text-[11px]">
                                            <span className="font-semibold text-foreground flex items-center gap-1">
                                              <span className="w-2 h-2 rounded-full bg-amber-500" />
                                              Sebelum Pasang
                                            </span>
                                            <span className="text-[10px] text-muted-foreground">Kondisi Awal</span>
                                          </div>
                                          <div
                                            className="relative aspect-video rounded-lg overflow-hidden border bg-black flex items-center justify-center group cursor-pointer"
                                            onClick={() => {
                                              if (photoBefore) {
                                                setZoomTrackingPhoto({
                                                  url: photoBefore,
                                                  title: `Foto Sebelum Pemasangan — Titik #${i + 1}`,
                                                });
                                              }
                                            }}
                                          >
                                            {photoBefore ? (
                                              <>
                                                <img
                                                  src={photoBefore}
                                                  alt="Foto Sebelum Pemasangan"
                                                  className="w-full h-full object-contain transition-transform group-hover:scale-102"
                                                />
                                                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-[11px] gap-1 font-medium">
                                                  <Maximize2 className="w-3.5 h-3.5" /> Perbesar
                                                </div>
                                              </>
                                            ) : (
                                              <span className="text-white/40 text-[11px]">Tidak Ada Foto</span>
                                            )}
                                          </div>
                                        </div>

                                        {/* Foto 2: Sesudah */}
                                        <div className="space-y-1">
                                          <div className="flex items-center justify-between text-[11px]">
                                            <span className="font-semibold text-foreground flex items-center gap-1">
                                              <span className="w-2 h-2 rounded-full bg-emerald-500" />
                                              Sesudah Pasang
                                            </span>
                                            <span className="text-[10px] text-emerald-600 font-medium">Hasil Akhir</span>
                                          </div>
                                          <div
                                            className="relative aspect-video rounded-lg overflow-hidden border bg-black flex items-center justify-center group cursor-pointer"
                                            onClick={() => {
                                              if (photoAfter) {
                                                setZoomTrackingPhoto({
                                                  url: photoAfter,
                                                  title: `Foto Sesudah Pemasangan — Titik #${i + 1}`,
                                                });
                                              }
                                            }}
                                          >
                                            {photoAfter ? (
                                              <>
                                                <img
                                                  src={photoAfter}
                                                  alt="Foto Sesudah Pemasangan"
                                                  className="w-full h-full object-contain transition-transform group-hover:scale-102"
                                                />
                                                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-[11px] gap-1 font-medium">
                                                  <Maximize2 className="w-3.5 h-3.5" /> Perbesar
                                                </div>
                                              </>
                                            ) : (
                                              <span className="text-white/40 text-[11px]">Tidak Ada Foto</span>
                                            )}
                                          </div>
                                        </div>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              );
                            })
                          )}
                        </TabsContent>

                        {/* ─── TAB 3: AUDIT EVENTS ─── */}
                        <TabsContent value="events" className="pt-3 space-y-1.5">
                          {modalEvents.length === 0 ? (
                            <div className="text-center py-8 text-xs text-muted-foreground border border-dashed rounded-lg">
                              Belum ada catatan log kejadian.
                            </div>
                          ) : (
                            <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                              {modalEvents.map((evt: any, i: number) => {
                                let eventTitle = evt.eventType;
                                if (evt.eventType === "WAREHOUSE_RELEASED") eventTitle = "Barang Keluar (Gudang Pusat)";
                                else if (evt.eventType === "BRANCH_RECEIVED") eventTitle = `Diterima di ${modalBranch?.name ?? "Cabang"}`;
                                else if (evt.eventType === "ALLOCATION_CREATED") eventTitle = "Alokasi Titik Pemasangan";
                                else if (evt.eventType === "EVIDENCE_SUBMITTED") eventTitle = "Bukti Pemasangan Dikirim";
                                else if (evt.eventType === "VERIFIED") eventTitle = "Audit SPI Disetujui (Terverifikasi)";

                                const actorName = evt.userName
                                  ? `${evt.userName}${evt.username ? ` (@${evt.username})` : ""}`
                                  : evt.userId
                                  ? `User #${evt.userId}`
                                  : "Sistem";

                                return (
                                  <div key={i} className="p-2.5 rounded-lg bg-muted/30 border text-xs flex justify-between items-start gap-2">
                                    <div>
                                      <p className="font-medium text-foreground">{eventTitle}</p>
                                      <p className="text-[11px] text-muted-foreground mt-0.5 font-mono">
                                        {formatDate(evt.eventTime)}
                                      </p>
                                    </div>
                                    <div className="text-right">
                                      <span className="font-medium text-foreground block text-[11px]">
                                        {actorName}
                                      </span>
                                      <span className="font-mono text-[10px] text-muted-foreground">
                                        {evt.eventType}
                                      </span>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </TabsContent>
                      </Tabs>
                      </>
                    );
                  })()}
                </div>

                {/* Modal Footer */}
                <DialogFooter className="p-4 border-t bg-muted/20 flex flex-row items-center justify-between gap-2">
                  <Button variant="outline" size="sm" onClick={() => setSelectedTrackingUuid(null)}>
                    Tutup
                  </Button>
                  <Button
                    size="sm"
                    className="gap-1.5 shadow-xs"
                    onClick={() => {
                      setSelectedTrackingUuid(null);
                      setLocation("/cabang/pemasangan");
                    }}
                  >
                    Ke Menu Pemasangan <ExternalLink className="w-3.5 h-3.5" />
                  </Button>
                </DialogFooter>
              </motion.div>
            )}
          </AnimatePresence>
        </DialogContent>
      </Dialog>

      {/* Lightbox / Zoom Dialog for Tracking Evidence Photos */}
      <Dialog open={zoomTrackingPhoto !== null} onOpenChange={(o) => !o && setZoomTrackingPhoto(null)}>
        <DialogContent className="max-w-4xl p-0 overflow-hidden bg-black/95 border border-white/20">
          <DialogHeader className="p-4 border-b border-white/10 bg-black/80">
            <DialogTitle className="text-sm font-semibold text-white">
              {zoomTrackingPhoto?.title}
            </DialogTitle>
          </DialogHeader>
          <div className="p-4 flex items-center justify-center max-h-[80vh] overflow-auto">
            {zoomTrackingPhoto && (
              <img
                src={zoomTrackingPhoto.url}
                alt={zoomTrackingPhoto.title}
                className="max-w-full max-h-[75vh] object-contain rounded"
              />
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
