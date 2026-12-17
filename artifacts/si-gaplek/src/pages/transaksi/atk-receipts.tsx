import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight, Buildings, CaretLeft, CaretRight, FileText, MagnifyingGlass, Plus, Printer, Trash, UsersThree,
} from "@phosphor-icons/react";
import { DataState, DataTable, Empty, Panel } from "@/components/dashboard/controls";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { SuratPenerimaanAtkPrintModal, type SuratPenerimaanAtkItem } from "@/components/print/surat-penerimaan-atk-print";
import { useToast } from "@/hooks/use-toast";
import { apiFetch } from "@/lib/api";
import { formatQuantities, receiptDate } from "@/lib/atk-report";
import { formatNumber } from "@/lib/utils";

export type Office = { id: number; name: string };
export type Item = { id: number; code: string; name: string; unit: string };
export function useAtkCatalog() {
  return useQuery({ queryKey: ["atk-items"], queryFn: () => apiFetch<Item[]>("/api/atk/items") });
}
type Receipt = {
  id: number; referenceNo: string; branchName: string | null; departmentName: string | null;
  recipientName: string; notes: string | null; createdByName: string | null; createdAt: string;
};
type Summary = Receipt & { itemCount: number; lines: SuratPenerimaanAtkItem[] };
type Detail = Receipt & { items: (SuratPenerimaanAtkItem & { id: number })[] };

function historyPages(current: number, count: number) {
  if (count <= 5) return Array.from({ length: count }, (_, i) => i + 1);
  const start = Math.max(2, Math.min(current - 1, count - 3));
  return [1, start, start + 1, start + 2, count];
}

