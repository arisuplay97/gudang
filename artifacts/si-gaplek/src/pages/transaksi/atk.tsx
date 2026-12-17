import { useState } from "react";
import * as Tabs from "@radix-ui/react-tabs";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "wouter";
import { Buildings, CaretDown, ChartBar, ClipboardText, Files, Table, X } from "@phosphor-icons/react";
import { DataState, Empty } from "@/components/dashboard/controls";
import { apiFetch } from "@/lib/api";
import { periods, rangeFor, todayWita, type AtkReport } from "@/lib/atk-report";
import { AtkItemPicker, AtkToolbar, DateStepper, PeriodSwitch, type CalendarSelection } from "./atk-toolbar";
import { AtkOverview, AtkBreakdown, type BreakdownView } from "./atk-analytics";
import { ReceiptForm, ReceiptHistory, ReceiptViewer, useAtkCatalog, type Office } from "./atk-receipts";
import "./atk.css";

const tabs = [
  { id: "overview", icon: ChartBar, label: "Ringkasan" },
  { id: "report", icon: Table, label: "Rekap ATK" },
  { id: "history", icon: Files, label: "Riwayat surat" },
];

export default function AtkPage() {
  const [params, setParams] = useSearchParams();
  const tab = tabs.find(t => t.id === params.get("tab"))?.id ?? (params.get("q") ? "history" : "overview");
  function setTab(value: string) {
    const next = new URLSearchParams(params);
    next.set("tab", value);
    setParams(next, { replace: true });
  }
  const [view, setView] = useState<BreakdownView>("items");
  const [selection, setSelection] = useState<CalendarSelection>(() => ({ period: "month", range: rangeFor("month", todayWita()) }));
  const [destination, setDestination] = useState("");
  const [itemIds, setItemIds] = useState<number[]>([]);
  const catalog = useAtkCatalog();
  const [viewId, setViewId] = useState<number | null>(null);
  const printId = Number(params.get("cetak")) || null;
  const calendar = { selection, onChange: setSelection };
  const filters = new URLSearchParams({ ...selection.range });
  if (destination) filters.set("destination", destination);
  for (const id of itemIds) filters.append("itemId", String(id));
  const query = filters.toString();
  const recap = useQuery({
    queryKey: ["atk-recap", query],
    queryFn: ({ signal }) => apiFetch<AtkReport>(`/api/atk/recap?${query}`, { signal }),
  });
  const branches = useQuery({
    queryKey: ["branches", "atk"],
    queryFn: () => apiFetch<{ data: Office[] }>("/api/branches").then(r => r.data),
  });
  const departments = useQuery({
    queryKey: ["departments", "atk"],
    queryFn: () => apiFetch<Office[]>("/api/departments"),
  });
  const offices = { branch: branches.data ?? [], department: departments.data ?? [] };
  const officeError = branches.isError || departments.isError;
  const report = recap.data;
  const receiver = report?.receivers[0];
  const scope = destination && receiver ? receiver.receiver : "Semua cabang dan bidang";

  function showDialog(action?: "baru" | "cetak", id?: number) {
    const next = new URLSearchParams(params);
    next.delete("baru");
    next.delete("cetak");
    if (action === "baru") next.set("baru", "1");
    if (action === "cetak" && id) next.set("cetak", String(id));
    setViewId(null);
    setParams(next, { replace: action !== "baru" });
  }
  function showReport(next: BreakdownView) {
    setView(next);
    setTab("report");
  }
  const onPrint = (id: number) => showDialog("cetak", id);
  const historyProps = { query, onView: setViewId, onPrint };
  return (
    <div className="dash atk">
      <AtkToolbar selection={selection} report={recap.isError ? undefined : report} destination={scope}
        onCreate={() => showDialog("baru")} />
      <Tabs.Root value={tab} onValueChange={setTab}>
        <div className="dash-heading">
          <div>
            <h1><ClipboardText size={19} weight="duotone" />Penerimaan ATK</h1>
            <p className="dash-muted mt-0.5">Rekap {periods[selection.period].toLowerCase()} dan surat serah terima · WITA</p>
          </div>
          <div className="atk-filters">
            <DateStepper {...calendar} />
            <AtkItemPicker items={catalog.data ?? []} selected={itemIds} onChange={ids => {
              setItemIds(ids);
              if (ids.length) setView("items");
            }} />
            <label className="atk-office-filter" data-active={!!destination}>
              <Buildings size={16} />
              <select aria-label="Filter cabang atau bidang" value={destination} onChange={e => setDestination(e.target.value)}>
                <option value="">Semua tujuan</option>
                <optgroup label="Cabang">
                  {offices.branch.map(b => <option key={b.id} value={`branch:${b.id}`}>{b.name}</option>)}
                </optgroup>
                <optgroup label="Bidang">
                  {offices.department.map(d => <option key={d.id} value={`department:${d.id}`}>{d.name}</option>)}
                </optgroup>
              </select>
              <CaretDown size={12} />
            </label>
          </div>
        </div>
        {!!itemIds.length && (
          <div className="atk-applied" aria-label="Barang pilihan">
            {itemIds.map(id => {
              const name = catalog.data?.find(item => item.id === id)?.name ?? `ATK #${id}`;
              return (
                <button key={id} type="button" aria-label={`Hapus filter ${name}`} onClick={() => setItemIds(itemIds.filter(v => v !== id))}>
                  {name}<X size={12} />
                </button>
              );
            })}
            {itemIds.length > 1 && <button type="button" className="dash-link" onClick={() => setItemIds([])}>Semua barang</button>}
          </div>
        )}
        <div className="atk-nav">
          <Tabs.List className="dash-tabs" aria-label="Penerimaan ATK">
            {tabs.map(({ id, icon: Icon, label }) => (
              <Tabs.Trigger key={id} value={id}><Icon size={16} weight={tab === id ? "fill" : "regular"} />{label}</Tabs.Trigger>
            ))}
          </Tabs.List>
          <PeriodSwitch {...calendar} />
        </div>
        {officeError && <div className="atk-alert" role="alert">
          Sebagian tujuan gagal dimuat.
          <button className="dash-link" onClick={() => { branches.refetch(); departments.refetch(); }}>Coba lagi</button>
        </div>}
        {catalog.isError && <div className="atk-alert" role="alert">
          Daftar barang gagal dimuat.
          <button className="dash-link" onClick={() => catalog.refetch()}>Coba lagi</button>
        </div>}
        {tab !== "history" && (recap.isError || !report) ? <DataState query={recap} /> : (
          <>
            <Tabs.Content value="overview" className="dash-body">
              {report && (
                <AtkOverview report={report} range={selection.range} onReport={showReport} onHistory={() => setTab("history")}>
                  <ReceiptHistory {...historyProps} preview onHistory={() => setTab("history")} />
                </AtkOverview>
              )}
            </Tabs.Content>
            <Tabs.Content value="report" className="dash-body">
              {report?.receiptCount ? (
                <>
                  <AtkBreakdown report={report} range={selection.range} view={view} onChange={setView} />
                  {report.receiptLines && <ReceiptHistory key={query} {...historyProps} />}
                </>
              ) : <Empty>Belum ada surat yang sesuai dengan filter.</Empty>}
            </Tabs.Content>
            <Tabs.Content value="history" className="dash-body">
              <ReceiptHistory key={query} {...historyProps} initialSearch={params.get("q") ?? ""} />
            </Tabs.Content>
          </>
        )}
      </Tabs.Root>
      {params.get("baru") === "1" && !printId && (
        <ReceiptForm offices={offices} onClose={() => showDialog()} onSaved={onPrint} />
      )}
      {(printId || viewId) && (
        <ReceiptViewer id={(printId ?? viewId)!} print={!!printId} onPrint={onPrint}
          onClose={() => printId ? showDialog() : setViewId(null)} />
      )}
    </div>
  );
}
