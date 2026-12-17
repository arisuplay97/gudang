import { useCallback, useEffect, useState, useMemo } from "react";
import { useSearchParams } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { apiFetch } from "@/lib/api";
import { formatDate, formatCurrency } from "@/lib/utils";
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
import { Plus, Eye, Trash2, RotateCcw, FolderOpen } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useIsMobile } from "@/hooks/use-mobile";
import { useAuth } from "@/lib/auth-context";
import { formDialogClass, FormDialogHeader, FormDialogBody, FormDialogFooter, FormSection, Field, QtyStepper, MaterialPicker, EmptySlot } from "@/components/form-kit";
import { RotateCcw as FormHeaderIcon } from "lucide-react";

interface Return {
  id: number;
  referenceNo: string;
  type: string;
  warehouseId: number | null;
  notes: string | null;
  transactionDate: string;
  createdAt: string;
}

interface ReturnItem {
  id: number;
  itemId: number;
  itemName?: string;
  itemCode?: string;
  quantity: number;
  condition: string;
  unitPrice: number;
  serialNumber?: string | null;
  notes?: string | null;
}

interface Item {
  id: number;
  code: string;
  name: string;
  currentStock: number;
  unitPrice?: string | number;
}

interface Warehouse {
  id: number;
  name: string;
}

interface Obligation {
  allocationId: number;
  itemId: number;
  itemName: string;
  itemCode: string;
  unitPrice: number | string;
  outstandingQty: number;
  branchName: string;
  referenceNo: string;
  returnDueAt: string | null;
  daysLeft: number | null;
  overdue: boolean;
}

const todayWita = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Makassar" });

interface ItemEntry {
  itemId: number;
  allocationId?: number | null;
  maxQty?: number;
  quantity: number;
  condition: string;
  unitPrice: number;
  serialNumber: string | null;
  notes: string | null;
  _item?: Pick<Item, "name" | "code">;
}

