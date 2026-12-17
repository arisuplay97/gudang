import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { cn } from "@/lib/utils";

export function ThemeToggle({ className }: { className?: string }) {
  const { resolvedTheme, setTheme } = useTheme();
  const dark = resolvedTheme === "dark";
  const label = dark ? "Aktifkan mode terang" : "Aktifkan mode gelap";
  return (
    <button type="button" title={label} aria-label={label}
      className={cn("size-8 shrink-0 items-center justify-center rounded-lg hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring", className)}
      onClick={() => setTheme(dark ? "light" : "dark")}>
      {dark ? <Sun size={17} className="text-amber-300" /> : <Moon size={16} />}
    </button>
  );
}
