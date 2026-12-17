import { Building2, ChevronRight, Clock, History, QrCode } from "lucide-react";
import { formatNumber, cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { stockStatus, type BranchStockRow } from "@/lib/branch-stock";

export type MobileStockItem = BranchStockRow;

interface MaterialCardMobileProps {
  item: MobileStockItem;
  onClick: () => void;
  onOpenLedger: (e: React.MouseEvent) => void;
  onOpenQr: (e: React.MouseEvent) => void;
}

export function MaterialCardMobile({
  item,
  onClick,
  onOpenLedger,
  onOpenQr,
}: MaterialCardMobileProps) {
  const minStock = item.minimumStock ?? 5;
  const status = stockStatus(item);
  const isSafe = status === "safe";
  const isLow = status === "low";
  const isOut = status === "out";

  return (
    <div
      onClick={onClick}
      role="button"
      tabIndex={0}
      className="group relative overflow-hidden rounded-2xl bg-card p-4 transition-all duration-200 active:scale-[0.985] hover:shadow-sm cursor-pointer space-y-3 select-none shadow-[var(--surface-shadow)]"
    >
      {/* Top Meta Header */}
      <div className="flex items-center justify-between text-xs">
        <div className="flex items-center gap-2">
          <span className="font-mono text-[10px] font-semibold px-2 py-0.5 rounded-md bg-muted text-muted-foreground">
            {item.itemCode}
          </span>
          <span className="text-[11px] text-muted-foreground font-medium flex items-center gap-1">
            <Building2 className="w-3 h-3 text-muted-foreground/70" />
            {item.branchName}
          </span>
        </div>

        <ChevronRight className="w-4 h-4 text-muted-foreground/50 group-hover:text-foreground group-hover:translate-x-0.5 transition-all" />
      </div>

      {/* Item Title & Category */}
      <div>
        <h3 className="text-sm font-semibold text-foreground leading-snug tracking-tight">
          {item.itemName}
        </h3>
        <p className="text-xs text-muted-foreground mt-0.5">
          {item.categoryName || "Aksesoris"} • Satuan: {item.unitName || "Pcs"}
        </p>
      </div>

      {/* Stock Value & Status Badge */}
      <div className="p-3 rounded-xl bg-muted/60 flex items-center justify-between">
        <div>
          <span className="text-[10px] font-semibold text-muted-foreground/80 block">
            Tersedia untuk dipasang
          </span>
          <div className="flex items-baseline gap-1 mt-0.5">
            <span className="font-mono text-2xl font-semibold tracking-tight text-foreground">
              {formatNumber(item.availableQuantity)}
            </span>
            <span className="text-xs font-medium text-muted-foreground">
              {item.unitName || "Pcs"}
            </span>
          </div>
        </div>

        {/* Refined SaaS Status Badge */}
        <div>
          {isSafe && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium bg-emerald-500/[0.08] text-emerald-800 dark:text-emerald-300 shadow-2xs">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 ring-2 ring-emerald-500/20" />
              Aman
            </span>
          )}
          {isLow && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium bg-amber-500/[0.08] text-amber-800 dark:text-amber-300 shadow-2xs">
              <span className="relative flex h-1.5 w-1.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-amber-500" />
              </span>
              Menipis
            </span>
          )}
          {isOut && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium bg-rose-500/[0.08] text-rose-800 dark:text-rose-300 shadow-2xs">
              <span className="h-1.5 w-1.5 rounded-full bg-rose-500 ring-2 ring-rose-500/20" />
              Habis
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
        <span>Stok fisik <b className="text-foreground">{formatNumber(item.quantity)}</b></span>
        <span>Cadangan retur <b className={item.reservedForReturn ? "text-amber-700 dark:text-amber-400" : "text-foreground"}>{formatNumber(item.reservedForReturn)}</b></span>
      </div>

      {/* Progress & Runway Prediction Bar */}
      <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px]">
        {/* Safety stock visual meter */}
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <div className="w-20 h-1.5 bg-muted rounded-full overflow-hidden shrink-0">
            <div
              className={cn(
                "h-full rounded-full transition-all",
                isSafe && "bg-emerald-500",
                isLow && "bg-amber-500",
                isOut && "bg-rose-500"
              )}
              style={{
                width: `${Math.min(100, (item.availableQuantity / (minStock * 2 || 1)) * 100)}%`,
              }}
            />
          </div>
          <span className="text-[10.5px] text-muted-foreground/80 truncate">
            Min: <strong className="font-mono text-foreground font-semibold">{minStock}</strong>
          </span>
        </div>

        {/* Runway Days Chip */}
        <div>
          {item.runoutDays !== null && item.runoutDays !== undefined ? (
            <span
              className={cn(
                "inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-md bg-muted/50",
                item.runoutDays <= 3
                  ? "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/25 font-semibold"
                  : item.runoutDays <= 7
                  ? "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25 font-medium"
                  : "bg-muted/60 text-muted-foreground border-border/50"
              )}
            >
              <Clock className="w-2.5 h-2.5" />
              Habis ±{item.runoutDays} hr
            </span>
          ) : (
            <span className="text-[10px] text-muted-foreground/50 select-none">
              Stok pasif
            </span>
          )}
        </div>
      </div>

      {/* Action Footer Buttons */}
      <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/40" onClick={(e) => e.stopPropagation()}>
        <Button
          variant="ghost"
          size="sm"
          onClick={onOpenQr}
          className="h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground hover:bg-muted gap-1 rounded-lg"
        >
          <QrCode className="w-3.5 h-3.5 text-sky-600" />
          Label Rak
        </Button>

        <Button
          variant="outline"
          size="sm"
          onClick={onOpenLedger}
          className="h-8 px-2.5 text-xs text-foreground hover:bg-muted gap-1 rounded-lg border-border/70"
        >
          <History className="w-3.5 h-3.5 text-primary" />
          Kartu Stok
        </Button>
      </div>
    </div>
  );
}
