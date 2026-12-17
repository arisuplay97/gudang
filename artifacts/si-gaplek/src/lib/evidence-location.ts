type Coordinate = string | number | null | undefined;

function coordinate(value: Coordinate) {
  if (typeof value === "number") return value;
  return typeof value === "string" && /^[+-]?\d+(?:\.\d+)?$/.test(value.trim())
    ? Number(value) : NaN;
}

export function evidenceLocation(latitude: Coordinate, longitude: Coordinate) {
  const lat = coordinate(latitude);
  const lng = coordinate(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (!lat && !lng)) {
    return null;
  }

  const destination = encodeURIComponent(`${lat},${lng}`);
  return {
    center: [lat, lng] as [number, number],
    label: `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
    pin: `https://www.google.com/maps/search/?api=1&query=${destination}`,
    directions: `https://www.google.com/maps/dir/?api=1&destination=${destination}`,
  };
}
