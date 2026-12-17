import { useState, useCallback, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { apiFetch } from "@/lib/api";
import { formatDate } from "@/lib/utils";
import { BarcodeScanner } from "@/components/barcode-scanner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Plus, Eye, Trash2, Camera, Search, FolderOpen,
  Printer, CheckCircle2, ChevronLeft, ChevronRight, Calendar,
  Pencil, AlertTriangle, Package, Truck, Send
} from "lucide-react";
import {
  formDialogClass, FormDialogHeader, FormDialogBody, FormDialogFooter,
  FormSection, Field, QtyStepper, MaterialPicker, EmptySlot, ConfirmDialog,
} from "@/components/form-kit";
import { useToast } from "@/hooks/use-toast";
import { SuratJalanPrintModal, type SuratJalanData } from "@/components/print/surat-jalan-print";

interface StockOut {
  id: number;
  referenceNumber?: string;
  referenceNo?: string;
  departmentId: number | null;
  destinationBranchId?: number | null;
  notes: string | null;
  status: string;
  createdAt: string;
  transactionDate?: string;
  departmentName?: string;
  destinationBranchName?: string;
  warehouseName?: string;
  createdByName?: string;
  qrToken?: string | null;
  itemCount?: number;
  totalItems?: number;
  totalQuantity?: number;
}

interface Item {
  id: number;
  code: string;
  name: string;
  currentStock: number;
  unitName?: string;
  categoryName?: string;
  barcode?: string | null;
  status?: string;
}

interface Branch {
  id: number;
  name: string;
  code: string;
}

interface DetailEntry {
  itemId: number;
  quantity: number;
  notes: string | null;
  _item?: Item;
}

