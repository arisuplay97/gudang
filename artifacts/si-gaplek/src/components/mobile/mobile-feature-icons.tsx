import {
  ArrowUUpLeft,
  Barcode,
  Headset,
  MapTrifold,
  Path,
  Stack,
  Tray,
  UsersThree,
  Wrench,
  type Icon,
} from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

/**
 * Ikon fitur mobile: satu gaya garis dalam lingkaran netral.
 * Nama ekspor dipertahankan supaya halaman yang memakainya tidak berubah.
 */
function make(IconCmp: Icon) {
  return function FeatureIcon({ className = "w-10 h-10" }: { className?: string }) {
    return (
      <span className={cn("grid place-items-center rounded-full bg-muted text-foreground", className)}>
        <IconCmp weight="regular" className="h-[52%] w-[52%]" />
      </span>
    );
  };
}

export const IconTerimaBarang = make(Tray);
export const IconCekStok = make(Stack);
export const IconCatatPasang = make(Wrench);
export const IconScanBarcode = make(Barcode);
export const IconLacakKiriman = make(Path);
export const IconReturMaterial = make(ArrowUUpLeft);
export const IconTimTeknisi = make(UsersThree);
export const IconPetaGis = make(MapTrifold);
export const IconBantuanCS = make(Headset);
