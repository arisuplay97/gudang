import * as React from "react";
import { AlertTriangle, Camera, Check, Minus, Plus, Search } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/* ─────────────────────────────────────────────────────────────
 * Pola form bersama untuk dialog input (transaksi, master, pengguna).
 * Struktur: FormDialogHeader → FormDialogBody (FormSection + Field) → FormDialogFooter
 * Pakai bersama <DialogContent className={formDialogClass("lg")}>.
 * ───────────────────────────────────────────────────────────── */

const DIALOG_WIDTH = { sm: "max-w-md", md: "max-w-xl", lg: "max-w-3xl" } as const;

/** Kelas DialogContent untuk form: header & footer tetap, isi yang menggulung. */
export function formDialogClass(size: keyof typeof DIALOG_WIDTH = "md") {
  return cn("flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0", DIALOG_WIDTH[size]);
}

export function FormDialogHeader({
  icon: Icon,
  title,
  description,
  tone = "primary",
}: {
  icon?: React.ElementType;
  title: React.ReactNode;
  description?: React.ReactNode;
  tone?: "primary" | "danger" | "success" | "warning";
}) {
  const tones = {
    primary: "bg-primary/10 text-primary",
    danger: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
    success: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
    warning: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  };
  return (
    <DialogHeader className="shrink-0 flex-row items-start gap-3.5 space-y-0 px-6 pb-4 pr-14 pt-6 text-left">
      {Icon && (
        <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-xl", tones[tone])}>
          <Icon className="h-5 w-5" />
        </span>
      )}
      <div className="min-w-0 space-y-1">
        <DialogTitle className="text-[17px] font-semibold leading-snug tracking-[-0.01em]">{title}</DialogTitle>
        {description && (
          <DialogDescription className="text-[13px] leading-relaxed">{description}</DialogDescription>
        )}
      </div>
    </DialogHeader>
  );
}

export function FormDialogBody({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("min-h-0 flex-1 space-y-6 overflow-y-auto px-6 pb-6 pt-1", className)} {...props} />;
}

/** Footer tetap: ringkasan di kiri, tombol aksi di kanan. */
export function FormDialogFooter({
  summary,
  children,
  className,
}: {
  summary?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex shrink-0 flex-col gap-3 border-t border-border/70 bg-muted/60 px-6 py-4 sm:flex-row sm:items-center sm:justify-between",
        className
      )}
    >
      <div className="min-w-0 text-[13px] leading-snug text-muted-foreground">{summary}</div>
      <div className="flex shrink-0 items-center gap-2 [&>*]:flex-1 sm:[&>*]:flex-none">{children}</div>
    </div>
  );
}

