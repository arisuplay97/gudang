export interface TrackingItem {
  id: number;
  uuid: string;
  status: string;
  branchId: number;
  branchName?: string | null;
  transactionItemId: number;
  itemName: string;
  itemCode: string;
  referenceNo: string;
  quantity: number;
  totalQuantity: number;
  installedQuantity: number;
  waitingQuantity: number;
  verifiedQuantity: number;
  verifiedReturns: number;
  pendingPoints: number;
  allocationIds: number[];
  remainingQuantity: number;
  returnQuantity: number;
  returnedQuantity: number;
  isPartial: boolean;
  slaStatus: string | null;
  slaStartAt: string | null;
  slaDeadlineAt: string | null;
  receivedAt: string | null;
  receivedByName?: string | null;
  receivedByUsername?: string | null;
  installedAt: string | null;
  verifiedAt: string | null;
  releasedAt: string | null;
  transactionDate: string;
  createdAt: string;
}

const dayWita = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Makassar" });

export function shipmentDay(item: TrackingItem) {
  return dayWita.format(new Date(item.releasedAt || item.transactionDate || item.createdAt));
}

export function shipmentYears(items: TrackingItem[]) {
  return [...new Set(items.map(item => shipmentDay(item).slice(0, 4)))].sort().reverse();
}

export function matchesStage(item: TrackingItem, stage: string) {
  switch (stage) {
    case "all": return true;
    case "OVERDUE": return item.slaStatus === "OVERDUE";
    case "WAITING": return item.waitingQuantity > 0;
    case "MENUNGGU_VERIFIKASI": return item.pendingPoints > 0;
    default: return item.status === stage;
  }
}