export function ReceiptHistory({ query, onView, onPrint, preview, onHistory, initialSearch = "" }: {
  query: string; onView: (id: number) => void; onPrint: (id: number) => void;
  preview?: boolean; onHistory?: () => void; initialSearch?: string;
}) {
  const [search, setSearch] = useState(initialSearch);
  const [page, setPage] = useState(1);
  const searchRef = useRef<HTMLInputElement>(null);
  const limit = preview ? 5 : 15;
  const params = new URLSearchParams(query);
  params.set("limit", String(limit));
  params.set("page", String(page));
  if (search.trim()) params.set("search", search.trim());
  const receipts = useQuery({
    queryKey: ["atk-receipts", params.toString()],
    queryFn: ({ signal }) => apiFetch<{ data: Summary[]; total: number }>(`/api/atk/receipts?${params}`, { signal }),
  });
  const rows = receipts.data?.data ?? [];
  const total = receipts.data?.total ?? 0;
  const pageCount = Math.ceil(total / limit);
  const pages = historyPages(page, pageCount);
  const filtered = params.has("itemId");
  const goToPage = (next: number) => {
    if (next === page || next < 1 || next > pageCount) return;
    setPage(next);
    searchRef.current?.scrollIntoView({ block: "nearest" });
  };
  return (
    <Panel title={preview ? "Surat terbaru" : "Riwayat surat"} className="atk-history"
      subtitle={filtered ? "Hanya barang pilihan yang dihitung. Buka nomor surat untuk melihat surat lengkap."
        : preview ? "Surat terakhir pada periode ini" : "Pencarian hanya menyaring daftar surat, bukan isi rekap."}
      action={preview ? (
        <button type="button" className="dash-link" onClick={onHistory}>Lihat semua <ArrowRight /></button>
      ) : (
        <label className="atk-search">
          <MagnifyingGlass size={16} />
          <input ref={searchRef} type="search" value={search} maxLength={150} placeholder="Cari nomor atau penerima…"
            aria-label="Cari nomor surat atau nama penerima"
            onChange={e => { setSearch(e.target.value); setPage(1); }} />
        </label>
      )}>
      {!receipts.data ? <DataState query={receipts} /> : !rows.length ? (
        <Empty>{search ? "Surat tidak ditemukan." : "Tidak ada surat yang sesuai dengan filter."}</Empty>
      ) : (
        <ul className="atk-history-list" data-preview={!!preview}>
          {rows.map(r => (
            <li key={r.id}>
              <button className="atk-receipt" data-filtered={filtered} type="button" onClick={() => onView(r.id)}
                aria-label={`Detail surat ${r.referenceNo}`}>
                <FileText size={18} weight="duotone" className="dash-muted" />
                <span className="grid min-w-0">
                  <strong className="truncate" title={r.referenceNo}>{r.referenceNo}</strong>
                  <span className="dash-caption truncate">{receiptDate(r.createdAt)} · {r.itemCount} jenis</span>
                </span>
                <span className="grid min-w-0">
                  <span className="truncate">{r.branchName || r.departmentName}</span>
                  <span className="dash-caption truncate">{r.recipientName}</span>
                </span>
                <strong className="atk-receipt-items">{filtered ? r.lines.map((line, i) => (
                  <span key={i}>{formatNumber(line.quantity)} {line.unit} {line.itemName}</span>
                )) : formatQuantities(r.lines)}</strong>
              </button>
              <button className="atk-icon" type="button" title="Cetak surat" aria-label={`Cetak ${r.referenceNo}`} onClick={() => onPrint(r.id)}>
                <Printer size={17} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {!preview && total > 0 && (
        <nav className="atk-pagination" aria-label="Halaman riwayat surat">
          <span className="dash-muted" aria-live="polite">
            {formatNumber((page - 1) * limit + 1)}–{formatNumber(Math.min(total, page * limit))} dari {formatNumber(total)} surat
          </span>
          <div className="atk-page-buttons">
            <button type="button" className="dash-button" disabled={page <= 1} onClick={() => goToPage(page - 1)} aria-label="Halaman sebelumnya"><CaretLeft /></button>
            {pages.map((number, index) => (
              <span key={number}>
                {index > 0 && number > pages[index - 1] + 1 && <span aria-hidden="true" className="dash-muted">…</span>}
                <button type="button" className={`dash-button${page === number ? " dash-primary" : ""}`}
                  aria-label={`Halaman ${number}`} aria-current={page === number ? "page" : undefined}
                  onClick={() => goToPage(number)}>{number}</button>
              </span>
            ))}
            <button type="button" className="dash-button" disabled={page >= pageCount} onClick={() => goToPage(page + 1)} aria-label="Halaman berikutnya"><CaretRight /></button>
          </div>
        </nav>
      )}
    </Panel>
  );
}

export function ReceiptViewer({ id, print, onClose, onPrint }: {
  id: number; print: boolean; onClose: () => void; onPrint: (id: number) => void;
}) {
  const receipt = useQuery({
    queryKey: ["atk-receipt", id],
    queryFn: () => apiFetch<Detail>(`/api/atk/receipts/${id}`),
  });
  const detail = receipt.data;
  if (print && detail) {
    return <SuratPenerimaanAtkPrintModal open onClose={onClose} data={{
      ...detail, receiverName: detail.branchName || detail.departmentName, receiverKind: detail.branchName ? "Cabang" : "Bidang",
    }} />;
  }
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="dash-theme atk-detail">
        <div>
          <DialogTitle>Detail penerimaan ATK</DialogTitle>
          <DialogDescription className="dash-caption mt-1">{detail?.referenceNo ?? "Surat penerimaan ATK"}</DialogDescription>
        </div>
        {!detail ? <DataState query={receipt} /> : (
          <div className="min-w-0">
            <p className="text-sm font-medium">{detail.branchName || detail.departmentName} · {detail.recipientName}</p>
            <p className="dash-caption mt-1">{receiptDate(detail.createdAt)} · Admin Gudang: {detail.createdByName || "—"}</p>
            <DataTable labels={["Nama ATK", "Jumlah", "Satuan"]}>
              {detail.items.map(item => (
                <tr key={item.id}><td>{item.itemName}</td><td>{formatNumber(item.quantity)}</td><td>{item.unit}</td></tr>
              ))}
            </DataTable>
            {detail.notes && <p className="dash-muted mt-3 whitespace-pre-wrap">Catatan: {detail.notes}</p>}
            <div className="atk-total mt-4">
              <b>{formatQuantities(detail.items)}</b>
              <button type="button" className="dash-button dash-primary" onClick={() => onPrint(id)}><Printer size={16} /> Cetak surat</button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

const blankRow = { atkItemId: "", quantity: "1" };
const receiverTypes = [
  { key: "branch", label: "Cabang", icon: Buildings },
  { key: "department", label: "Bidang", icon: UsersThree },
] as const;
type ReceiverType = typeof receiverTypes[number]["key"];

export function ReceiptForm({ offices, onClose, onSaved }: {
  offices: Record<ReceiverType, Office[]>; onClose: () => void; onSaved: (id: number) => void;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [kind, setKind] = useState<ReceiverType>("branch");
  const [office, setOffice] = useState("");
  const [recipient, setRecipient] = useState("");
  const [notes, setNotes] = useState("");
  const [rows, setRows] = useState([blankRow]);
  const [adding, setAdding] = useState(false);
  const [itemName, setItemName] = useState("");
  const [unit, setUnit] = useState("pcs");
  const catalog = useAtkCatalog();
  const items = catalog.data ?? [];
  const selected = new Set(rows.map(r => r.atkItemId).filter(Boolean));
  const total = formatQuantities(rows.flatMap(row => {
    const item = items.find(it => it.id === Number(row.atkItemId));
    const quantity = Number(row.quantity);
    return item && Number.isInteger(quantity) && quantity > 0 ? [{ unit: item.unit, quantity }] : [];
  }));
  function updateRow(index: number, values: Partial<typeof blankRow>) {
    setRows(old => old.map((row, i) => i === index ? { ...row, ...values } : row));
  }
  const add = useMutation({
    mutationFn: () => apiFetch<Item>("/api/atk/items", {
      method: "POST", body: JSON.stringify({ name: itemName.trim(), unit: unit.trim() }),
    }),
    onSuccess: item => {
      qc.setQueryData<Item[]>(["atk-items"], (old = []) => [...old, item].sort((a, b) => a.name.localeCompare(b.name, "id")));
      const firstEmpty = rows.findIndex(r => !r.atkItemId);
      if (firstEmpty >= 0) updateRow(firstEmpty, { atkItemId: String(item.id) });
      else setRows([...rows, { ...blankRow, atkItemId: String(item.id) }]);
      setItemName("");
      setUnit("pcs");
      setAdding(false);
      toast({ title: "Jenis ATK ditambahkan ke surat" });
    },
    onError: error => toast({ title: "Gagal menambah ATK", description: error.message, variant: "destructive" }),
  });
  const create = useMutation({
    mutationFn: () => apiFetch<{ id: number }>("/api/atk/receipts", {
      method: "POST",
      body: JSON.stringify({
        branchId: kind === "branch" ? Number(office) : null,
        departmentId: kind === "department" ? Number(office) : null,
        recipientName: recipient.trim(), notes: notes.trim() || null,
        items: rows.map(r => ({ atkItemId: Number(r.atkItemId), quantity: Number(r.quantity) })),
      }),
    }),
    onSuccess: ({ id }) => {
      for (const key of ["atk-receipts", "atk-recap", "dashboard"]) qc.invalidateQueries({ queryKey: [key] });
      toast({ title: "Surat penerimaan ATK tersimpan" });
      onSaved(id);
    },
    onError: error => toast({ title: "Surat gagal disimpan", description: error.message, variant: "destructive" }),
  });
  const busy = create.isPending || add.isPending;
  const duplicate = items.some(item => item.name.toLowerCase() === itemName.trim().toLowerCase() && item.unit.toLowerCase() === unit.trim().toLowerCase());
  const canAdd = !!itemName.trim() && !!unit.trim() && !busy && !duplicate && selected.size < 200;
  const label = kind === "branch" ? "Cabang" : "Bidang";
  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <DialogContent className="dash-theme atk-form">
        <header>
          <DialogTitle>Buat surat penerimaan ATK</DialogTitle>
          <DialogDescription className="dash-muted mt-1 text-[12.5px]">Nomor surat dan tanggal terbit dibuat saat disimpan.</DialogDescription>
        </header>
        <form id="atk-form" onSubmit={e => {
          e.preventDefault();
          if (busy || adding) return;
          if (!recipient.trim()) {
            toast({ title: "Isi nama lengkap penerima.", variant: "destructive" });
            return;
          }
          if (!office || selected.size !== rows.length) {
            toast({ title: "Lengkapi tujuan dan semua baris ATK.", variant: "destructive" });
            return;
          }
          create.mutate();
        }}>
          <fieldset disabled={busy} className="grid gap-4">
            <div className="atk-field-heading">
              <h3>Penerima</h3>
              <div className="atk-segments" role="group" aria-label="Jenis penerima">
                {receiverTypes.map(({ key, label, icon: Icon }) => (
                  <button type="button" key={key} aria-pressed={kind === key} onClick={() => {
                    if (kind !== key) { setKind(key); setOffice(""); }
                  }}><Icon size={14} />{label}</button>
                ))}
              </div>
            </div>
            <div className="atk-fields">
              <label>{label}
                <select required className="atk-input" value={office} onChange={e => setOffice(e.target.value)}>
                  <option value="">Pilih {label.toLowerCase()}</option>
                  {offices[kind].map(o => <option value={o.id} key={o.id}>{o.name}</option>)}
                </select>
              </label>
              <label>Nama penerima
                <input className="atk-input" required maxLength={150} placeholder="Nama lengkap" value={recipient}
                  onChange={e => setRecipient(e.target.value)} />
              </label>
            </div>
            <div className="atk-field-heading atk-line">
              <h3>Daftar ATK</h3>
              <button type="button" className="dash-link" onClick={() => setAdding(!adding)}
                aria-expanded={adding} disabled={selected.size >= 200 || !catalog.data}>
                {adding ? "Tutup" : <><Plus size={14} />Tambah jenis ATK baru</>}
              </button>
            </div>
            {adding && (
              <div className="atk-new-item">
                <label>Nama ATK baru<input className="atk-input" maxLength={150} value={itemName}
                  onChange={e => setItemName(e.target.value)} placeholder="Contoh: Buku kas" /></label>
                <label>Satuan<input className="atk-input" maxLength={24} value={unit} onChange={e => setUnit(e.target.value)} /></label>
                <button type="button" className="dash-button" disabled={!canAdd} onClick={() => add.mutate()}>
                  {add.isPending ? "Menambah…" : "Tambahkan"}
                </button>
                {duplicate && <p className="dash-warning col-span-full">ATK ini sudah tersedia. Pilih dari daftar di bawah.</p>}
              </div>
            )}
            {!catalog.data ? <DataState query={catalog} /> : (
              <div className="atk-lines">
                <div className="atk-item-line" aria-hidden="true"><span>Nama ATK</span><span>Jumlah</span><span>Satuan</span></div>
                {rows.map((row, index) => (
                  <div className="atk-item-line" key={index}>
                    <select required aria-label={`ATK baris ${index + 1}`} className="atk-input" value={row.atkItemId}
                      onChange={e => updateRow(index, { atkItemId: e.target.value })}>
                      <option value="">Pilih ATK</option>
                      {items.map(item => (
                        <option key={item.id} value={item.id} disabled={selected.has(String(item.id)) && String(item.id) !== row.atkItemId}>
                          {item.name} ({item.unit})
                        </option>
                      ))}
                    </select>
                    <input className="atk-input" required type="number" inputMode="numeric" min={1} max={2147483647}
                      step={1} aria-label={`Jumlah baris ${index + 1}`} value={row.quantity}
                      onChange={e => updateRow(index, { quantity: e.target.value })} />
                    <span className="dash-muted truncate">{items.find(it => it.id === Number(row.atkItemId))?.unit ?? "—"}</span>
                    <button type="button" className="atk-icon" aria-label={`Hapus baris ${index + 1}`} disabled={rows.length === 1}
                      onClick={() => setRows(rows.filter((_, i) => i !== index))}><Trash size={16} /></button>
                  </div>
                ))}
                <button type="button" className="dash-link" disabled={rows.length >= Math.min(200, items.length)}
                  onClick={() => setRows([...rows, blankRow])}><Plus size={14} />Tambah baris</button>
              </div>
            )}
            <label><span>Catatan <span className="dash-muted font-normal">(opsional)</span></span>
              <textarea className="atk-input" rows={2} maxLength={500} value={notes} placeholder="Keterangan untuk surat penerimaan"
                onChange={e => setNotes(e.target.value)} />
            </label>
          </fieldset>
        </form>
        <footer>
          <span className="dash-muted mr-auto" aria-live="polite">{selected.size} jenis{total && <> · <b>{total}</b></>}</span>
          <button type="button" className="dash-button" onClick={onClose} disabled={busy}>Batal</button>
          <button type="submit" form="atk-form" className="dash-button dash-primary" disabled={busy || adding || !items.length}>
            {create.isPending ? "Menyimpan…" : "Simpan Surat"}<ArrowRight size={15} />
          </button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