/** Bagian form bernomor dengan judul dan penjelasan singkat. */
export function FormSection({
  step,
  title,
  description,
  action,
  children,
  className,
}: {
  step?: number;
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("space-y-3.5", className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          {step !== undefined && (
            <span className="mt-px grid h-6 w-6 shrink-0 place-items-center rounded-full bg-foreground text-[11.5px] font-bold text-background">
              {step}
            </span>
          )}
          <div className="min-w-0">
            <h3 className="text-[14.5px] font-semibold leading-6 tracking-[-0.005em] text-foreground">{title}</h3>
            {description && <p className="text-[12.5px] leading-relaxed text-muted-foreground">{description}</p>}
          </div>
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      <div className={cn(step !== undefined && "sm:pl-9")}>{children}</div>
    </section>
  );
}

/** Satu kolom isian: label, penanda wajib, petunjuk, dan pesan galat. */
export function Field({
  label,
  required,
  optional,
  hint,
  error,
  htmlFor,
  className,
  children,
}: {
  label: React.ReactNode;
  required?: boolean;
  optional?: boolean;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  htmlFor?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={htmlFor} className="flex items-center gap-1.5 text-[13px] font-medium leading-5 text-foreground">
        {label}
        {required && (
          <span className="text-rose-500" aria-hidden="true">
            *
          </span>
        )}
        {optional && <span className="text-[12px] font-normal text-muted-foreground">(opsional)</span>}
      </label>
      {children}
      {error ? (
        <p className="text-[12px] leading-snug text-rose-600 dark:text-rose-400">{error}</p>
      ) : (
        hint && <p className="text-[12px] leading-snug text-muted-foreground">{hint}</p>
      )}
    </div>
  );
}

/** Pengatur jumlah: tombol kurang/tambah dengan angka yang bisa diketik. */
export function QtyStepper({
  value,
  onChange,
  min = 1,
  max,
  unit,
  className,
  "aria-label": ariaLabel = "Jumlah",
}: {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  unit?: string;
  className?: string;
  "aria-label"?: string;
}) {
  const clamp = (n: number) => Math.max(min, max !== undefined ? Math.min(max, n) : n);
  const btn =
    "grid h-9 w-9 min-h-0 min-w-0 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-35";
  return (
    <div className={cn("inline-flex items-center gap-2", className)}>
      <div className="inline-flex items-center rounded-[10px] bg-card p-0.5 shadow-[inset_0_0_0_1px_hsl(var(--input)),var(--field-shadow)] focus-within:shadow-[inset_0_0_0_1.5px_hsl(var(--ring)),var(--focus-ring)]">
        <button type="button" className={btn} onClick={() => onChange(clamp(value - 1))} disabled={value <= min} aria-label="Kurangi">
          <Minus className="h-4 w-4" />
        </button>
        <input
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          value={value}
          aria-label={ariaLabel}
          onChange={(e) => onChange(clamp(parseInt(e.target.value, 10) || min))}
          onFocus={(e) => e.target.select()}
          className="h-9 w-12 bg-transparent text-center text-[14px] font-semibold tabular-nums text-foreground outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        />
        <button
          type="button"
          className={btn}
          onClick={() => onChange(clamp(value + 1))}
          disabled={max !== undefined && value >= max}
          aria-label="Tambah"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>
      {unit && <span className="min-w-8 text-[12.5px] text-muted-foreground">{unit}</span>}
    </div>
  );
}

export interface PickerItem {
  id: number;
  code: string;
  name: string;
  barcode?: string | null;
  unitName?: string;
  categoryName?: string;
}

/**
 * Satu kotak untuk mencari, memindai (scanner USB + Enter), atau memilih material dari daftar.
 * Enter menambahkan kecocokan barcode/kode persis, atau hasil yang sedang disorot.
 */
export function MaterialPicker<T extends PickerItem>({
  items,
  onPick,
  onOpenCamera,
  addedIds,
  placeholder = "Cari nama, kode, atau scan barcode material…",
  renderMeta,
  autoFocus,
}: {
  items: T[];
  onPick: (item: T) => void;
  onOpenCamera?: () => void;
  addedIds?: Set<number>;
  placeholder?: string;
  renderMeta?: (item: T) => React.ReactNode;
  autoFocus?: boolean;
}) {
  const [query, setQuery] = React.useState("");
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(0);
  const wrapRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const listId = React.useId();

  const q = query.trim().toLowerCase();
  const results = React.useMemo(() => {
    const list = q
      ? items.filter(
          (i) =>
            i.name?.toLowerCase().includes(q) ||
            i.code?.toLowerCase().includes(q) ||
            (i.barcode ?? "").toLowerCase().includes(q) ||
            (i.categoryName ?? "").toLowerCase().includes(q)
        )
      : items;
    return list.slice(0, 50);
  }, [items, q]);

  React.useEffect(() => setActive(0), [q]);

  React.useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const pick = (item: T) => {
    onPick(item);
    setQuery("");
    setActive(0);
    setOpen(false);
    inputRef.current?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(a + 1, Math.max(results.length - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (!q && !open) return;
      const exact = q ? items.find((i) => (i.barcode ?? "").toLowerCase() === q || i.code?.toLowerCase() === q) : undefined;
      const target = exact ?? results[active];
      if (target) pick(target);
    } else if (e.key === "Escape" && open) {
      e.stopPropagation();
      setOpen(false);
    }
  };

  return (
    <div ref={wrapRef} className="relative">
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            ref={inputRef}
            value={query}
            autoFocus={autoFocus}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onClick={() => setOpen(true)}
            onKeyDown={onKeyDown}
            placeholder={placeholder}
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            autoComplete="off"
            spellCheck={false}
            className="h-11 w-full rounded-[10px] bg-card pl-10 pr-3.5 text-[14px] text-foreground shadow-[inset_0_0_0_1px_hsl(var(--input)),var(--field-shadow)] outline-none transition-shadow placeholder:text-muted-foreground/80 focus:shadow-[inset_0_0_0_1.5px_hsl(var(--ring)),var(--focus-ring)]"
          />
        </div>
        {onOpenCamera && (
          <button
            type="button"
            onClick={onOpenCamera}
            className="flex h-11 shrink-0 items-center gap-2 rounded-[10px] bg-card px-3.5 text-[13px] font-semibold text-foreground shadow-[0_0_0_1px_var(--button-outline),0_1px_2px_rgb(16_24_40/0.05)] transition-colors hover:bg-accent"
          >
            <Camera className="h-4 w-4" />
            <span className="hidden sm:inline">Scan kamera</span>
          </button>
        )}
      </div>

      {open && (
        <div
          id={listId}
          role="listbox"
          className="absolute inset-x-0 top-full z-50 mt-2 max-h-[264px] overflow-y-auto rounded-xl bg-popover p-1.5 shadow-[0_0_0_1px_rgb(16_24_40/0.07),var(--shadow-xl)] dark:shadow-[0_0_0_1px_rgb(255_255_255/0.1),var(--shadow-xl)]"
        >
          {results.length === 0 ? (
            <p className="px-3 py-6 text-center text-[13px] text-muted-foreground">
              {items.length === 0 ? "Belum ada material di Master Material." : `Tidak ada material yang cocok dengan “${query.trim()}”.`}
            </p>
          ) : (
            results.map((item, idx) => {
              const added = addedIds?.has(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={idx === active}
                  onMouseEnter={() => setActive(idx)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(item)}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors",
                    idx === active ? "bg-accent" : "hover:bg-accent/60"
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-medium text-foreground">{item.name}</span>
                    <span className="mt-0.5 flex items-center gap-2 text-[12px] text-muted-foreground">
                      <span className="font-mono">{item.code}</span>
                      {item.categoryName && (
                        <>
                          <span className="h-0.5 w-0.5 rounded-full bg-muted-foreground/60" />
                          <span className="truncate">{item.categoryName}</span>
                        </>
                      )}
                      {renderMeta?.(item)}
                    </span>
                  </span>
                  {added ? (
                    <span className="flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-1 text-[11.5px] font-semibold text-emerald-700 dark:text-emerald-400">
                      <Check className="h-3 w-3" /> Ditambahkan
                    </span>
                  ) : (
                    <span className="shrink-0 text-[12px] text-muted-foreground">{item.unitName || "unit"}</span>
                  )}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

/** Tempat kosong bergaris putus untuk daftar yang belum berisi. */
export function EmptySlot({ icon: Icon, title, description }: { icon?: React.ElementType; title: string; description?: string }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl bg-muted/50 px-4 py-8 text-center">
      {Icon && (
        <span className="mb-3 grid h-10 w-10 place-items-center rounded-full bg-card text-muted-foreground shadow-[0_0_0_1px_rgb(16_24_40/0.05),0_1px_2px_rgb(16_24_40/0.06)]">
          <Icon className="h-5 w-5" />
        </span>
      )}
      <p className="text-[13.5px] font-semibold text-foreground">{title}</p>
      {description && <p className="mt-1 max-w-sm text-[12.5px] leading-relaxed text-muted-foreground">{description}</p>}
    </div>
  );
}

/** Dialog konfirmasi (hapus/batalkan) dengan tampilan yang seragam. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  note,
  confirmLabel = "Hapus",
  pendingLabel = "Memproses…",
  cancelLabel = "Batal",
  onConfirm,
  pending,
  tone = "danger",
  icon = AlertTriangle,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  note?: React.ReactNode;
  confirmLabel?: string;
  pendingLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  pending?: boolean;
  tone?: "danger" | "warning" | "primary";
  icon?: React.ElementType;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={formDialogClass("sm")}>
        <FormDialogHeader icon={icon} tone={tone} title={title} description={description} />
        {note && (
          <div className="px-6 pb-5">
            <p className="rounded-xl bg-amber-500/10 px-3.5 py-3 text-[12.5px] leading-relaxed text-amber-800 dark:text-amber-300">
              {note}
            </p>
          </div>
        )}
        <FormDialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={pending}>
            {cancelLabel}
          </Button>
          <Button variant={tone === "danger" ? "destructive" : "default"} onClick={onConfirm} disabled={pending}>
            {pending ? pendingLabel : confirmLabel}
          </Button>
        </FormDialogFooter>
      </DialogContent>
    </Dialog>
  );
}
