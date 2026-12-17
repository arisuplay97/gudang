import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";

export type View = "warehouse" | "branch" | "audit";
export type Filters = { days: string; categoryId: string; branchId: string };
export const initialFilters: Filters = { days: "all", categoryId: "", branchId: "" };

interface Material {
  itemId: number;
  itemName: string;
  itemCode: string;
  category: string | null;
}

export interface Outgoing extends Material {
  quantity: number;
  value: number | null;
  documents: number;
}

export interface Progress extends Material {
  branchId: number;
  branchName: string;
  status: string;
  total: number;
  installed: number;
  onTime: number;
  overdue: number;
  lateInstallation: number;
  nextDeadline: string | null;
}

export interface Analytics {
  documents: number;
  outgoing: Outgoing[];
  progress: Progress[];
  inventory: { units: number; physical: number; reservedForReturn: number; items: number; locations: number; low: number };
  audit: { pending: number; mismatch: number; pendingMismatch: number };
  returns: { units: number; due: string | null };
}

export interface AtkStats {
  thisMonth: { itemCount: number; receiptCount: number };
  topItems: { itemCode: string; itemName: string; unit: string; totalQty: number }[];
  topReceivers: { destination: string; receiver: string; kind: string; itemCount: number; receiptCount: number }[];
  trend: { month: string; totalQty: number }[];
}

export function useDashboardData<T>(path: string, enabled = true) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["dashboard", user?.id, user?.role, user?.branchId, path],
    queryFn: () => apiFetch<T>(`/api/${path}`),
    enabled: !!user && enabled,
    refetchInterval: 60_000,
    refetchOnMount: "always",
  });
}

export function useAnalytics(filters: Filters, enabled = true) {
  const params = new URLSearchParams({ days: filters.days });
  if (filters.branchId) params.set("branchId", filters.branchId);
  if (filters.categoryId) params.set("categoryId", filters.categoryId);
  return useDashboardData<Analytics>(`dashboard/analytics?${params}`, enabled);
}

export const compact = (value: number) =>
  new Intl.NumberFormat("id-ID", { notation: "compact", maximumFractionDigits: 1 }).format(value);
export const percent = (value: number, total: number) => total ? Math.round(value / total * 100) : 0;
export const sum = <T,>(rows: T[], getValue: (row: T) => number) =>
  rows.reduce((total, row) => total + getValue(row), 0);

export const stages = ["Dikirim", "Diterima", "Siap pasang", "Terpasang", "Cek SPI", "Selesai"];

export function stage(status: string) {
  switch (status) {
    case "TERVERIFIKASI": case "VERIFIED": case "SELESAI": return 5;
    case "MENUNGGU_VERIFIKASI": return 4;
    case "TERPASANG": return 3;
    case "MENUNGGU_PEMASANGAN": case "DITOLAK": return 2;
    case "DITERIMA_CABANG": return 1;
    default: return 0;
  }
}

export function summarize(rows: Progress[]) {
  const counts = stages.map(() => 0);
  for (const row of rows) counts[stage(row.status)] += row.total;
  const total = sum(rows, row => row.total);
  const waiting = counts[1] + counts[2];
  const installed = sum(rows, row => row.installed);
  const verified = counts[5];
  return {
    counts, total, waiting, installed, verified,
    verifiedInstalled: sum(rows, row => stage(row.status) === 5 ? row.installed : 0),
    late: sum(rows, row => row.lateInstallation),
    overdue: sum(rows, row => row.overdue),
    onTime: sum(rows, row => row.onTime),
    nextDeadline: rows.map(r => r.nextDeadline).filter((d): d is string => !!d).sort()[0],
  };
}

export type Summary = ReturnType<typeof summarize>;

export function groupTotals<T>(
  rows: T[], label: (row: T) => string, quantity: (row: T) => number,
  completed?: (row: T) => number, limit = 5,
) {
  const groups = new Map<string, { name: string; total: number; done: number }>();
  for (const row of rows) {
    const name = label(row);
    const group = groups.get(name) ?? { name, total: 0, done: 0 };
    group.total += quantity(row);
    group.done += completed?.(row) ?? 0;
    groups.set(name, group);
  }
  const sorted = [...groups.values()].sort((a, b) => b.total - a.total);
  if (sorted.length > limit) {
    const rest = sorted.splice(limit - 1);
    sorted.push({ name: "Lainnya", total: sum(rest, g => g.total), done: sum(rest, g => g.done) });
  }
  return sorted;
}

export function countdown(date?: string | null) {
  if (!date) return "";
  const ms = Date.parse(date) - Date.now();
  if (ms < 0) return `Telat ${Math.ceil(-ms / 86_400_000)} hari`;
  if (ms < 86_400_000) return `Sisa ${Math.max(1, Math.ceil(ms / 3_600_000))} jam`;
  return `${Math.ceil(ms / 86_400_000)} hari lagi`;
}
