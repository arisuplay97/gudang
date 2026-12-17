import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { Check, ChevronRight, Clock, Copy, MapPin, Search, Truck } from "lucide-react";
import { countdown } from "@/components/dashboard/data";
import { TrackingMap } from "@/components/tracking-map";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth-context";
import { matchesStage, shipmentDay, shipmentYears, type TrackingItem } from "@/lib/tracking";

const stages = [
  ["all", "Semua"], ["MENUNGGU_DITERIMA", "Dalam perjalanan"], ["WAITING", "Perlu dipasang"],
  ["OVERDUE", "Telat"], ["MENUNGGU_VERIFIKASI", "Menunggu SPI"], ["TERVERIFIKASI", "Terverifikasi"],
];
const months = Array.from({ length: 12 }, (_, month) =>
  new Date(2026, month, 1).toLocaleDateString("id-ID", { month: "long" }));
const timestamp = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Makassar", dateStyle: "medium", timeStyle: "short" });
const pageSize = 12;

function ShippingStatus({ item }: { item: TrackingItem }) {
  const late = item.slaStatus === "OVERDUE";
  const text = late ? "Telat — segera pasang" : !item.receivedAt ? "Dalam perjalanan"
    : item.waitingQuantity ? `Batas pasang: ${countdown(item.slaDeadlineAt)}`
    : item.pendingPoints ? "Menunggu SPI" : "Terverifikasi";
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium ${late ? "text-rose-600 dark:text-rose-400" : "text-primary"}`}>
      <Clock className="size-3.5" />{text}
    </span>
  );
}

function ShipmentDetails({ item, onClose }: { item: TrackingItem; onClose: () => void }) {
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const dates = [
    ["Dikirim", item.releasedAt || item.transactionDate || item.createdAt],
    ["Diterima cabang", item.receivedAt],
    ["Batas pasang", item.waitingQuantity ? item.slaDeadlineAt : null],
    ["Bukti pemasangan", item.installedAt],
    ["Diverifikasi SPI", item.verifiedAt],
  ];
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(item.referenceNo);
      setCopied(true);
    } catch {
      toast({ title: "Nomor surat tidak dapat disalin", description: item.referenceNo });
    }
  };
  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent className="max-h-[92dvh] w-[94vw] max-w-md overflow-y-auto p-4">
        <DialogHeader className="pr-7 text-left">
          <DialogTitle className="flex items-center gap-2 break-all text-base">
            {item.referenceNo}
            <Button variant="ghost" size="icon" aria-label="Salin nomor surat jalan" onClick={copy}>
              {copied ? <Check /> : <Copy />}
            </Button>
          </DialogTitle>
          <ShippingStatus item={item} />
        </DialogHeader>
        <div className="space-y-1 rounded-xl bg-muted/60 p-3 text-sm">
          <strong>{item.itemName} · {item.totalQuantity} unit</strong>
          <div className="text-xs text-muted-foreground">{item.itemCode} · {item.branchName}</div>
          {item.receivedAt && <div className="pt-1 text-xs">
            {item.installedQuantity} terpasang · {item.waitingQuantity} perlu dipasang
            {item.returnQuantity > 0 && ` · ${item.returnQuantity} untuk retur`}
            {item.returnedQuantity > 0 && ` · ${item.returnedQuantity} sudah diretur`}
          </div>}
        </div>
        <dl className="divide-y text-xs">
          {dates.map(([label, value]) => value && (
            <div className="flex justify-between gap-2 py-2" key={label}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="text-right font-medium">{timestamp.format(new Date(value))} WITA</dd>
            </div>
          ))}
        </dl>
        {item.waitingQuantity > 0 && <p className="text-xs text-muted-foreground">
          Wajib dipasang dalam 7 hari sejak diterima cabang.
        </p>}
        {user?.role === "CABANG" && (!item.receivedAt
          ? <Button onClick={() => navigate(`/cabang/receive?shipment=${encodeURIComponent(item.referenceNo)}`)}>
              <Truck /> Terima barang
            </Button>
          : <Button onClick={() => navigate("/cabang/pemasangan")}>
              {item.waitingQuantity ? "Catat pemasangan" : "Riwayat pemasangan"}
            </Button>)}
        {user?.role !== "GUDANG" && (
          <Button variant="outline" aria-expanded={mapOpen} onClick={() => setMapOpen(!mapOpen)}>
            <MapPin /> {mapOpen ? "Tutup peta" : "Peta titik pemasangan"}
          </Button>
        )}
        {mapOpen && <TrackingMap allocationIds={item.allocationIds} />}
      </DialogContent>
    </Dialog>
  );
}

export function MobileTrackingView({ items, isLoading }: { items: TrackingItem[]; isLoading: boolean }) {
  const { user } = useAuth();
  const canViewMap = !!user && user.role !== "GUDANG";
  const startWithMap = canViewMap && new URLSearchParams(window.location.search).get("view") === "map";
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [stage, setStage] = useState("all");
  const [search, setSearch] = useState("");
  const [date, setDate] = useState("");
  const [month, setMonth] = useState("");
  const [year, setYear] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const selected = items.find(item => item.id === selectedId);
  const years = useMemo(() => shipmentYears(items), [items]);
  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return items.filter(item => {
      if (!matchesStage(item, stage)) return false;
      if (q && ![item.itemName, item.itemCode, item.referenceNo].some(text => text.toLowerCase().includes(q))) return false;
      const day = shipmentDay(item);
      return (!date || day === date) && (!year || day.startsWith(year)) && (!month || day.slice(5, 7) === month);
    });
  }, [items, stage, date, month, year, search]);
  const reset = () => {
    setStage("all"); setSearch(""); setDate(""); setMonth(""); setYear(""); setLimit(pageSize);
  };
  return (
    <Tabs defaultValue={startWithMap ? "map" : "list"} className="space-y-3 px-4 pb-10 pt-2">
      {canViewMap && (
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="list" className="gap-2 text-xs"><Truck className="size-4" />Kiriman ({filtered.length})</TabsTrigger>
          <TabsTrigger value="map" className="gap-2 text-xs"><MapPin className="size-4" />Peta titik GIS</TabsTrigger>
        </TabsList>
      )}
      {canViewMap && <TabsContent value="map"><TrackingMap /></TabsContent>}
      <TabsContent value="list" className="space-y-3">
        <div onChange={() => setLimit(pageSize)} className="space-y-3">
          <div className="relative">
            <Search className="absolute left-3 top-3 size-4 text-muted-foreground" />
            <Input type="search" className="pl-9" value={search} onChange={e => setSearch(e.target.value)}
              aria-label="Cari kiriman" placeholder="Nomor surat jalan atau material" />
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {stages.map(([value, label]) => (
              <Button key={value} size="sm" variant={value === stage ? "default" : "outline"} aria-pressed={value === stage}
                onClick={() => { setStage(value); setLimit(pageSize); }}>{label}</Button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2 rounded-xl border bg-card p-3 text-xs">
            <span className="self-center text-muted-foreground">Tanggal kirim · WITA</span>
            <button type="button" className="text-right font-medium text-primary" onClick={reset}>Atur ulang</button>
            <select aria-label="Bulan kirim" value={month} onChange={e => { setMonth(e.target.value); setDate(""); }}
              className="h-10 min-w-0 rounded-lg border bg-background px-2">
              <option value="">Semua bulan</option>
              {months.map((name, i) => <option key={name} value={String(i + 1).padStart(2, "0")}>{name}</option>)}
            </select>
            <select aria-label="Tahun kirim" value={year} onChange={e => { setYear(e.target.value); setDate(""); }}
              className="h-10 min-w-0 rounded-lg border bg-background px-2">
              <option value="">Semua tahun</option>
              {years.map(y => <option key={y}>{y}</option>)}
            </select>
            <Input type="date" aria-label="Tanggal kirim" className="col-span-2 min-w-0" value={date}
              onChange={e => { setDate(e.target.value); setMonth(""); setYear(""); }} />
          </div>
        </div>
        {isLoading || !filtered.length ? (
          <p role="status" className="p-6 text-center text-sm text-muted-foreground">
            {isLoading ? "Memuat kiriman…" : "Tidak ada kiriman yang cocok."}
          </p>
        ) : filtered.slice(0, limit).map(item => (
          <button key={item.id} className="block w-full space-y-2 rounded-xl border bg-card p-3 text-left text-sm"
            onClick={() => setSelectedId(item.id)}>
            <span className="flex items-center justify-between gap-2 font-semibold">
              <span className="truncate">{item.referenceNo}</span><ChevronRight className="size-4 text-muted-foreground" />
            </span>
            <span className="block">{item.itemName} · {item.totalQuantity} unit</span>
            <span className="block text-xs text-muted-foreground">
              {item.branchName} · {timestamp.format(new Date(item.releasedAt || item.transactionDate || item.createdAt))} WITA
            </span>
            <ShippingStatus item={item} />
          </button>
        ))}
        {filtered.length > limit && <Button variant="outline" className="w-full" onClick={() => setLimit(limit + pageSize)}>
          Lihat lainnya ({limit} dari {filtered.length})
        </Button>}
      </TabsContent>
      {selected && <ShipmentDetails item={selected} onClose={() => setSelectedId(null)} />}
    </Tabs>
  );
}
