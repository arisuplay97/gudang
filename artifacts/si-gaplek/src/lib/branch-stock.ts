export interface StockBalance {
  quantity: number;
  reservedForReturn: number;
  availableQuantity: number;
  minimumStock: number;
}

export interface BranchStockRow extends StockBalance {
  id: number;
  branchId: number;
  branchName: string;
  itemId: number;
  itemCode: string;
  itemName: string;
  categoryName: string | null;
  unitName: string | null;
  maximumStock?: number;
  usage30d?: number;
  usage7d?: number;
  dailyBurnRate?: number;
  runoutDays?: number | null;
  updatedAt: string;
}

export function stockStatus({ availableQuantity, minimumStock }: Pick<StockBalance, "availableQuantity" | "minimumStock">) {
  return availableQuantity <= 0 ? "out" : availableQuantity <= (minimumStock ?? 5) ? "low" : "safe";
}

export const stockLabel = { out: "Habis", low: "Menipis", safe: "Aman" };

export function stockMovement(type: string) {
  switch (type) {
    case "RECEIPT": return "Penerimaan surat jalan";
    case "INSTALLATION": return "Pemasangan";
    case "RETURN": return "Retur ke gudang";
    case "EVIDENCE_CANCEL": return "Bukti dibatalkan";
    case "REJECTION_ROLLBACK": return "Bukti ditolak SPI";
    case "ADJUSTMENT": return "Penyesuaian";
    case "INITIAL": return "Saldo awal";
    default: return type;
  }
}