export default function BarangKeluarPage() {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [viewId, setViewId] = useState<number | null>(null);
  const [printData, setPrintData] = useState<SuratJalanData | null>(null);
  const [details, setDetails] = useState<DetailEntry[]>([]);
  const [cameraScanOpen, setCameraScanOpen] = useState(false);

  // Edit states
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<StockOut | null>(null);
  const [editForm, setEditForm] = useState({
    referenceNumber: "",
    branchId: "",
    date: "",
    notes: "",
  });

  // Delete state
  const [deleteConfirmId, setDeleteConfirmId] = useState<number | null>(null);

  // Create form state
  const [form, setForm] = useState({
    referenceNumber: "",
    branchId: "",
    notes: "",
    date: new Date().toISOString().split("T")[0],
  });

  const { toast } = useToast();
  const qc = useQueryClient();

  // Filters & Pagination State
  const [searchQuery, setSearchQuery] = useState("");
  const [filterMonth, setFilterMonth] = useState<string>("all");
  const [filterYear, setFilterYear] = useState<string>("all");
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(10);

  const MONTHS = [
    { value: "0", label: "Januari" },
    { value: "1", label: "Februari" },
    { value: "2", label: "Maret" },
    { value: "3", label: "April" },
    { value: "4", label: "Mei" },
    { value: "5", label: "Juni" },
    { value: "6", label: "Juli" },
    { value: "7", label: "Agustus" },
    { value: "8", label: "September" },
    { value: "9", label: "Oktober" },
    { value: "10", label: "November" },
    { value: "11", label: "Desember" },
  ];

  const handlePrintById = async (id: number, fallbackRef?: string) => {
    try {
      const detail = await apiFetch<any>(`/api/stock-out/${id}`);
      const header = detail?.stockOut || detail || {};
      const itemsList = detail?.items || detail?.details || header?.items || [];

      setPrintData({
        id: header.id || id,
        referenceNo: header.referenceNo || header.referenceNumber || fallbackRef || `BK-${id}`,
        transactionDate: header.transactionDate || header.createdAt || new Date().toISOString(),
        releasedAt: header.releasedAt,
        departmentName: header.destinationBranchName || header.departmentName,
        destinationBranchName: header.destinationBranchName || header.departmentName,
        warehouseName: header.warehouseName,
        createdByName: header.createdByName,
        qrToken: header.qrToken,
        notes: header.notes,
        items: itemsList.map((it: any) => ({
          id: it.id,
          itemCode: it.itemCode || it.code,
          itemName: it.itemName || it.name,
          quantity: it.quantity,
          unitName: it.unitName || "Buah",
          locationName: it.locationName,
          notes: it.notes,
        })),
      });
    } catch (err: any) {
      toast({
        title: "Gagal memuat Surat Jalan",
        description: err.message || "Terjadi kesalahan saat memuat data.",
        variant: "destructive",
      });
    }
  };

  const { data: stockOutsData, isLoading } = useQuery({
    queryKey: ["stock-out"],
    queryFn: () => apiFetch<StockOut[] | { data: StockOut[] }>("/api/stock-out"),
  });
  const { data: itemsData } = useQuery({
    queryKey: ["items"],
    queryFn: () => apiFetch<Item[] | { data: Item[] }>("/api/items?limit=250"),
  });
  const { data: branchesData } = useQuery({
    queryKey: ["branches"],
    queryFn: () => apiFetch<Branch[] | { data: Branch[] }>("/api/branches"),
  });
  const { data: viewData, isLoading: viewLoading } = useQuery({
    queryKey: ["stock-out", viewId],
    queryFn: () => apiFetch<any>(`/api/stock-out/${viewId}`),
    enabled: !!viewId,
  });

  const stockOuts: StockOut[] = useMemo(() => {
    if (Array.isArray(stockOutsData)) return stockOutsData;
    if (stockOutsData && typeof stockOutsData === "object" && Array.isArray((stockOutsData as any).data)) {
      return (stockOutsData as any).data;
    }
    return [];
  }, [stockOutsData]);

  const branches: Branch[] = useMemo(() => {
    if (Array.isArray(branchesData)) return branchesData;
    if (branchesData && typeof branchesData === "object" && Array.isArray((branchesData as any).data)) {
      return (branchesData as any).data;
    }
    return [];
  }, [branchesData]);

  const items: Item[] = useMemo(() => {
    if (Array.isArray(itemsData)) return itemsData;
    if (itemsData && typeof itemsData === "object" && Array.isArray((itemsData as any).data)) {
      return (itemsData as any).data;
    }
    return [];
  }, [itemsData]);

  // Extract available years dynamically from data
  const availableYears = useMemo(() => {
    const yearsSet = new Set<string>();
    stockOuts.forEach((s) => {
      const dStr = s.transactionDate || s.createdAt;
      if (dStr) {
        yearsSet.add(new Date(dStr).getFullYear().toString());
      }
    });
    yearsSet.add(new Date().getFullYear().toString());
    return Array.from(yearsSet).sort().reverse();
  }, [stockOuts]);

  // Filtered transactions
  const filteredStockOuts = useMemo(() => {
    return stockOuts.filter((s) => {
      const dStr = s.transactionDate || s.createdAt;
      const d = dStr ? new Date(dStr) : null;

      if (filterYear !== "all" && d && d.getFullYear().toString() !== filterYear) {
        return false;
      }
      if (filterMonth !== "all" && d && d.getMonth().toString() !== filterMonth) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const ref = (s.referenceNumber || s.referenceNo || "").toLowerCase();
        const dest = (s.destinationBranchName || s.departmentName || "").toLowerCase();
        const wh = (s.warehouseName || "").toLowerCase();
        const notes = (s.notes || "").toLowerCase();
        if (!ref.includes(q) && !dest.includes(q) && !wh.includes(q) && !notes.includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [stockOuts, filterYear, filterMonth, searchQuery]);

  // Pagination calculation
  const totalItemsCount = filteredStockOuts.length;
  const totalPages = Math.max(1, Math.ceil(totalItemsCount / pageSize));
  const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages);

  const paginatedStockOuts = useMemo(() => {
    const start = (safeCurrentPage - 1) * pageSize;
    return filteredStockOuts.slice(start, start + pageSize);
  }, [filteredStockOuts, safeCurrentPage, pageSize]);

  // Create mutation
  const saveMutation = useMutation({
    mutationFn: (autoFinalize: boolean = false) => {
      const itemsPayload = details.map(d => ({
        itemId: d.itemId,
        quantity: d.quantity,
        notes: d.notes,
      }));
      const body = {
        referenceNumber: form.referenceNumber,
        referenceNo: form.referenceNumber,
        destinationBranchId: form.branchId ? parseInt(form.branchId) : null,
        transactionDate: form.date ? new Date(form.date).toISOString() : new Date().toISOString(),
        date: form.date,
        notes: form.notes || null,
        items: itemsPayload,
        details: itemsPayload,
        autoFinalize,
      };
      return apiFetch("/api/stock-out", { method: "POST", body: JSON.stringify(body) });
    },
    onSuccess: (data: any, autoFinalize) => {
      qc.invalidateQueries({ queryKey: ["stock-out"] });
      qc.invalidateQueries({ queryKey: ["items"] });
      setDialogOpen(false);
      toast({
        title: autoFinalize ? "Barang Keluar Disimpan & Dikirim" : "Draft Barang Keluar Disimpan",
        description: autoFinalize ? "Stok fisik barang telah berkurang dan Surat Jalan aktif." : "Transaksi disimpan sebagai draft.",
      });
      if (autoFinalize && data?.id) {
        handlePrintById(data.id, data.referenceNo);
      }
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  // Edit mutation
  const updateMutation = useMutation({
    mutationFn: () => {
      if (!editingItem) throw new Error("Tidak ada transaksi yang dipilih");
      const body = {
        referenceNo: editForm.referenceNumber,
        referenceNumber: editForm.referenceNumber,
        destinationBranchId: editForm.branchId ? parseInt(editForm.branchId) : null,
        transactionDate: editForm.date ? new Date(editForm.date).toISOString() : undefined,
        notes: editForm.notes,
      };
      return apiFetch(`/api/stock-out/${editingItem.id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["stock-out"] });
      setEditDialogOpen(false);
      setEditingItem(null);
      toast({ title: "Transaksi Berhasil Diperbarui", description: "Perubahan informasi pengeluaran barang telah disimpan." });
    },
    onError: (e: Error) => toast({ title: "Gagal Memperbarui", description: e.message, variant: "destructive" }),
  });

  // Delete mutation
  const deleteMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/stock-out/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["stock-out"] });
      qc.invalidateQueries({ queryKey: ["items"] });
      setDeleteConfirmId(null);
      toast({ title: "Transaksi Berhasil Dihapus", description: "Data transaksi dan unit pelacakan terkait telah dihapus." });
    },
    onError: (e: Error) => toast({
      title: "Gagal Menghapus Transaksi",
      description: e.message || "Material mungkin sudah dalam proses pemasangan atau verifikasi.",
      variant: "destructive",
    }),
  });

  // Finalize mutation
  const finalizeMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/stock-out/${id}/finalize`, { method: "POST" }),
    onSuccess: (_data: any, id: number) => {
      qc.invalidateQueries({ queryKey: ["stock-out"] });
      qc.invalidateQueries({ queryKey: ["items"] });
      if (viewId) qc.invalidateQueries({ queryKey: ["stock-out", viewId] });
      toast({
        title: "Transaksi Selesai Difinalisasi",
        description: "Stok fisik barang telah berkurang dan Surat Jalan diterbitkan.",
      });
      handlePrintById(id);
    },
    onError: (e: Error) => toast({ title: "Gagal Finalisasi", description: e.message, variant: "destructive" }),
  });

  const openCreate = () => {
    setDetails([]);
    setForm({
      referenceNumber: `BK-${Date.now().toString().slice(-6)}`,
      branchId: branches.length === 1 ? String(branches[0].id) : "",
      notes: "",
      date: new Date().toISOString().split("T")[0],
    });
    setDialogOpen(true);
  };

  const openEdit = (item: StockOut) => {
    setEditingItem(item);
    const dStr = item.transactionDate || item.createdAt;
    setEditForm({
      referenceNumber: item.referenceNumber || item.referenceNo || "",
      branchId: item.destinationBranchId ? String(item.destinationBranchId) : "",
      date: dStr ? new Date(dStr).toISOString().split("T")[0] : new Date().toISOString().split("T")[0],
      notes: item.notes || "",
    });
    setEditDialogOpen(true);
  };

  /* Add material to draft list by item object */
  const addItemToDraft = useCallback((item: Item, qty: number = 1, announce: boolean = true) => {
    if ((item.status ?? "active") !== "active") {
      toast({ title: "Barang tidak aktif", description: "Material tidak dapat digunakan untuk transaksi.", variant: "destructive" });
      return;
    }
    const safeQty = Math.max(1, qty);
    setDetails(ds => {
      const existing = ds.find(d => d.itemId === item.id);
      if (existing) {
        return ds.map(d => d.itemId === item.id ? { ...d, quantity: d.quantity + safeQty } : d);
      }
      return [...ds, { itemId: item.id, quantity: safeQty, notes: null, _item: item }];
    });
    // Saat memilih dari daftar, baris baru sudah terlihat; toast hanya untuk scan kamera.
    if (announce) toast({ title: `${item.name} ditambahkan (${safeQty} ${item.unitName || "unit"})` });
  }, [toast]);

  /* Camera scan detected */
  const handleCameraDetected = useCallback(async (barcode: string) => {
    try {
      const result = await apiFetch<Item>(`/api/items/barcode/${encodeURIComponent(barcode)}`);
      if ((result.status ?? "active") !== "active") {
        throw new Error("Barang tidak aktif.");
      }
      addItemToDraft(result);
    } catch {
      throw new Error("Barcode tidak ditemukan (Barang belum terdaftar).");
    }
  }, [addItemToDraft]);

  /* Nilai turunan untuk form distribusi */
  const activeItems = useMemo(() => (items ?? []).filter(i => (i.status ?? "active") === "active"), [items]);
  const draftItemIds = useMemo(() => new Set(details.map(d => d.itemId)), [details]);
  const totalDraftQty = useMemo(() => details.reduce((sum, d) => sum + d.quantity, 0), [details]);
  const selectedBranchName = branches.find(b => String(b.id) === form.branchId)?.name ?? "";
  const createBlocker = !form.branchId
    ? "Pilih cabang penerima terlebih dahulu."
    : !form.referenceNumber.trim()
    ? "Isi nomor referensi / SPK."
    : details.length === 0
    ? "Tambahkan minimal satu material."
    : null;

  return (
    <div className="p-4 md:p-6 space-y-4">
      {/* ── Top Header ── */}
      <motion.div
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
      >
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Barang Keluar (Distribusi)</h1>
          <p className="text-muted-foreground text-sm">Pengeluaran dan pengiriman material aksesoris ke unit cabang.</p>
        </div>
        <Button onClick={openCreate} size="sm" className="gap-2 shadow-xs">
          <Plus className="w-4 h-4" /> Transaksi Baru
        </Button>
      </motion.div>

      {/* ── Filter Toolbar (Search, Month, Year) ── */}
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.05 }}
        className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-3.5 rounded-2xl bg-card shadow-[var(--surface-shadow)]"
      >
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            placeholder="Cari no. referensi SPK, cabang tujuan, atau catatan..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
            className="pl-9 h-9 text-xs bg-muted/60 border-border"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Month Selector */}
          <Select
            value={filterMonth}
            onValueChange={(val) => {
              setFilterMonth(val);
              setCurrentPage(1);
            }}
          >
            <SelectTrigger className="h-9 text-xs w-36 bg-muted/60 border-border">
              <Calendar className="w-3.5 h-3.5 mr-1.5 text-muted-foreground" />
              <SelectValue placeholder="Semua Bulan" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua Bulan</SelectItem>
              {MONTHS.map((m) => (
                <SelectItem key={m.value} value={m.value}>
                  {m.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Year Selector */}
          <Select
            value={filterYear}
            onValueChange={(val) => {
              setFilterYear(val);
              setCurrentPage(1);
            }}
          >
            <SelectTrigger className="h-9 text-xs w-32 bg-muted/60 border-border">
              <SelectValue placeholder="Semua Tahun" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua Tahun</SelectItem>
              {availableYears.map((yr) => (
                <SelectItem key={yr} value={yr}>
                  Tahun {yr}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Reset Filters button if any active */}
          {(searchQuery || filterMonth !== "all" || filterYear !== "all") && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearchQuery("");
                setFilterMonth("all");
                setFilterYear("all");
                setCurrentPage(1);
              }}
              className="h-9 text-xs text-muted-foreground hover:text-foreground"
            >
              Reset Filter
            </Button>
          )}

          <Badge variant="secondary" className="h-9 px-3 text-xs font-mono">
            {filteredStockOuts.length} Data
          </Badge>
        </div>
      </motion.div>

      {/* ── Table Section ── */}
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
        <Card className="rounded-2xl border-border overflow-hidden">
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/60 hover:bg-muted/40">
                  <TableHead className="text-xs font-semibold pl-4">No. Referensi / SPK</TableHead>
                  <TableHead className="text-xs font-semibold">Tanggal</TableHead>
                  <TableHead className="text-xs font-semibold">Cabang Tujuan</TableHead>
                  <TableHead className="text-right text-xs font-semibold">Jml Item</TableHead>
                  <TableHead className="text-xs font-semibold">Status</TableHead>
                  <TableHead className="text-right text-xs font-semibold pr-4">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  Array(5).fill(0).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell colSpan={6} className="p-3">
                        <Skeleton className="h-8 w-full rounded" />
                      </TableCell>
                    </TableRow>
                  ))
                ) : filteredStockOuts.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center py-16 text-muted-foreground">
                      <FolderOpen className="w-10 h-10 mx-auto mb-3 opacity-20" />
                      <p className="font-medium text-sm">Tidak ada transaksi keluar yang cocok</p>
                      <p className="text-xs mt-1">Coba sesuaikan kata kunci pencarian atau filter bulan/tahun.</p>
                    </TableCell>
                  </TableRow>
                ) : (
                  paginatedStockOuts.map((s) => (
                    <TableRow key={s.id} className="hover:bg-muted/30">
                      <TableCell className="font-mono font-medium pl-4 text-xs text-primary">
                        {s.referenceNumber || s.referenceNo}
                      </TableCell>
                      <TableCell className="text-xs text-foreground">
                        {formatDate(s.transactionDate || s.createdAt)}
                      </TableCell>
                      <TableCell className="text-xs font-medium text-foreground">
                        {s.destinationBranchName || s.departmentName || "—"}
                      </TableCell>
                      <TableCell className="text-right font-medium text-xs">
                        {s.totalQuantity ? `${s.totalQuantity} unit` : `${s.totalItems ?? s.itemCount ?? 0} item`}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={s.status === "completed" || s.status === "DIKIRIM" ? "default" : "secondary"}
                          className="text-[10px] font-medium"
                        >
                          {s.status === "completed" || s.status === "DIKIRIM" ? "Selesai / Dikirim" : "Draft"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right pr-4">
                        <div className="flex items-center justify-end gap-1">
                          {s.status !== "completed" && s.status !== "DIKIRIM" && (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-7 gap-1 px-2 text-xs text-amber-600 border-amber-300 hover:bg-amber-50 dark:text-amber-400 dark:border-amber-800"
                                  onClick={() => finalizeMutation.mutate(s.id)}
                                  disabled={finalizeMutation.isPending}
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span className="hidden sm:inline">Finalisasi</span>
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>Finalisasi transaksi & kurangi stok gudang</TooltipContent>
                            </Tooltip>
                          )}

                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 gap-1 px-2.5 text-xs text-primary border-primary/20 bg-primary/5 hover:bg-primary/10"
                                onClick={() => handlePrintById(s.id, s.referenceNumber || s.referenceNo)}
                              >
                                <Printer className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">Surat Jalan</span>
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>Cetak Surat Jalan & BPB</TooltipContent>
                          </Tooltip>

                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7 text-muted-foreground hover:text-foreground"
                                onClick={() => setViewId(s.id)}
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>Lihat Detail</TooltipContent>
                          </Tooltip>

                          {/* Tombol Edit */}
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7 text-sky-600 hover:text-sky-700 hover:bg-sky-50 dark:hover:bg-sky-950/40"
                                onClick={() => openEdit(s)}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>Edit Transaksi</TooltipContent>
                          </Tooltip>

                          {/* Tombol Hapus */}
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7 text-red-500 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40"
                                onClick={() => setDeleteConfirmId(s.id)}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>Hapus Transaksi</TooltipContent>
                          </Tooltip>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>

            {/* ── Pagination Footer ── */}
            {filteredStockOuts.length > 0 && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 border-t border-border text-xs text-muted-foreground">
                <div className="flex items-center gap-2">
                  <span>
                    Menampilkan <b className="text-foreground">{(safeCurrentPage - 1) * pageSize + 1}</b> -{" "}
                    <b className="text-foreground">{Math.min(safeCurrentPage * pageSize, totalItemsCount)}</b> dari{" "}
                    <b className="text-foreground">{totalItemsCount}</b> transaksi
                  </span>
                  <span>•</span>
                  <div className="flex items-center gap-1.5">
                    <span>Baris per halaman:</span>
                    <Select
                      value={String(pageSize)}
                      onValueChange={(val) => {
                        setPageSize(Number(val));
                        setCurrentPage(1);
                      }}
                    >
                      <SelectTrigger className="h-7 w-16 text-xs bg-muted/60 border-border">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="10">10</SelectItem>
                        <SelectItem value="25">25</SelectItem>
                        <SelectItem value="50">50</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={safeCurrentPage <= 1}
                    className="h-8 px-2 text-xs gap-1 border-border"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" /> Sebelumnya
                  </Button>

                  <div className="flex items-center gap-1">
                    {Array.from({ length: totalPages }, (_, i) => i + 1)
                      .filter((p) => p === 1 || p === totalPages || Math.abs(p - safeCurrentPage) <= 1)
                      .map((p, idx, arr) => {
                        const prevPage = arr[idx - 1];
                        return (
                          <div key={p} className="flex items-center">
                            {prevPage && p - prevPage > 1 && (
                              <span className="px-1 text-muted-foreground">...</span>
                            )}
                            <button
                              type="button"
                              onClick={() => setCurrentPage(p)}
                              className={`w-8 h-8 rounded-lg text-xs font-medium transition-all ${
                                p === safeCurrentPage
                                  ? "bg-primary text-primary-foreground font-bold shadow-xs"
                                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
                              }`}
                            >
                              {p}
                            </button>
                          </div>
                        );
                      })}
                  </div>

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    disabled={safeCurrentPage >= totalPages}
                    className="h-8 px-2 text-xs gap-1 border-border"
                  >
                    Selanjutnya <ChevronRight className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </motion.div>

      {/* ── Create Transaction Dialog ───────────────────────────── */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className={formDialogClass("lg")}>
          <FormDialogHeader
            icon={Truck}
            title="Distribusi Material ke Cabang"
            description="Catat material yang keluar dari gudang pusat. Surat Jalan ber-QR terbit otomatis saat dikirim."
          />

          <FormDialogBody>
            <FormSection step={1} title="Tujuan pengiriman" description="Ke cabang mana dan kapan material dikirim.">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Cabang penerima" required className="sm:col-span-2">
                  <Select value={form.branchId} onValueChange={v => setForm(f => ({ ...f, branchId: v }))}>
                    <SelectTrigger className="h-11">
                      <SelectValue placeholder="Pilih cabang tujuan" />
                    </SelectTrigger>
                    <SelectContent className="max-h-64">
                      {branches.map(b => (
                        <SelectItem key={b.id} value={b.id.toString()}>
                          {b.name}{b.code ? ` (${b.code})` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="No. referensi / SPK" required hint="Terisi otomatis, boleh diganti sesuai nomor SPK.">
                  <Input
                    value={form.referenceNumber}
                    onChange={e => setForm(f => ({ ...f, referenceNumber: e.target.value }))}
                    placeholder="BK-XXXXXX"
                    className="h-11 font-mono"
                  />
                </Field>
                <Field label="Tanggal distribusi">
                  <Input
                    type="date"
                    value={form.date}
                    onChange={e => setForm(f => ({ ...f, date: e.target.value }))}
                    className="h-11"
                  />
                </Field>
              </div>
            </FormSection>

            <FormSection
              step={2}
              title="Material yang dikirim"
              description="Cari atau scan material, lalu atur jumlahnya di daftar."
              action={
                details.length > 0 ? (
                  <span className="rounded-full bg-primary/10 px-2.5 py-1 text-[12px] font-semibold text-primary">
                    {details.length} material · {totalDraftQty} unit
                  </span>
                ) : undefined
              }
            >
              <div className="space-y-3">
                <MaterialPicker
                  items={activeItems}
                  onPick={item => addItemToDraft(item, 1, false)}
                  onOpenCamera={() => setCameraScanOpen(true)}
                  addedIds={draftItemIds}
                />

                {details.length === 0 ? (
                  <EmptySlot
                    icon={Package}
                    title="Belum ada material"
                    description="Ketik nama atau kode di kotak pencarian, atau scan barcode. Material yang dipilih muncul di sini."
                  />
                ) : (
                  <ul className="divide-y divide-border/70 overflow-hidden rounded-xl bg-card shadow-[var(--surface-shadow)]">
                    <AnimatePresence initial={false}>
                      {details.map((d, i) => (
                        <motion.li
                          key={d.itemId}
                          layout
                          initial={{ opacity: 0, y: -6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.18 }}
                          className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-3"
                        >
                          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-muted text-[12px] font-semibold tabular-nums text-muted-foreground">
                            {i + 1}
                          </span>
                          <div className="min-w-[11rem] flex-1">
                            <p className="truncate text-[13.5px] font-medium text-foreground">{d._item?.name ?? `Material #${d.itemId}`}</p>
                            <p className="mt-0.5 flex items-center gap-2 text-[12px] text-muted-foreground">
                              <span className="font-mono">{d._item?.code}</span>
                              <span className="h-0.5 w-0.5 rounded-full bg-muted-foreground/60" />
                              <span className="truncate">{d._item?.categoryName || "Aksesoris"}</span>
                            </p>
                          </div>
                          <QtyStepper
                            className="ml-auto"
                            value={d.quantity}
                            unit={d._item?.unitName || "unit"}
                            aria-label={`Jumlah ${d._item?.name ?? "material"}`}
                            onChange={qty => setDetails(ds => ds.map((dd, j) => (j === i ? { ...dd, quantity: qty } : dd)))}
                          />
                          <button
                            type="button"
                            onClick={() => setDetails(ds => ds.filter((_, j) => j !== i))}
                            aria-label={`Hapus ${d._item?.name ?? "material"}`}
                            className="grid h-9 w-9 min-h-0 min-w-0 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-rose-500/10 hover:text-rose-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </motion.li>
                      ))}
                    </AnimatePresence>
                  </ul>
                )}
              </div>
            </FormSection>

            <FormSection step={3} title="Catatan" description="Keterangan tambahan untuk petugas cabang (opsional).">
              <Textarea
                value={form.notes}
                onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
                placeholder="Contoh: Pengiriman aksesoris tahap 2 untuk pemasangan sambungan baru."
                rows={2}
              />
            </FormSection>
          </FormDialogBody>

          <FormDialogFooter
            summary={
              createBlocker ? (
                <span className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
                  {createBlocker}
                </span>
              ) : (
                <span>
                  <strong className="font-semibold text-foreground">{details.length} material · {totalDraftQty} unit</strong>
                  {" "}ke <strong className="font-semibold text-foreground">{selectedBranchName}</strong>
                </span>
              )
            }
          >
            <Button variant="ghost" className="hidden sm:inline-flex" onClick={() => setDialogOpen(false)}>Batal</Button>
            <Button
              variant="outline"
              onClick={() => saveMutation.mutate(false)}
              disabled={!!createBlocker || saveMutation.isPending}
            >
              Simpan draft
            </Button>
            <Button
              onClick={() => saveMutation.mutate(true)}
              disabled={!!createBlocker || saveMutation.isPending}
              className="gap-2"
            >
              <Send className="h-4 w-4" />
              {saveMutation.isPending ? "Menyimpan…" : "Simpan & kirim"}
            </Button>
          </FormDialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Edit Transaction Dialog ─────────────────────────────── */}
      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <DialogContent className={formDialogClass("md")}>
          <FormDialogHeader
            icon={Pencil}
            title="Ubah Transaksi Distribusi"
            description="Perbarui tujuan, tanggal, atau catatan. Daftar material tidak berubah."
          />
          <FormDialogBody>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Cabang penerima" className="sm:col-span-2">
                <Select value={editForm.branchId} onValueChange={v => setEditForm(f => ({ ...f, branchId: v }))}>
                  <SelectTrigger className="h-11">
                    <SelectValue placeholder="Pilih cabang tujuan" />
                  </SelectTrigger>
                  <SelectContent className="max-h-64">
                    {branches.map(b => (
                      <SelectItem key={b.id} value={b.id.toString()}>
                        {b.name}{b.code ? ` (${b.code})` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="No. referensi / Surat Jalan" required>
                <Input
                  value={editForm.referenceNumber}
                  onChange={e => setEditForm(f => ({ ...f, referenceNumber: e.target.value }))}
                  className="h-11 font-mono"
                />
              </Field>
              <Field label="Tanggal transaksi">
                <Input
                  type="date"
                  value={editForm.date}
                  onChange={e => setEditForm(f => ({ ...f, date: e.target.value }))}
                  className="h-11"
                />
              </Field>
              <Field label="Catatan" optional className="sm:col-span-2">
                <Textarea
                  value={editForm.notes}
                  onChange={e => setEditForm(f => ({ ...f, notes: e.target.value }))}
                  rows={3}
                  placeholder="Catatan perbaikan atau alasan revisi…"
                />
              </Field>
            </div>
          </FormDialogBody>
          <FormDialogFooter>
            <Button variant="ghost" onClick={() => setEditDialogOpen(false)}>Batal</Button>
            <Button
              onClick={() => updateMutation.mutate()}
              disabled={updateMutation.isPending || !editForm.referenceNumber}
            >
              {updateMutation.isPending ? "Menyimpan…" : "Simpan perubahan"}
            </Button>
          </FormDialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Delete Confirmation Dialog ──────────────────────────── */}
      <ConfirmDialog
        open={deleteConfirmId !== null}
        onOpenChange={o => !o && setDeleteConfirmId(null)}
        title="Hapus transaksi distribusi?"
        description="Nomor seri dan unit pelacakan terkait ikut dibatalkan. Tindakan ini tidak dapat diurungkan."
        note="Transaksi yang materialnya sudah dipasang teknisi atau diverifikasi SPI tidak dapat dihapus demi integritas audit."
        confirmLabel="Hapus transaksi"
        pendingLabel="Menghapus…"
        pending={deleteMutation.isPending}
        onConfirm={() => deleteConfirmId && deleteMutation.mutate(deleteConfirmId)}
      />

      {/* ── Camera Scanner ──────────────────────────────────────── */}
      <BarcodeScanner
        open={cameraScanOpen}
        onClose={() => setCameraScanOpen(false)}
        onDetected={handleCameraDetected}
        continuous
      />

      {/* ── View Detail Dialog (Resilient & safe against undefined) ── */}
      <Dialog open={viewId !== null} onOpenChange={o => !o && setViewId(null)}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Detail Transaksi Keluar</DialogTitle>
          </DialogHeader>
          {viewLoading ? (
            <div className="space-y-3 py-4">
              <Skeleton className="h-6 w-1/2" />
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-32 w-full" />
            </div>
          ) : viewData ? (() => {
            const header = (viewData as any)?.stockOut || viewData || {};
            const refNumber = header?.referenceNumber || header?.referenceNo || (viewData as any)?.referenceNo || (viewData as any)?.referenceNumber || "—";
            const dateStr = header?.transactionDate || header?.createdAt || (viewData as any)?.transactionDate || (viewData as any)?.createdAt;
            const destName = header?.destinationBranchName || header?.departmentName || (viewData as any)?.destinationBranchName || (viewData as any)?.departmentName || "—";
            const st = header?.status || (viewData as any)?.status || "DRAFT";
            const itemsList: any[] = (viewData as any)?.items || (viewData as any)?.details || header?.items || header?.details || [];

            return (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 text-xs p-3.5 rounded-xl bg-muted/60">
                  <div>
                    <span className="text-muted-foreground block mb-0.5">No. Referensi:</span>
                    <p className="font-mono font-bold text-primary">{refNumber}</p>
                  </div>
                  <div>
                    <span className="text-muted-foreground block mb-0.5">Tanggal Transaksi:</span>
                    <p className="font-medium">{formatDate(dateStr)}</p>
                  </div>
                  <div>
                    <span className="text-muted-foreground block mb-0.5">Cabang Penerima:</span>
                    <p className="font-medium">{destName}</p>
                  </div>
                  <div>
                    <span className="text-muted-foreground block mb-0.5">Status:</span>
                    <Badge variant={st === "completed" || st === "DIKIRIM" ? "default" : "secondary"} className="text-[10px]">
                      {st === "completed" || st === "DIKIRIM" ? "Selesai / Dikirim" : "Draft"}
                    </Badge>
                  </div>
                  {header?.notes && (
                    <div className="col-span-2 pt-2 border-t border-border/50">
                      <span className="text-muted-foreground block mb-0.5">Catatan:</span>
                      <p className="text-xs italic text-foreground">{header.notes}</p>
                    </div>
                  )}
                </div>

                <div className="rounded-xl overflow-hidden shadow-[var(--surface-shadow)]">
                  <Table>
                    <TableHeader className="bg-muted/60">
                      <TableRow>
                        <TableHead className="text-xs font-semibold">Material</TableHead>
                        <TableHead className="text-xs font-semibold">Kategori</TableHead>
                        <TableHead className="text-right text-xs font-semibold pr-4">Qty</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {itemsList.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={3} className="text-center py-6 text-muted-foreground text-xs">
                            Tidak ada item terlampir
                          </TableCell>
                        </TableRow>
                      ) : (
                        itemsList.map((d: any, i: number) => (
                          <TableRow key={i} className="hover:bg-muted/30">
                            <TableCell className="py-2.5">
                              <p className="font-medium text-xs">{d.itemName ?? d.name ?? d.itemId}</p>
                              {(d.itemCode ?? d.code) && (
                                <p className="text-[11px] font-mono text-muted-foreground">{d.itemCode ?? d.code}</p>
                              )}
                            </TableCell>
                            <TableCell className="py-2.5 text-xs">
                              <Badge variant="outline" className="text-[10px]">
                                {d.categoryName || "Aksesoris"}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-right pr-4 py-2.5 font-semibold text-xs">
                              {d.quantity} {d.unitName || "unit"}
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>
              </div>
            );
          })() : (
            <div className="text-center py-8 text-muted-foreground text-xs">Data transaksi tidak ditemukan.</div>
          )}

          <DialogFooter className="flex items-center justify-between sm:justify-between w-full pt-2">
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => setViewId(null)}>Tutup</Button>
              {viewData && (() => {
                const header = (viewData as any)?.stockOut || viewData || {};
                const st = header?.status || (viewData as any)?.status;
                if (st !== "completed" && st !== "DIKIRIM") {
                  return (
                    <Button
                      size="sm"
                      onClick={() => {
                        if (viewId) finalizeMutation.mutate(viewId);
                      }}
                      disabled={finalizeMutation.isPending}
                      className="gap-1.5 bg-amber-600 hover:bg-amber-700 text-white text-xs"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Finalisasi
                    </Button>
                  );
                }
                return null;
              })()}
            </div>
            <Button
              size="sm"
              onClick={() => {
                if (viewId) {
                  const header = (viewData as any)?.stockOut || viewData || {};
                  handlePrintById(viewId, header?.referenceNumber || header?.referenceNo);
                }
              }}
              className="gap-1.5 bg-sky-700 hover:bg-sky-800 text-white text-xs"
            >
              <Printer className="w-3.5 h-3.5" />
              Cetak Surat Jalan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Printable Surat Jalan Modal ──────────────────────────── */}
      <SuratJalanPrintModal
        open={printData !== null}
        onClose={() => setPrintData(null)}
        data={printData}
      />
    </div>
  );
}
