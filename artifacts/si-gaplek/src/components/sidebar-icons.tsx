import {
  ArrowUUpLeft, ChartBar, ChartPieSlice, ClipboardText, ClockCounterClockwise,
  Coins, GearSix, MapTrifold, Pipe, QrCode, Receipt, SealCheck, Truck,
  UserList, UsersThree, Wrench, type Icon,
} from "@phosphor-icons/react";

function glyph(color: string, drawing: React.ReactNode) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"
      className={`size-5 shrink-0 ${color}`}>
      {drawing}
    </svg>
  );
}

function tile(Symbol: Icon, gradient: string) {
  return (
    <span aria-hidden="true" className={`grid size-5 shrink-0 place-items-center rounded-[6px] bg-linear-to-br text-white
      shadow-[inset_0_1px_1px_#ffffff60,inset_0_0_0_1px_#0000000a,0_1px_2px_#0000000e] ${gradient}`}>
      <Symbol weight="bold" size={15} />
    </span>
  );
}

const blue = "text-blue-600 dark:text-blue-400";
const violet = "text-violet-600 dark:text-violet-400";
const teal = "text-teal-600 dark:text-teal-400";
const orange = "text-orange-600 dark:text-orange-400";
const indigo = "text-indigo-600 dark:text-indigo-400";

function solid(Symbol: Icon, color: string) {
  return <Symbol aria-hidden="true" weight="fill" size={20} className={`shrink-0 ${color}`} />;
}

