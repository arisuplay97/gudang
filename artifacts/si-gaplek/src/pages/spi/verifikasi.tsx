import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "wouter";
import {
  ArrowLeft, ArrowRight, Camera, Check, ChevronRight, Loader2, MapPin, Maximize2, RefreshCw, ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { apiFetch } from "@/lib/api";
import { cn } from "@/lib/utils";
import { evidenceLocation } from "@/lib/evidence-location";
import { EvidenceMap, type FieldLocation } from "./evidence-map";

interface Pending extends FieldLocation {
  evidenceUuid: string;
  itemName: string;
  branchName: string;
  referenceNo: string;
  technicianNames: string | null;
  createdAt: string;
  clientCaptureTime: string | null;
  allocationQuantity: number;
  installedQty: number | null;
}
interface Evidence extends Pending {
  status: string;
  photoBeforeUrl: string | null;
  photoAfterUrl: string | null;
  photoUrl: string | null;
  photoBeforeChecksum: string | null;
  photoChecksum: string | null;
}
interface Queue {
  data: Pending[];
  pagination: { total: number; totalPages: number };
}
type Decision = "DITOLAK" | "TERVERIFIKASI";

function timestamp(value: string) {
  return new Date(value).toLocaleString("id-ID", {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Makassar",
  }) + " WITA";
}

function Photos({ evidence }: { evidence: Evidence }) {
  const [zoom, setZoom] = useState<{ url: string; label: string } | null>(null);
  const photos = [
    { label: "Sebelum", url: evidence.photoBeforeUrl, checksum: evidence.photoBeforeChecksum },
    { label: "Sesudah", url: evidence.photoAfterUrl || evidence.photoUrl, checksum: evidence.photoChecksum },
  ];
  return (
    <section className="space-y-3 rounded-2xl bg-card p-4 shadow-[var(--surface-shadow)]">
      <h3 className="flex items-center gap-2 text-sm font-semibold"><Camera className="size-4 text-primary" />Foto pemasangan</h3>
      <div className="grid grid-cols-2 gap-3">
        {photos.map(({ label, url, checksum }) => (
          <div className="min-w-0 space-y-1.5" key={label}>
            <button type="button" className="relative grid aspect-[4/3] w-full place-items-center overflow-hidden rounded-xl bg-muted text-xs"
              onClick={() => url && setZoom({ url, label })} disabled={!url} aria-label={`Perbesar foto ${label.toLowerCase()}`}>
              {url ? <>
                <img src={url} alt={`Foto ${label.toLowerCase()}`} className="absolute inset-0 size-full object-contain" />
                <Maximize2 className="absolute bottom-2 right-2 size-6 rounded-md bg-black/50 p-1 text-white" />
              </> : "Tidak tersedia"}
            </button>
            <p className="text-[13px] font-medium">{label}</p>
            {checksum && <p title={checksum} className="truncate font-mono text-[10px] text-muted-foreground">SHA-256: {checksum}</p>}
          </div>
        ))}
      </div>
      <Dialog open={!!zoom} onOpenChange={open => { if (!open) setZoom(null); }}>
        <DialogContent className="w-[95vw] max-w-4xl gap-2 p-3" aria-describedby={undefined}>
          <DialogHeader className="p-1"><DialogTitle>{zoom?.label} pemasangan</DialogTitle></DialogHeader>
          {zoom && <img src={zoom.url} alt={zoom.label} className="max-h-[78dvh] w-full rounded-xl object-contain" />}
        </DialogContent>
      </Dialog>
    </section>
  );
}

function Review({ uuid, onClose }: { uuid: string; onClose: () => void }) {
  const [notes, setNotes] = useState("");
  const [decision, setDecision] = useState<Decision | null>(null);
  const { toast } = useToast();
  const cache = useQueryClient();
  const detail = useQuery({
    queryKey: ["spi-evidence-detail", uuid],
    queryFn: ({ signal }) => apiFetch<{ data: Evidence }>(`/api/spi/evidence/${encodeURIComponent(uuid)}`, { signal }),
    staleTime: 0,
    gcTime: 60_000,
    refetchOnWindowFocus: "always",
  });
  const evidence = detail.data?.data;
  const verify = useMutation({
    mutationFn: (status: Decision) => apiFetch(`/api/spi/verify/${encodeURIComponent(uuid)}`, {
      method: "POST", body: JSON.stringify({ status, notes: notes.trim() }),
    }),
    onSuccess: (_, status) => {
      toast({ title: status === "TERVERIFIKASI" ? "Pemasangan disetujui" : "Bukti dikembalikan ke cabang" });
      for (const key of ["spi-pending", "spi-dashboard", "dashboard", "gis-materials", "gis-material-locations",
        "spi-evidence-detail", "cabang-tracking", "branch-stocks", "notifications", "cabang-allocations"]) {
        cache.invalidateQueries({ queryKey: [key] });
      }
      onClose();
    },
    onError: (error: Error) => {
      toast({ variant: "destructive", title: "Keputusan belum tersimpan", description: error.message });
      cache.invalidateQueries({ queryKey: ["spi-pending"] });
      detail.refetch();
    },
  });

  if (detail.isLoading) return <Loader2 aria-label="Memuat bukti" className="mx-auto mt-16 size-6 animate-spin" />;
  if (detail.isError || !evidence || evidence.evidenceUuid !== uuid) {
    return <div role="alert" className="space-y-3 py-10 text-center text-sm">
      <p>Detail bukti belum bisa dimuat.</p>
      <Button variant="outline" onClick={() => detail.refetch()}>Coba lagi</Button>
    </div>;
  }
  if (evidence.status !== "PENDING") {
    return <div role="status" className="space-y-3 py-10 text-center text-sm">
      <p>Bukti ini sudah diperiksa atau dibatalkan oleh cabang.</p>
      <Button variant="outline" onClick={onClose}>Kembali ke antrean</Button>
    </div>;
  }

  const qty = evidence.installedQty ?? evidence.allocationQuantity;
  const hasLocation = !!evidenceLocation(evidence.latitude, evidence.longitude);
  const hasPhotos = !!(evidence.photoBeforeUrl && (evidence.photoAfterUrl || evidence.photoUrl));
  const approving = decision === "TERVERIFIKASI";
  const busy = verify.isPending || detail.isFetching;
  return (
    <div className="space-y-4 [overflow-wrap:anywhere]">
      <header>
        <p className="text-xs font-medium text-muted-foreground">{evidence.branchName} · {evidence.referenceNo}</p>
        <h2 className="mt-1 text-xl font-semibold tracking-tight">{evidence.itemName}</h2>
        <p className="mt-1 text-[13px]">{qty} dari {evidence.allocationQuantity} unit terpasang
          {qty < evidence.allocationQuantity && <span className="text-amber-700 dark:text-amber-300"> · {evidence.allocationQuantity - qty} wajib retur</span>}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {evidence.technicianNames && `${evidence.technicianNames} · `}{timestamp(evidence.clientCaptureTime || evidence.createdAt)}
        </p>
      </header>
      <div className="grid gap-4 xl:grid-cols-2">
        <EvidenceMap evidence={evidence} />
        <Photos evidence={evidence} />
      </div>
      <section className="space-y-3 rounded-2xl bg-card p-4 shadow-[var(--surface-shadow)]">
        <label htmlFor="audit-note" className="flex items-center gap-2 text-sm font-semibold">
          <ShieldCheck className="size-4 text-primary" /> Catatan pemeriksaan
        </label>
        <Textarea id="audit-note" placeholder="Wajib diisi jika menolak bukti." value={notes}
          onChange={e => setNotes(e.target.value)} disabled={verify.isPending} />
        {(!hasLocation || !hasPhotos) && (
          <p role="status" className="text-xs text-amber-700 dark:text-amber-400">
            Persetujuan memerlukan GPS yang valid serta foto sebelum dan sesudah. Tulis kekurangannya dan pilih Tolak agar cabang dapat mengirim ulang.
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button className="min-h-11 flex-1 text-rose-600 dark:text-rose-400 sm:flex-none" variant="outline"
            disabled={busy || !notes.trim()} onClick={() => setDecision("DITOLAK")}>Tolak</Button>
          <Button className="min-h-11 flex-1 sm:flex-none" disabled={busy || !hasLocation || !hasPhotos}
            onClick={() => setDecision("TERVERIFIKASI")}><Check /> Setujui</Button>
        </div>
      </section>
      <AlertDialog open={!!decision} onOpenChange={open => { if (!open) setDecision(null); }}>
        <AlertDialogContent className="w-[92vw]">
          <AlertDialogHeader>
            <AlertDialogTitle>{approving ? "Setujui pemasangan?" : "Tolak bukti ini?"}</AlertDialogTitle>
            <AlertDialogDescription className="[overflow-wrap:anywhere]">
              {evidence.itemName} · {evidence.referenceNo} · {evidence.locationNote || evidenceLocation(evidence.latitude, evidence.longitude)?.label}
              <br />{approving ? "Bukti akan dikunci setelah disetujui." : "Cabang perlu mengirim ulang bukti."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={() => decision && verify.mutate(decision)}>
              {approving ? "Setujui dan kunci" : "Kirim penolakan"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default function SpiVerifikasiPage() {
  const [params, setParams] = useSearchParams();
  const selected = params.get("bukti");
  const page = Math.max(1, Number.parseInt(params.get("halaman") || "1", 10) || 1);
  const queue = useQuery({
    queryKey: ["spi-pending", page],
    queryFn: () => apiFetch<Queue>(`/api/spi/pending?page=${page}`),
    refetchOnWindowFocus: "always",
  });
  const total = queue.data?.pagination.total;
  function show(uuid: string | null, nextPage = page) {
    const next = new URLSearchParams(params);
    if (uuid) next.set("bukti", uuid); else next.delete("bukti");
    if (nextPage > 1) next.set("halaman", String(nextPage)); else next.delete("halaman");
    setParams(next, { replace: !!selected || !uuid });
  }
  return (
    <div className="mx-auto grid h-full max-w-[1560px] gap-7 px-4 pt-3 lg:grid-cols-[minmax(280px,30%)_1fr] lg:px-7 lg:pt-5">
      <section className={cn("min-h-0 overflow-y-auto pb-6 lg:pr-2", selected && "hidden lg:block")} aria-label="Antrean verifikasi">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">Verifikasi pemasangan</h2>
            <p className="mt-1 text-[13px] text-muted-foreground">{total == null ? "Antrean SPI" : `${total} bukti menunggu pemeriksaan`}</p>
          </div>
          <Button aria-label="Muat ulang antrean" size="icon" variant="outline" onClick={() => queue.refetch()} disabled={queue.isFetching}>
            <RefreshCw className={queue.isFetching ? "animate-spin" : ""} />
          </Button>
        </div>
        {queue.isError && <p role="alert" className="text-sm">Antrean gagal dimuat. Coba muat ulang.</p>}
        {queue.data && !queue.data.data.length && (
          <p className="py-8 text-center text-sm text-muted-foreground">{total ? "Tidak ada bukti di halaman ini." : "Semua bukti sudah diperiksa."}</p>
        )}
        <div className="space-y-2.5">
          {queue.data?.data.map(row => {
            const point = evidenceLocation(row.latitude, row.longitude);
            const warning = !point ? "GPS tidak valid" : row.isCrossDistrict ? "Lintas wilayah" : row.locationMismatch ? "Berbeda dari rencana" : null;
            return (
              <button key={row.evidenceUuid} type="button" onClick={() => show(row.evidenceUuid)}
                aria-current={selected === row.evidenceUuid ? "true" : undefined}
                className="block w-full space-y-2 rounded-2xl bg-card p-4 text-left shadow-[var(--surface-shadow)] transition-colors hover:bg-muted/60 aria-current:bg-primary/[0.07] aria-current:shadow-[inset_3px_0_0_hsl(var(--primary))]">
                <span className="flex items-center justify-between gap-2">
                  <span className="min-w-0 text-sm font-semibold [overflow-wrap:anywhere]">{row.itemName}</span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                </span>
                <span className="block text-[13px] [overflow-wrap:anywhere]">{row.branchName} · {row.referenceNo}</span>
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <MapPin className="size-3.5 shrink-0" />
                  <span className="truncate">{row.locationNote || row.detectedDistrict || point?.label || "Tanpa koordinat"}</span>
                </span>
                <span className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-muted-foreground">
                  <span>{timestamp(row.createdAt)}</span>
                  {warning && <span className="font-medium text-amber-700 dark:text-amber-400">{warning}</span>}
                </span>
              </button>
            );
          })}
        </div>
        {(page > 1 || (queue.data?.pagination.totalPages ?? 0) > 1) && (
          <div className="mt-4 flex items-center justify-between text-xs">
            <Button variant="outline" size="icon" aria-label="Halaman sebelumnya" disabled={page === 1} onClick={() => show(null, page - 1)}><ArrowLeft /></Button>
            Halaman {page}
            <Button variant="outline" size="icon" aria-label="Halaman berikutnya" disabled={page >= (queue.data?.pagination.totalPages ?? 0)} onClick={() => show(null, page + 1)}><ArrowRight /></Button>
          </div>
        )}
      </section>
      <section key={selected} className={cn("min-h-0 min-w-0 overflow-y-auto pb-6 lg:pr-1", !selected && "hidden lg:block")}>
        {selected ? (
          <>
            <Button variant="ghost" className="mb-2 px-0 lg:hidden" onClick={() => show(null)}><ArrowLeft /> Antrean verifikasi</Button>
            <Review uuid={selected} onClose={() => show(null)} />
          </>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center text-sm text-muted-foreground">
            <MapPin className="size-7" />Pilih bukti untuk memeriksa lokasi dan foto pemasangan.
          </div>
        )}
      </section>
    </div>
  );
}
