import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import L from "leaflet";
import { MapContainer, Marker, Popup, TileLayer, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { MapPin, RefreshCw } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { evidenceLocation } from "@/lib/evidence-location";
import { CATEGORY_CONFIG, getAccessoryCategory, groupByLocation, markerColor, markerUnits, type AccessoryCategory } from "@/lib/gis-categories";
import { Button } from "./ui/button";

interface Feature {
  geometry: { coordinates: [number, number] } | null;
  properties: {
    allocationId: number;
    evidenceUuid: string;
    branchId: number;
    branchName: string;
    referenceNo: string;
    itemName: string;
    itemCode: string;
    categoryName: string | null;
    quantity: number;
    status: "TERVERIFIKASI" | "PENDING";
  };
}

type Point = Feature["properties"] & {
  location: NonNullable<ReturnType<typeof evidenceLocation>>;
  category: AccessoryCategory;
};

function FitPoints({ groups }: { groups: Point[][] }) {
  const map = useMap();
  useEffect(() => {
    const fit = () => {
      map.invalidateSize();
      map.fitBounds(groups.map(([point]) => point.location.center), {
        padding: [30, 30], maxZoom: 16, animate: false,
      });
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map, groups]);
  return null;
}

function icon(points: Point[], units: number) {
  const color = markerColor(points.map(point => point.category));
  const pending = points.some(point => point.status === "PENDING");
  const badge = units > 1
    ? `<span class="absolute left-[19px] top-0 rounded-full bg-slate-800 px-1 text-[10px] leading-[14px] text-white">${units}</span>` : "";
  return L.divIcon({
    className: "tracking-marker",
    iconSize: [30, 30], iconAnchor: [15, 15], popupAnchor: [0, -7],
    html: `<span style="position:absolute;inset:50% auto auto 50%;transform:translate(-50%,-50%);width:9px;height:9px;border-radius:50%;background:${color};box-shadow:0 0 0 1.5px white,0 1px 4px #13213365;${pending ? "outline:1.5px dashed #935707;outline-offset:3px" : ""}"></span>${badge}`,
  });
}

export function TrackingMap({ allocationIds }: { allocationIds?: number[] }) {
  const { user } = useAuth();
  const [tileError, setTileError] = useState(false);
  const view = user?.role === "CABANG" || user?.role === "ADMIN" ? "branch" : "map";
  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: ["gis-material-locations", user?.id, user?.branchId, view],
    queryFn: ({ signal }) => apiFetch<{ features: Feature[] }>(`/api/gis/material-locations?view=${view}`, { signal }),
    enabled: !!user && user.role !== "GUDANG",
    refetchOnMount: "always",
  });
  const { groups, categories, count, pending, totalUnits } = useMemo(() => {
    const allowed = allocationIds && new Set(allocationIds);
    const points: Point[] = [];
    const categories = new Set<AccessoryCategory>();
    let count = 0, pending = 0, totalUnits = 0;
    for (const { properties: row, geometry } of data?.features ?? []) {
      if (allowed && !allowed.has(row.allocationId)) continue;
      if (user?.role === "CABANG" && row.branchId !== user.branchId) continue;
      const [lng, lat] = geometry?.coordinates ?? [];
      const location = evidenceLocation(lat, lng);
      if (!location || !Number.isSafeInteger(row.quantity) || row.quantity < 1) continue;
      const category = getAccessoryCategory(row.categoryName, row.itemName);
      points.push({ ...row, location, category });
      categories.add(category);
      count++;
      totalUnits += row.quantity;
      if (row.status === "PENDING") pending++;
    }
    return { groups: groupByLocation(points, point => point.location.center), categories: [...categories], count, pending, totalUnits };
  }, [data, allocationIds, user?.branchId, user?.role]);
  return (
    <section className="overflow-hidden rounded-xl border bg-card" aria-label="Peta titik pemasangan">
      <div className="flex items-center gap-2 px-3 py-2 text-xs">
        <MapPin className="size-4 text-primary" />
        <span className="flex-1 font-medium">
          {totalUnits} unit · {groups.length} lokasi · {count - pending} bukti terverifikasi{pending > 0 && ` · ${pending} menunggu SPI`}
        </span>
        <Button variant="outline" size="sm" disabled={isFetching} onClick={() => refetch()}>
          <RefreshCw className={isFetching ? "animate-spin" : ""} /> Segarkan
        </Button>
      </div>
      {!count && <p role="status" className="p-5 text-center text-sm text-muted-foreground">
        {isFetching ? "Memuat titik…" : isError ? "Titik gagal dimuat. Coba segarkan peta." : "Belum ada titik pemasangan dengan GPS yang dapat ditampilkan."}
      </p>}
      {count > 0 && (
        <>
          <div className="relative isolate h-[min(50dvh,500px)] min-h-64">
            <MapContainer className="h-full w-full" center={groups[0][0].location.center} zoom={15}>
              <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                eventHandlers={{ tileerror: () => setTileError(true) }} />
              <FitPoints groups={groups} />
              {groups.map(points => {
                const { location } = points[0];
                const units = markerUnits(points);
                return (
                  <Marker key={location.center.join(",")} position={location.center} icon={icon(points, units)}
                    title={`${units} unit · ${points.map(row => row.itemName).join(", ")}`}>
                    <Popup maxWidth={232} maxHeight={224}>
                      <div className="space-y-2 text-xs leading-relaxed">
                        {points.map(row => (
                          <div key={row.evidenceUuid}>
                            <strong><span className="mr-1.5 inline-block size-2 rounded-full" style={{ background: CATEGORY_CONFIG[row.category].color }} />
                              {row.itemName} · {row.quantity} unit</strong>
                            <div>{row.referenceNo} · Titik #{row.allocationId}</div>
                            <div>{row.branchName} · {row.status === "PENDING" ? "Menunggu SPI" : "Terverifikasi"}</div>
                          </div>
                        ))}
                        <a className="block" href={location.directions} target="_blank" rel="noopener noreferrer">
                          {location.label} · Petunjuk arah
                        </a>
                      </div>
                    </Popup>
                  </Marker>
                );
              })}
            </MapContainer>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-2 p-3 text-xs text-muted-foreground" aria-label="Legenda peta">
            {categories.map(category => (
              <span className="inline-flex items-center gap-2" key={category}>
                <span className="size-[9px] rounded-full" style={{ background: CATEGORY_CONFIG[category].color }} />
                {CATEGORY_CONFIG[category].shortLabel}
              </span>
            ))}
            {pending > 0 && <span className="inline-flex items-center gap-2">
              <span className="size-[9px] rounded-full border border-dashed border-amber-600" /> Menunggu SPI
            </span>}
            {groups.some(group => markerUnits(group) > 1) && <span className="inline-flex items-center gap-2">
              <span className="rounded-full bg-slate-800 px-1 text-[10px] leading-[14px] text-white">2</span> Jumlah unit
            </span>}
          </div>
          {(tileError || isError) && <p role="status" className="px-3 pb-3 text-xs text-muted-foreground">
            {isError ? "Pembaruan gagal. Data sebelumnya masih ditampilkan." : "Peta dasar tidak termuat lengkap. Periksa koneksi internet."}
          </p>}
        </>
      )}
    </section>
  );
}