export const sidebarIcons = {
  home: glyph(blue, <>
    <path d="M2.6 10.7a4 4 0 0 1 1.5-3.1l5.5-4.4a3.8 3.8 0 0 1 4.8 0l5.5 4.4a4 4 0 0 1 1.5 3.1v7a3.6 3.6 0 0 1-3.6 3.6H6.2a3.6 3.6 0 0 1-3.6-3.6Z" />
    <rect x="7.5" y="16" width="9" height="2.2" rx="1.1" fill="white" />
  </>),
  tiara: glyph(violet, <>
    <path d="M10.3 4.8C11.7 10.1 13 11.4 18 13c1 .3 1 1.5 0 1.8-5 1.5-6.3 2.9-7.7 7.3-.3 1-1.6 1-1.9 0C7 17.7 5.8 16.3 1.1 14.8c-1-.3-1-1.5 0-1.8 4.7-1.6 5.9-2.9 7.3-8.2.3-1 1.6-1 1.9 0Z" />
    <path opacity=".6" d="m18.3.4 1.5 3.8 3.8 1.5-3.8 1.5-1.5 3.8-1.5-3.8L13 5.7l3.8-1.5Z" />
  </>),
  material: glyph(blue, <>
    <path opacity=".52" d="M10.5 1.7a3.4 3.4 0 0 1 3 0l7.7 4L12 10.5 2.8 5.7Z" />
    <path opacity=".78" d="m2 7.2 9.1 4.8v10.5l-7.5-4A3 3 0 0 1 2 15.9Z" />
    <path d="M22 7.2 12.9 12v10.5l7.5-4a3 3 0 0 0 1.6-2.6Z" />
  </>),
  categories: glyph(violet, <>
    <rect x="2" y="2.5" width="8.5" height="8.5" rx="2.5" />
    <rect x="13.6" y="2.6" width="8" height="8" rx="2.5" transform="rotate(45 17.6 6.6)" opacity=".55" />
    <rect x="2" y="13.5" width="8.5" height="8.5" rx="2.5" opacity=".55" />
    <rect x="13" y="13.5" width="8.5" height="8.5" rx="2.5" />
  </>),
  unit: glyph(orange, <g transform="rotate(-45 12 12)">
    <rect x=".5" y="6.5" width="23" height="11" rx="2.6" />
    <path stroke="white" strokeWidth="1.5" strokeLinecap="round" d="M5 6.5v4m3.5-4v2M12 6.5v4m3.5-4v2M19 6.5v4" />
  </g>),
  branches: glyph(teal, <>
    <rect x="11" y="8" width="11" height="13" rx="2" opacity=".55" />
    <rect x="2" y="2" width="12" height="19" rx="2.5" />
    <path stroke="white" strokeWidth="1.8" strokeLinecap="round" d="M6 6h.5m3 0h.5M6 10h.5m3 0h.5M17 12h1.5M17 16h1.5" />
    <path fill="white" opacity=".8" d="M6 21v-5a2 2 0 0 1 4 0v5Z" />
  </>),
  departments: solid(UsersThree, indigo),
  stock: glyph(teal, <>
    <path d="M2 6.5 11 2a2.2 2.2 0 0 1 2 0l9 4.5a1.1 1.1 0 0 1 0 2L13 13a2.2 2.2 0 0 1-2 0L2 8.5a1.1 1.1 0 0 1 0-2Z" />
    <path opacity=".72" d="m2 11 9 4.4a2.2 2.2 0 0 0 2 0l9-4.4a1.4 1.4 0 0 1-.1 2.6L13 18a2.2 2.2 0 0 1-2 0l-8.9-4.4A1.4 1.4 0 0 1 2 11Z" />
    <path opacity=".5" d="m2 16 9 4.4a2.2 2.2 0 0 0 2 0l9-4.4a1.4 1.4 0 0 1-.1 2.6L13 23a2.2 2.2 0 0 1-2 0l-8.9-4.4A1.4 1.4 0 0 1 2 16Z" />
  </>),
  tracking: glyph(blue, <>
    <ellipse cx="12" cy="20" rx="9.5" ry="2.8" opacity=".4" />
    <path fillRule="evenodd" d="M12 1a8 8 0 0 0-8 8c0 4.3 5.3 9.1 7.2 10.6a1.3 1.3 0 0 0 1.6 0C14.7 18.1 20 13.3 20 9a8 8 0 0 0-8-8Zm0 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z" />
  </>),
  outgoing: tile(Truck, "from-amber-400 via-orange-500 to-orange-600"),
  receive: tile(QrCode, "from-sky-400 via-blue-500 to-blue-600"),
  install: tile(Wrench, "from-lime-400 via-green-500 to-emerald-600"),
  returns: tile(ArrowUUpLeft, "from-fuchsia-400 via-violet-500 to-violet-600"),
  atk: tile(ClipboardText, "from-teal-300 via-teal-500 to-cyan-700"),
  audit: glyph(indigo, <>
    <path d="M12 1.3c3 1.7 5.6 2.6 8.6 3.1a1.5 1.5 0 0 1 1.2 1.5C21.6 14 19 19 12 22.7 5 19 2.4 14 2.2 5.9a1.5 1.5 0 0 1 1.2-1.5c3-.5 5.6-1.4 8.6-3.1Z" />
    <path fill="white" opacity=".22" d="M12 1.3v21.4C5 19 2.4 14 2.2 5.9a1.5 1.5 0 0 1 1.2-1.5c3-.5 5.6-1.4 8.6-3.1Z" />
    <path stroke="white" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" fill="none" d="m7.8 11.6 2.9 2.9 5.7-6" />
  </>),
  reports: glyph(blue, <>
    <rect x="2" y="11" width="5.4" height="10" rx="1.8" opacity=".55" />
    <rect x="9.3" y="3" width="5.4" height="18" rx="1.8" />
    <rect x="16.6" y="7" width="5.4" height="14" rx="1.8" opacity=".75" />
  </>),
  overview: solid(ChartPieSlice, indigo),
  verification: solid(SealCheck, teal),
  map: solid(MapTrifold, blue),
  inspection: solid(ClipboardText, orange),
  stockReport: solid(ChartBar, blue),
  technicians: solid(UsersThree, indigo),
  transactions: solid(Receipt, teal),
  accessories: solid(Pipe, violet),
  value: solid(Coins, orange),
  log: solid(ClockCounterClockwise, indigo),
  users: solid(UserList, violet),
  settings: solid(GearSix, blue),
};
