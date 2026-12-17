import type { ReactNode } from "react";
import { Link } from "wouter";
import { ArrowRight, CaretDown } from "@phosphor-icons/react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export function Choice({ label, value, options, onChange, children, className = "dash-button" }: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  children?: ReactNode;
  className?: string;
}) {
  const selected = options.find(option => option.value === value)?.label;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={className} aria-label={`${label}: ${selected}`}>
        {children ?? <>{selected}<CaretDown size={12} /></>}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
          {options.map(option => (
            <DropdownMenuRadioItem key={option.value} value={option.value} className="cursor-pointer text-[13px]">
              {option.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function Panel({ title, subtitle, action, children, className }: {
  title: ReactNode; subtitle?: ReactNode; action?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <section className={cn("dash-panel", className)}>
      <header className="dash-panel-head">
        <div>
          <h2>{title}</h2>
          {subtitle && <p className="dash-caption mt-0.5">{subtitle}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

export function More({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href} className="dash-link">{children}<ArrowRight size={14} /></Link>;
}

export function Empty({ children = "Tidak ada data untuk pilihan ini." }: { children?: ReactNode }) {
  return <div className="dash-empty">{children}</div>;
}

export function DataState({ query }: { query: { isError: boolean; refetch: () => void } }) {
  return query.isError ? (
    <div className="dash-empty justify-items-center gap-2" role="alert">
      <p>Data gagal dimuat.</p>
      <button type="button" className="dash-button" onClick={() => query.refetch()}>Coba lagi</button>
    </div>
  ) : <div className="dash-empty" role="status">Memuat data…</div>;
}

export function DataTable({ labels, children }: { labels: string[]; children: ReactNode }) {
  return (
    <div className="dash-scroll mt-4">
      <table className="dash-table">
        <thead><tr>{labels.map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
