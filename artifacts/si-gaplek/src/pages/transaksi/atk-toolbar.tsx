import { useState } from "react";
import { CalendarBlank, CaretDown, CaretLeft, CaretRight, FilePdf, FileXls, MagnifyingGlass, Package, Plus } from "@phosphor-icons/react";
import type { Item } from "./atk-receipts";
import { DashboardToolbar } from "@/components/dashboard/shell";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useToast } from "@/hooks/use-toast";
import {
  exportAtk, periods, periodLabel, rangeFor, shiftRange, todayWita, type AtkReport, type Period, type Range,
} from "@/lib/atk-report";

export interface CalendarSelection { period: Period; range: Range }
interface CalendarProps {
  selection: CalendarSelection;
  onChange: (next: CalendarSelection) => void;
}

export function AtkItemPicker({ items, selected, onChange }: {
  items: Item[]; selected: number[]; onChange: (ids: number[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState(selected);
  const terms = search.toLowerCase().trim().split(/\s+/);
  const matches = items.filter(item => {
    const text = `${item.name} ${item.code} ${item.unit}`.toLowerCase();
    return terms.every(term => text.includes(term));
  });
  return (
    <Popover open={open} onOpenChange={next => {
      if (next) { setSearch(""); setDraft(selected); }
      setOpen(next);
    }}>
      <PopoverTrigger type="button" className="dash-button atk-item-filter" data-active={!!selected.length}
        aria-label={`Filter barang ATK: ${selected.length ? `${selected.length} dipilih` : "semua barang"}`}>
        <Package size={16} />
        {selected.length ? `${selected.length} barang` : "Semua barang"}
        <CaretDown size={12} />
      </PopoverTrigger>
      <PopoverContent className="dash-theme atk-picker" align="end" collisionPadding={10} aria-label="Pilih barang ATK">
        <label className="atk-search">
          <MagnifyingGlass size={16} />
          <input type="search" value={search} onChange={e => setSearch(e.target.value)}
            placeholder="Cari nama atau kode ATK…" aria-label="Cari nama atau kode ATK" />
        </label>
        <fieldset>
          <legend className="sr-only">Pilih satu atau beberapa barang</legend>
          {matches.map(item => (
            <label key={item.id}>
              <input type="checkbox" checked={draft.includes(item.id)} onChange={e => setDraft(e.target.checked
                ? [...draft, item.id] : draft.filter(id => id !== item.id))} />
              <span>{item.name}<small className="dash-caption block">{item.code} · {item.unit}</small></span>
            </label>
          ))}
          {!matches.length && <p className="dash-muted p-3">Barang tidak ditemukan.</p>}
        </fieldset>
        <footer>
          <button type="button" className="dash-link" onClick={() => { setDraft([]); setSearch(""); }}>Hapus pilihan</button>
          <button type="button" className="dash-button dash-primary" onClick={() => {
            onChange([...draft].sort((a, b) => a - b));
            setOpen(false);
          }}>{draft.length ? `Terapkan (${draft.length})` : "Tampilkan semua"}</button>
        </footer>
      </PopoverContent>
    </Popover>
  );
}

export function AtkToolbar({ report, selection, destination, onCreate }: {
  report?: AtkReport;
  selection: CalendarSelection;
  destination: string;
  onCreate: () => void;
}) {
  const { toast } = useToast();
  const [busy, setBusy] = useState<"PDF" | "Excel" | null>(null);
  const { range, period } = selection;
  const disabled = !report?.receiptCount || !!busy;
  async function download(format: "PDF" | "Excel") {
    if (!report || disabled) return;
    setBusy(format);
    try {
      if (format === "PDF") {
        const { exportAtkPdf } = await import("@/lib/export-atk-pdf");
        await exportAtkPdf(report, range, period, destination);
      } else {
        exportAtk(report, range, period, destination);
      }
    } catch (error) {
      toast({ title: `Rekap ${format} gagal diunduh`, description: error instanceof Error ? error.message : "Coba lagi.", variant: "destructive" });
    } finally {
      setBusy(null);
    }
  }
  return (
    <DashboardToolbar title="Penerimaan ATK" section="Transaksi" actions={[
      { label: busy === "PDF" ? "PDF…" : "PDF", icon: FilePdf, onClick: () => download("PDF"), disabled },
      { label: busy === "Excel" ? "Excel…" : "Excel", icon: FileXls, onClick: () => download("Excel"), disabled },
      { label: "Buat Surat", icon: Plus, onClick: onCreate },
    ]} />
  );
}

function DatePicker({ selection: { period, range }, onChange, custom = false }: CalendarProps & { custom?: boolean }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(range);
  const mode = custom ? "custom" : period;
  const isRange = mode === "custom";
  const days = (Date.parse(draft.to) - Date.parse(draft.from)) / 86400000 + 1;
  const invalid = !draft.from || (isRange && (!draft.to || days < 1 || days > 366));
  return (
    <Popover open={open} onOpenChange={next => { if (next) setDraft(range); setOpen(next); }}>
      <PopoverTrigger aria-label={custom ? periods.custom : `Pilih tanggal: ${periodLabel(period, range)}`}
        aria-pressed={custom ? period === mode : undefined}>
        {custom ? "Rentang" : <><CalendarBlank size={15} />{periodLabel(period, range)}</>}
      </PopoverTrigger>
      <PopoverContent className="dash-theme atk-date-popover" align="end" collisionPadding={12}>
        <form className="grid gap-3" onSubmit={e => {
          e.preventDefault();
          if (invalid) return;
          onChange({ period: mode, range: isRange ? draft : rangeFor(mode, draft.from) });
          setOpen(false);
        }}>
          <strong>{periods[mode]} · WITA</strong>
          <label>{isRange ? "Mulai" : "Tanggal acuan"}
            <input required type="date" min="1900-01-01" max="9999-12-31" className="atk-input"
              value={draft.from} onChange={e => setDraft({ ...draft, from: e.target.value })} />
          </label>
          {isRange && (
            <label>Sampai
              <input required type="date" min={draft.from} max="9999-12-31" className="atk-input"
                value={draft.to} onChange={e => setDraft({ ...draft, to: e.target.value })} />
            </label>
          )}
          {isRange && <p className={invalid ? "dash-warning" : "dash-caption"} aria-live="polite">
            {days < 1 ? "Tanggal akhir mendahului tanggal mulai." : "Rentang maksimal 366 hari."}
          </p>}
          {mode === "week" && <p className="dash-caption">Minggu dihitung dari Senin sampai Minggu.</p>}
          <div className="flex justify-between">
            <button type="button" className="dash-link" onClick={() => {
              const today = todayWita();
              onChange({ period: mode, range: rangeFor(mode, today) });
              setOpen(false);
            }}>{isRange || mode === "day" ? "Hari ini" : `${{ week: "Minggu", month: "Bulan", year: "Tahun" }[mode]} ini`}</button>
            <button className="dash-button dash-primary" type="submit" disabled={invalid}>Terapkan</button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}

export function DateStepper(props: CalendarProps) {
  const { period, range } = props.selection;
  return (
    <div className="atk-stepper">
      <button type="button" aria-label="Periode sebelumnya" disabled={range.from <= "1900-01-01"}
        onClick={() => props.onChange({ period, range: shiftRange(period, range, -1) })}><CaretLeft /></button>
      <DatePicker {...props} />
      <button type="button" aria-label="Periode berikutnya" disabled={range.to >= "9999-12-31"}
        onClick={() => props.onChange({ period, range: shiftRange(period, range, 1) })}><CaretRight /></button>
    </div>
  );
}

export function PeriodSwitch(props: CalendarProps) {
  const { period, range } = props.selection;
  const today = todayWita();
  const anchor = today >= range.from && today <= range.to ? today : range.from;
  return (
    <div className="atk-segments" role="group" aria-label="Periode rekap">
      {(["day", "week", "month", "year"] as const).map(value => (
        <button key={value} type="button" aria-pressed={period === value}
          onClick={() => props.onChange({ period: value, range: rangeFor(value, anchor) })}>
          {periods[value]}
        </button>
      ))}
      <DatePicker {...props} custom />
    </div>
  );
}
