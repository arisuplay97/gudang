export const CATEGORY_CONFIG = {
  valve: {
    label: "Gate Valve & Valve", shortLabel: "Gate Valve", color: "#2563eb",
    badgeClass: "bg-blue-50 text-blue-700 border-blue-200",
  },
  pipa: {
    label: "Pipa (HDPE / PVC)", shortLabel: "Pipa", color: "#059669",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  meter: {
    label: "Meter Air", shortLabel: "Meter Air", color: "#d97706",
    badgeClass: "bg-amber-50 text-amber-700 border-amber-200",
  },
  fitting: {
    label: "Aksesoris & Fitting", shortLabel: "Fitting", color: "#7c3aed",
    badgeClass: "bg-purple-50 text-purple-700 border-purple-200",
  },
  other: {
    label: "Material Lainnya", shortLabel: "Lainnya", color: "#64748b",
    badgeClass: "bg-slate-50 text-slate-700 border-slate-200",
  },
};

export type AccessoryCategory = keyof typeof CATEGORY_CONFIG;

export function markerUnits(points: { quantity: number }[]) {
  return points.reduce((total, { quantity }) => total + (Number.isSafeInteger(quantity) && quantity > 0 ? quantity : 0), 0);
}

export function groupByLocation<T>(rows: T[], coordinates: (row: T) => readonly number[]) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = coordinates(row).join(",");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }
  return [...groups.values()];
}

export function markerColor(categories: AccessoryCategory[]) {
  const colors = [...new Set(categories)].sort().map(category => CATEGORY_CONFIG[category].color);
  if (colors.length < 2) return colors[0] ?? CATEGORY_CONFIG.other.color;
  const step = 100 / colors.length;
  return `conic-gradient(${colors.map((color, i) => `${color} ${i * step}% ${(i + 1) * step}%`).join(",")})`;
}

export function getAccessoryCategory(categoryName?: string | null, itemName?: string | null): AccessoryCategory {
  const cat = (categoryName || "").toLowerCase();
  const name = (itemName || "").toLowerCase();
  if (/valve|kran|katup/.test(name) || cat.includes("valve")) return "valve";
  // Nama material lebih spesifik daripada kategori gabungan seperti "Pipa & Fitting".
  if (/\btee\b|elbow|bend|reducer|clamp|saddle|socket|flange|dop|nipple|fitting/.test(name)) return "fitting";
  if (/meter air|water meter|flow meter/.test(name)) return "meter";
  if (/pipa|hdpe|pvc|gipt/.test(name)) return "pipa";
  if (/aksesoris|fitting/.test(cat)) return "fitting";
  if (cat.includes("pipa")) return "pipa";
  return /meter|alat ukur/.test(cat) || name.includes("meter") ? "meter" : "other";
}
