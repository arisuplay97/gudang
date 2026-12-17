import { useState } from "react";
import { Circle, MapContainer, TileLayer } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { AlertTriangle, MapPin, Navigation } from "lucide-react";
import { Button } from "@/components/ui/button";
import { evidenceLocation } from "@/lib/evidence-location";

export interface FieldLocation {
  latitude: string | null;
  longitude: string | null;
  gpsAccuracy: string | null;
  locationNote: string | null;
  detectedDistrict: string | null;
  targetDistrict: string | null;
  isCrossDistrict: boolean;
  locationMismatch: boolean;
  locationDeviationMeters: string | null;
}

export function EvidenceMap({ evidence }: { evidence: FieldLocation }) {
  const [tileError, setTileError] = useState(false);
  const point = evidenceLocation(evidence.latitude, evidence.longitude);
  const accuracy = Number(evidence.gpsAccuracy);
  const hasAccuracy = Number.isFinite(accuracy) && accuracy > 0;
  const deviation = parseFloat(evidence.locationDeviationMeters ?? "");
  return (
    <section className="space-y-3 rounded-2xl bg-card p-4 shadow-[var(--surface-shadow)]" aria-label="Lokasi pemasangan">
      <div>
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <MapPin className="size-4 text-primary" /> Lokasi pemasangan
        </h3>
        {(evidence.locationNote || (point && evidence.detectedDistrict)) && (
          <p className="mt-1 text-[13px] text-muted-foreground">
            {[evidence.locationNote, point && evidence.detectedDistrict].filter(Boolean).join(" · ")}
          </p>
        )}
      </div>
      {point ? (
        <>
          <div className="relative isolate h-40 overflow-hidden rounded-xl bg-muted md:h-48">
            <MapContainer key={point.label} center={point.center} zoom={17} className="h-full w-full"
              dragging={false} zoomControl={false} scrollWheelZoom={false} touchZoom={false}
              doubleClickZoom={false} keyboard={false} boxZoom={false}>
              <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                eventHandlers={{ tileerror: () => setTileError(true) }} />
              {hasAccuracy && (
                <Circle center={point.center} radius={accuracy} interactive={false}
                  pathOptions={{ color: "#2563eb", weight: 1, opacity: 0.5, fillOpacity: 0.1 }} />
              )}
            </MapContainer>
            <a className="absolute left-1/2 top-1/2 z-[1001] grid size-12 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full"
              href={point.pin} target="_blank" rel="noopener noreferrer"
              aria-label="Lihat titik pemasangan di Google Maps" title="Lihat titik di Google Maps">
              <span className="size-4 rounded-full border-[3px] border-white bg-blue-600 shadow-[0_0_0_8px_#2563eb33,0_2px_7px_#142b5899]" />
            </a>
          </div>
          {tileError && <p className="text-xs text-muted-foreground">Peta tidak termuat lengkap. Koordinat tetap bisa dibuka di Google Maps.</p>}
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span className="font-mono text-foreground">{point.label}</span>
            <span>{hasAccuracy ? `Akurasi ±${accuracy.toLocaleString("id-ID")} m` : "Akurasi tidak tercatat"}</span>
          </div>
          <Button asChild className="min-h-11 w-full whitespace-normal text-center text-[13px]">
            <a href={point.directions} target="_blank" rel="noopener noreferrer">
              <Navigation /> Petunjuk arah di Google Maps
            </a>
          </Button>
        </>
      ) : (
        <p role="status" className="text-sm text-amber-700 dark:text-amber-400">
          Koordinat GPS bukti tidak tersedia atau tidak valid. Rute tidak dapat ditampilkan.
        </p>
      )}
      {point && (evidence.isCrossDistrict || evidence.locationMismatch) && (
        <div className="flex gap-2 rounded-xl bg-amber-500/10 p-3 text-[13px] text-amber-800 dark:text-amber-300">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <div>
            {evidence.isCrossDistrict && <p>Lokasi di luar wilayah {evidence.targetDistrict || "cabang"}. Periksa kembali sebelum menyetujui.</p>}
            {evidence.locationMismatch && <p>{Number.isFinite(deviation)
              ? `Jarak dari titik rencana: ${deviation.toLocaleString("id-ID")} m.`
              : "Lokasi berbeda dari titik rencana."}</p>}
          </div>
        </div>
      )}
    </section>
  );
}