export default function ReturPage() {
  const isMobile = useIsMobile();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [viewId, setViewId] = useState<number | null>(null);
  const [form, setForm] = useState({
    type: "from_field",
    warehouseId: "",
    notes: "",
    transactionDate: todayWita(),
  });
  const [items, setItems_] = useState<ItemEntry[]>([]);
  const { toast } = useToast();
  const qc = useQueryClient();

  const { data: returnsData, isLoading } = useQuery({
    queryKey: ["returns", user?.id],
    queryFn: () => apiFetch<Return[] | { data: Return[] }>("/api/returns"),
  });

  const { data: allItemsData } = useQuery({
    queryKey: ["items"],
    queryFn: () => apiFetch<Item[] | { data: Item[] }>("/api/items?limit=100"),
  });

  const { data: obligations, isError: failedObligations, isFetching: refreshingObligations } = useQuery({
    queryKey: ["return-obligations", user?.id],
    queryFn: () => apiFetch<Obligation[]>("/api/branch/return-obligations"),
    refetchOnMount: "always",
  });

  const { data: warehousesData } = useQuery({
    queryKey: ["warehouses"],
    queryFn: () => apiFetch<Warehouse[] | { data: Warehouse[] }>("/api/warehouses"),
  });

  const returns: Return[] = useMemo(() => {
    if (Array.isArray(returnsData)) return returnsData;
    if (returnsData && typeof returnsData === "object" && Array.isArray((returnsData as any).data)) {
      return (returnsData as any).data;
    }
    return [];
  }, [returnsData]);

  const allItems: Item[] = useMemo(() => {
    if (Array.isArray(allItemsData)) return allItemsData;
    if (allItemsData && typeof allItemsData === "object" && Array.isArray((allItemsData as any).data)) {
      return (allItemsData as any).data;
    }
    return [];
  }, [allItemsData]);

  const warehouses: Warehouse[] = useMemo(() => {
    if (Array.isArray(warehousesData)) return warehousesData;
    if (warehousesData && typeof warehousesData === "object" && Array.isArray((warehousesData as any).data)) {
      return (warehousesData as any).data;
    }
    return [];
  }, [warehousesData]);

  const { data: viewData } = useQuery({
    queryKey: ["return", viewId],
    queryFn: () => apiFetch<any>(`/api/returns/${viewId}`),
    enabled: !!viewId,
  });

  const saveMutation = useMutation({
    mutationFn: () =>
      apiFetch("/api/returns", {
        method: "POST",
        body: JSON.stringify({
          type: "from_field",
          warehouseId: form.warehouseId ? parseInt(form.warehouseId) : null,
          notes: form.notes || null,
          transactionDate: form.transactionDate,
          items: items.map((i) => ({
            itemId: i.itemId,
            allocationId: i.allocationId ?? undefined,
            quantity: i.quantity,
            condition: i.condition,
            unitPrice: i.unitPrice || 0,
            serialNumber: i.serialNumber || null,
            notes: i.notes || null,
          })),
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["returns"] });
      qc.invalidateQueries({ queryKey: ["items"] });
      qc.invalidateQueries({ queryKey: ["return-obligations"] });
      for (const key of ["branch-stocks", "dashboard", "notifications", "cabang-tracking", "cabang-allocations"]) {
        qc.invalidateQueries({ queryKey: [key] });
      }
      setDialogOpen(false);
      toast({ title: "Retur berhasil disimpan" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const openCreate = () => {
    setItems_([]);
    setForm({
      type: "from_field",
      warehouseId: "",
      notes: "",
      transactionDate: todayWita(),
    });
    setDialogOpen(true);
  };

  const startObligationReturn = useCallback((ob: Obligation) => {
    setItems_([{
      itemId: ob.itemId, allocationId: ob.allocationId, quantity: ob.outstandingQty, maxQty: ob.outstandingQty,
      condition: "good", unitPrice: Number(ob.unitPrice) || 0, serialNumber: null, notes: null,
      _item: { name: ob.itemName, code: ob.itemCode },
    }]);
    setForm({
      type: "from_field",
      warehouseId: "",
      notes: `Retur selisih pemasangan ${ob.referenceNo} · Titik #${ob.allocationId}`,
      transactionDate: todayWita(),
    });
    setDialogOpen(true);
  }, []);

  useEffect(() => {
    const id = params.get("allocationId");
    if (!id || !obligations || refreshingObligations || failedObligations) return;
    const selected = obligations.find(ob => String(ob.allocationId) === id);
    if (selected) startObligationReturn(selected);
    else toast({ title: "Titik ini sudah diretur atau tidak ada di daftar wajib retur." });
    const next = new URLSearchParams(params);
    next.delete("allocationId");
    setParams(next, { replace: true });
  }, [params, setParams, obligations, refreshingObligations, failedObligations, startObligationReturn, toast]);

  const addPickedItem = (item: Item) => {
    setItems_((prev) => [
      ...prev,
      {
        itemId: item.id,
        quantity: 1,
        condition: "good",
        unitPrice: parseFloat(String(item.unitPrice ?? 0)) || 0,
        serialNumber: null,
        notes: null,
        _item: item,
      },
    ]);
  };

  const updateItem = (index: number, patch: Partial<ItemEntry>) =>
    setItems_((prev) => prev.map((d, j) => (j === index ? { ...d, ...patch } : d)));

  // "Ke Supplier" hanya untuk menampilkan data lama; retur baru selalu dari lapangan.
  const typeLabel = (t: string) => (t === "from_field" ? "Dari Lapangan" : "Ke Supplier");
  const conditionLabel = (c: string) => (c === "good" ? "Baik" : "Rusak");
  const obligationsPanel = failedObligations ? (
    <p role="alert" className="text-sm text-destructive">Daftar wajib retur gagal dimuat. Muat ulang halaman.</p>
  ) : obligations?.length ? (
    <Card className="p-4 space-y-3">
      <div>
        <h2 className="text-sm font-semibold">Selisih wajib retur · {obligations.length} titik</h2>
        <p className="text-xs text-muted-foreground">Kembalikan ke gudang dalam 7 hari setelah verifikasi SPI.</p>
      </div>
      <ul className="divide-y divide-border/60">
        {obligations.map(ob => (
          <li key={ob.allocationId} className="flex flex-wrap items-center gap-3 py-2.5">
            <div className="min-w-0 flex-1 basis-44 space-y-1">
              <p className="text-sm font-medium">{ob.itemName} · {ob.outstandingQty} unit</p>
              <p className="text-xs text-muted-foreground">{ob.referenceNo} · {ob.branchName} · Titik #{ob.allocationId}</p>
              <p className={`text-xs font-semibold ${ob.overdue ? "text-destructive" : "text-muted-foreground"}`}>
                {ob.overdue ? "Telat — segera kembalikan" : ob.daysLeft == null ? "Wajib retur" : `${ob.daysLeft} hari lagi`}
                {ob.returnDueAt && ` · ${new Date(ob.returnDueAt).toLocaleString("id-ID", {
                  timeZone: "Asia/Makassar", dateStyle: "medium", timeStyle: "short",
                })} WITA`}
              </p>
            </div>
            <Button size="sm" onClick={() => startObligationReturn(ob)}>Retur</Button>
          </li>
        ))}
      </ul>
    </Card>
  ) : null;

  return (
    <div className={isMobile ? "p-3 space-y-4 max-w-lg mx-auto" : "p-4 md:p-6 space-y-4"}>
      {isMobile ? (
        <div className="space-y-4 pb-24">
          {/* Header Mobile */}
          <div className="p-4 rounded-3xl bg-linear-to-br from-card via-card to-muted/40 shadow-xs space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold tracking-wider uppercase text-amber-500 px-2.5 py-0.5 rounded-full bg-amber-500/10">
                Bidang Gudang
              </span>
              <span className="text-[11px] font-mono text-muted-foreground">
                {returns.length} Dokumen
              </span>
            </div>
            <h1 className="text-xl font-semibold text-foreground tracking-tight">Retur Material</h1>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Catat pengembalian material rusak atau sisa pasang proyek ke gudang pusat.
            </p>
            <Button
              onClick={openCreate}
              className="w-full h-10 mt-1 rounded-2xl text-xs font-bold bg-primary text-primary-foreground gap-1.5 shadow-xs"
            >
              <Plus className="w-4 h-4" />
              Buat Dokumen Retur Baru
            </Button>
          </div>

          {obligationsPanel}
          {/* List of Returns as Mobile Cards */}
          <div className="space-y-2.5">
            {isLoading ? (
              <div className="space-y-2">
                <Skeleton className="h-20 w-full rounded-2xl" />
                <Skeleton className="h-20 w-full rounded-2xl" />
              </div>
            ) : returns.length === 0 ? (
              <div className="p-8 text-center rounded-3xl bg-card text-muted-foreground space-y-2 shadow-[var(--surface-shadow)]">
                <FolderOpen className="w-8 h-8 mx-auto text-muted-foreground/30" />
                <p className="text-xs font-semibold text-foreground">Belum Ada Riwayat Retur</p>
                <p className="text-[11px] text-muted-foreground">
                  Gunakan tombol "+ Buat Dokumen Retur Baru" untuk mencatat pengembalian pertama.
                </p>
              </div>
            ) : (
              returns.map((r) => (
                <div
                  key={r.id}
                  onClick={() => setViewId(r.id)}
                  className="p-4 rounded-3xl bg-card transition-all cursor-pointer space-y-2.5 active:scale-[0.99] shadow-[var(--surface-shadow)]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-xs text-foreground">{r.referenceNo}</span>
                    <Badge
                      variant={r.type === "from_field" ? "secondary" : "outline"}
                      className="text-[10px] font-semibold rounded-full px-2.5"
                    >
                      {typeLabel(r.type)}
                    </Badge>
                  </div>

                  <div className="flex items-center justify-between text-xs text-muted-foreground pt-0.5">
                    <span className="text-[11px] font-medium">{formatDate(r.transactionDate)}</span>
                    <span className="text-[11px] text-primary font-semibold flex items-center gap-1">
                      <Eye className="w-3.5 h-3.5" />
                      Detail
                    </span>
                  </div>

                  {r.notes && (
                    <p className="text-[11px] text-muted-foreground bg-muted/60 p-2 rounded-xl line-clamp-2">
                      {r.notes}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        /* DESKTOP TABLE */
        <>
          <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Retur Barang</h1>
              <p className="text-muted-foreground text-sm">Pengembalian barang dari lapangan ke gudang.</p>
            </div>
            <Button onClick={openCreate} size="sm">
              <Plus className="w-4 h-4 mr-2" /> Buat Retur
            </Button>
          </motion.div>


          {obligationsPanel}

          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }}>
            <Badge variant="secondary" className="text-sm font-medium px-3 py-1">
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />{returns?.length ?? 0} Retur
            </Badge>
          </motion.div>

          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
            <Card>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/60">
                      <TableHead>No. Referensi</TableHead>
                      <TableHead>Tanggal</TableHead>
                      <TableHead>Tipe</TableHead>
                      <TableHead>Catatan</TableHead>
                      <TableHead className="text-right">Aksi</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {isLoading
                      ? Array(4)
                        .fill(0)
                        .map((_, i) => (
                          <TableRow key={i}>
                            <TableCell colSpan={5}>
                              <Skeleton className="h-8 w-full" />
                            </TableCell>
                          </TableRow>
                        ))
                      : !returns?.length
                        ? (
                          <TableRow>
                            <TableCell colSpan={5} className="text-center py-16 text-muted-foreground">
                              <FolderOpen className="w-10 h-10 mx-auto mb-3 opacity-20" />
                              <p className="font-medium">Belum ada data retur</p>
                            </TableCell>
                          </TableRow>
                        )
                        : returns.map((r) => (
                          <TableRow key={r.id} className="group">
                            <TableCell className="font-mono font-medium">{r.referenceNo}</TableCell>
                            <TableCell className="text-sm">{formatDate(r.transactionDate)}</TableCell>
                            <TableCell>
                              <Badge variant={r.type === "from_field" ? "secondary" : "outline"}>
                                {typeLabel(r.type)}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-muted-foreground text-sm">{r.notes ?? "—"}</TableCell>
                            <TableCell className="text-right">
                              <Tooltip><TooltipTrigger asChild>
                                <Button size="icon" variant="ghost" className="h-8 w-8 opacity-0 group-hover:opacity-100 transition-opacity" onClick={() => setViewId(r.id)}>
                                  <Eye className="w-4 h-4" />
                                </Button>
                              </TooltipTrigger><TooltipContent>Lihat Detail</TooltipContent></Tooltip>
                            </TableCell>
                          </TableRow>
                        ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </motion.div>
        </>
      )}

      {/* Dialog Buat Retur */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className={formDialogClass("lg")}>
          <FormDialogHeader
            icon={FormHeaderIcon}
            title="Buat Retur Material"
            description="Catat material rusak atau sisa pasang yang dikembalikan dari lapangan ke gudang."
          />
          <FormDialogBody>
            <FormSection step={1} title="Informasi retur">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Tanggal" required>
                  <Input
                    type="date"
                    value={form.transactionDate}
                    onChange={(e) => setForm((f) => ({ ...f, transactionDate: e.target.value }))}
                  />
                </Field>
                <Field label="Gudang" optional>
                  <Select value={form.warehouseId} onValueChange={(v) => setForm((f) => ({ ...f, warehouseId: v }))}>
                    <SelectTrigger>
                      <SelectValue placeholder="Pilih gudang" />
                    </SelectTrigger>
                    <SelectContent className="max-h-64">
                      {warehouses?.map((w) => (
                        <SelectItem key={w.id} value={w.id.toString()}>
                          {w.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Catatan" optional className="sm:col-span-2">
                  <Input
                    value={form.notes}
                    onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                    placeholder="Contoh: sisa pemasangan SPK-0123"
                  />
                </Field>
              </div>
            </FormSection>

            <FormSection
              step={2}
              title="Material yang diretur"
              description="Cari material, lalu atur jumlah dan kondisinya."
              action={
                items.length > 0 ? (
                  <span className="rounded-full bg-primary/10 px-2.5 py-1 text-[12px] font-semibold text-primary">
                    {items.length} baris · {items.reduce((sum, d) => sum + d.quantity, 0)} unit
                  </span>
                ) : undefined
              }
            >
              <div className="space-y-3">
                <MaterialPicker items={allItems} onPick={addPickedItem} />

                {items.length === 0 ? (
                  <EmptySlot
                    icon={FormHeaderIcon}
                    title="Belum ada material"
                    description="Ketik nama atau kode material di kotak pencarian untuk menambahkannya ke daftar retur."
                  />
                ) : (
                  <ul className="divide-y divide-border/70 overflow-hidden rounded-xl bg-card shadow-[var(--surface-shadow)]">
                    {items.map((d, i) => (
                      <li key={i} className="space-y-2.5 px-3.5 py-3">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-muted text-[12px] font-semibold tabular-nums text-muted-foreground">
                            {i + 1}
                          </span>
                          <div className="min-w-[10rem] flex-1">
                            <p className="truncate text-[13.5px] font-medium text-foreground">{d._item?.name ?? `Material #${d.itemId}`}</p>
                            <p className="mt-0.5 font-mono text-[12px] text-muted-foreground">{d._item?.code}</p>
                            {d.allocationId ? (
                              <p className="mt-0.5 text-[11.5px] font-semibold text-primary">Selisih pemasangan #{d.allocationId}</p>
                            ) : null}
                          </div>
                          <div className="ml-auto flex items-center gap-2">
                            <div className="flex rounded-[10px] bg-muted p-0.5">
                              {([["good", "Baik"], ["damaged", "Rusak"]] as const).map(([value, label]) => (
                                <button
                                  key={value}
                                  type="button"
                                  aria-pressed={d.condition === value}
                                  onClick={() => updateItem(i, { condition: value })}
                                  className={`h-8 min-h-0 rounded-lg px-2.5 text-[12.5px] font-semibold transition-all ${
                                    d.condition === value
                                      ? value === "good"
                                        ? "bg-card text-emerald-700 shadow-[0_1px_2px_rgb(16_24_40/0.12)] dark:text-emerald-400"
                                        : "bg-card text-rose-600 shadow-[0_1px_2px_rgb(16_24_40/0.12)] dark:text-rose-400"
                                      : "text-muted-foreground hover:text-foreground"
                                  }`}
                                >
                                  {label}
                                </button>
                              ))}
                            </div>
                            <QtyStepper value={d.quantity} max={d.maxQty} onChange={(qty) => updateItem(i, { quantity: qty })} />
                            <button
                              type="button"
                              onClick={() => setItems_((ds) => ds.filter((_, j) => j !== i))}
                              aria-label={`Hapus ${d._item?.name ?? "material"}`}
                              className="grid h-9 w-9 min-h-0 min-w-0 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-rose-500/10 hover:text-rose-600"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-2 sm:pl-10">
                          <Input
                            value={d.serialNumber ?? ""}
                            onChange={(e) => updateItem(i, { serialNumber: e.target.value || null })}
                            placeholder="No. serial (opsional)"
                            aria-label="Nomor serial"
                            className="h-9 font-mono text-[13px]"
                          />
                          <Input
                            type="number"
                            min="0"
                            value={d.unitPrice || ""}
                            onChange={(e) => updateItem(i, { unitPrice: parseFloat(e.target.value) || 0 })}
                            placeholder="Harga satuan (opsional)"
                            aria-label="Harga satuan"
                            className="h-9 text-[13px]"
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </FormSection>
          </FormDialogBody>
          <FormDialogFooter
            summary={
              items.length === 0 ? (
                "Tambahkan minimal satu material."
              ) : (
                <span>
                  <strong className="font-semibold text-foreground">{items.length} baris material</strong> siap diretur
                </span>
              )
            }
          >
            <Button variant="ghost" onClick={() => setDialogOpen(false)}>
              Batal
            </Button>
            <Button onClick={() => saveMutation.mutate()} disabled={items.length === 0 || saveMutation.isPending}>
              {saveMutation.isPending ? "Menyimpan…" : "Simpan retur"}
            </Button>
          </FormDialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Detail Retur */}
      <Dialog open={viewId !== null} onOpenChange={(o) => !o && setViewId(null)}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto rounded-3xl border-0 shadow-2xl bg-card">
          <DialogHeader>
            <DialogTitle>Detail Retur Barang</DialogTitle>
          </DialogHeader>
          {viewData && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 p-3.5 rounded-2xl bg-muted/60 text-xs">
                <div>
                  <span className="text-muted-foreground text-[11px]">No. Referensi:</span>
                  <p className="font-mono font-bold text-foreground">{viewData.referenceNo}</p>
                </div>
                <div>
                  <span className="text-muted-foreground text-[11px]">Tipe:</span>
                  <p className="pt-0.5">
                    <Badge variant={viewData.type === "from_field" ? "secondary" : "outline"} className="text-[10px]">
                      {typeLabel(viewData.type)}
                    </Badge>
                  </p>
                </div>
                <div>
                  <span className="text-muted-foreground text-[11px]">Tanggal:</span>
                  <p className="font-semibold text-foreground">{formatDate(viewData.transactionDate)}</p>
                </div>
                <div>
                  <span className="text-muted-foreground text-[11px]">Catatan:</span>
                  <p className="text-foreground">{viewData.notes ?? "-"}</p>
                </div>
              </div>

              {isMobile ? (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-foreground">Daftar Barang Diretur:</p>
                  {viewData.items?.map((item: any, i: number) => (
                    <div key={i} className="p-3 rounded-2xl bg-muted/60 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-bold text-xs text-foreground">{item.itemName ?? item.itemId}</span>
                        <Badge variant={item.condition === "good" ? "default" : "destructive"} className="text-[10px]">
                          {conditionLabel(item.condition)}
                        </Badge>
                      </div>
                      <div className="flex items-center justify-between text-xs text-muted-foreground pt-1">
                        <span>Jumlah: <strong className="text-foreground">{item.quantity}</strong> unit</span>
                        {item.serialNumber && <span className="font-mono text-[11px]">SN: {item.serialNumber}</span>}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Barang</TableHead>
                      <TableHead className="text-right">Qty</TableHead>
                      <TableHead>Kondisi</TableHead>
                      <TableHead>No. Serial</TableHead>
                      <TableHead className="text-right">Harga</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {viewData.items?.map((item: any, i: number) => (
                      <TableRow key={i}>
                        <TableCell>{item.itemName ?? item.itemId}</TableCell>
                        <TableCell className="text-right">{item.quantity}</TableCell>
                        <TableCell>
                          <Badge variant={item.condition === "good" ? "default" : "destructive"}>
                            {conditionLabel(item.condition)}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {item.serialNumber ?? "-"}
                        </TableCell>
                        <TableCell className="text-right">
                          {item.unitPrice ? formatCurrency(item.unitPrice) : "-"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>
          )}
          <DialogFooter>
            <Button onClick={() => setViewId(null)}>Tutup</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
