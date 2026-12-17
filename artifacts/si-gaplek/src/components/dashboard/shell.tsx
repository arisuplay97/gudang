import { useState, type ReactNode } from "react";
import * as Tabs from "@radix-ui/react-tabs";
import { useQuery } from "@tanstack/react-query";
import {
  CalendarBlank, ChartBar, ChartLine, Funnel, MagnifyingGlass, type Icon,
} from "@phosphor-icons/react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ThemeToggle } from "@/components/theme-toggle";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { cn } from "@/lib/utils";
import { Choice } from "./controls";
import { initialFilters, type Filters, type View } from "./data";
import { Overview } from "./overview";
import "./dashboard.css";

type Option = { id: number; name: string };
type Selection = Omit<Filters, "days">;
const periods = [
  { value: "all", label: "Semua waktu" },
  { value: "7", label: "7 hari terakhir" },
  { value: "30", label: "30 hari terakhir" },
  { value: "90", label: "90 hari terakhir" },
];

function FilterMenu({ value, onChange }: { value: Selection; onChange: (value: Selection) => void }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const canPickBranch = user?.role !== "CABANG";
  const categories = useQuery({
    queryKey: ["categories", "dashboard"],
    queryFn: () => apiFetch<Option[]>("/api/categories"),
    enabled: open,
  });
  const branches = useQuery({
    queryKey: ["branches", "dashboard"],
    queryFn: () => apiFetch<{ data: Option[] }>("/api/branches"),
    enabled: open && canPickBranch,
  });
  const count = Number(!!value.branchId) + Number(!!value.categoryId);
  return (
    <Popover open={open} onOpenChange={next => { if (next) setDraft(value); setOpen(next); }}>
      <PopoverTrigger className="dash-button" data-active={!!count}>
        <Funnel size={15} /> Filter{count > 0 && ` (${count})`}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 space-y-3 text-[13px]">
        {canPickBranch && (
          <label className="block space-y-1">
            <span>Cabang</span>
            <select className="dash-select" value={draft.branchId} onChange={e => setDraft({ ...draft, branchId: e.target.value })}>
              <option value="">Semua cabang</option>
              {branches.data?.data.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
        )}
        <label className="block space-y-1">
          <span>Kategori material</span>
          <select className="dash-select" value={draft.categoryId} onChange={e => setDraft({ ...draft, categoryId: e.target.value })}>
            <option value="">Semua kategori</option>
            {categories.data?.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        {(categories.isError || branches.isError) && <p role="alert">Pilihan filter gagal dimuat. Coba buka kembali.</p>}
        <div className="flex justify-between pt-1">
          <button type="button" className="text-muted-foreground" onClick={() => {
            onChange({ categoryId: "", branchId: "" });
            setOpen(false);
          }}>Atur ulang</button>
          <button type="button" className="dash-button dash-primary" onClick={() => { onChange(draft); setOpen(false); }}>
            Terapkan
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

interface ToolbarProps {
  title: string;
  section?: string;
  actions: { label: string; icon: Icon; onClick: () => void; disabled?: boolean }[];
}
interface DashboardProps extends ToolbarProps {
  view: View;
  subtitle: string;
  tabs: { id: string; label: string; icon: Icon; content: ReactNode }[];
}

export function DashboardToolbar({ title, section = "Dashboard", actions }: ToolbarProps) {
  return (
      <header className="dash-toolbar">
        <div className="hidden truncate lg:block">
          <span className="dash-muted">{section} / </span>
          <span className="font-medium">{title}</span>
        </div>
        <button
          type="button"
          aria-label="Cari material, transaksi, dan menu"
          id="global-search-trigger"
          className="dash-search"
          onClick={() => window.dispatchEvent(new CustomEvent("open-command-palette"))}
        >
          <MagnifyingGlass size={15} />
          <span className="flex-1 truncate text-left">Cari material, transaksi, pelacakan…</span>
          <kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K"}</kbd>
        </button>
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <ThemeToggle className="hidden lg:inline-flex" />
          {actions.map(({ icon: Icon, label, onClick, disabled }, i) => (
            <button key={label} type="button" disabled={disabled} className={cn("dash-button", i === actions.length - 1 && "dash-primary")} onClick={onClick}>
              <Icon size={15} />{label}
            </button>
          ))}
        </div>
      </header>
  );
}

export function Dashboard({ view, title, subtitle, actions, tabs }: DashboardProps) {
  const [tab, setTab] = useState("overview");
  const [days, setDays] = useState(initialFilters.days);
  const [filter, setFilter] = useState<Selection>({ categoryId: "", branchId: "" });
  const links = [{ id: "overview", label: "Ringkasan", icon: ChartBar }, ...tabs];
  return (
    <div className="dash">
      <DashboardToolbar title={title} actions={actions} />
      <Tabs.Root value={tab} onValueChange={setTab}>
        <div className="dash-heading">
          <div>
            <h1><ChartLine size={18} weight="fill" className="dash-muted" />{title}</h1>
            <p className="dash-muted mt-0.5">{subtitle}</p>
          </div>
          {tab === "overview" && (
            <div className="flex items-center gap-2">
              <Choice label="Periode distribusi" options={periods} value={days} onChange={setDays}>
                <CalendarBlank size={15} />{periods.find(p => p.value === days)?.label}
              </Choice>
              <FilterMenu value={filter} onChange={setFilter} />
            </div>
          )}
        </div>
        <Tabs.List className="dash-tabs" aria-label={title}>
          {links.map(({ id, label, icon: Icon }) => (
            <Tabs.Trigger value={id} key={id}>
              <Icon size={16} weight={tab === id ? "fill" : "duotone"} />{label}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        <Tabs.Content value="overview" className="dash-body">
          <Overview view={view} filters={{ ...filter, days }} onTab={setTab} />
        </Tabs.Content>
        {tabs.map(({ id, content }) => (
          <Tabs.Content key={id} value={id} className="dash-body">{content}</Tabs.Content>
        ))}
      </Tabs.Root>
    </div>
  );
}
