export const DEFAULT_H3_RESOLUTION = 8;
export const DEFAULT_SEARCH_RING_SIZE = 2;

const EARTH_RADIUS_KM = 6371.0;

export function isValidCoordinate(lat: number, lon: number): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return false;
  }
  return lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
}

export function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

/**
 * Resolution-8 hexagonal cell mapper matching `lib/core/services/h3_service.dart`
 * so mobile location updates and backend H3 cells partition cleanly without
 * native C++ bindings or paid map APIs.
 */
export function geoToCell(
  lat: number,
  lon: number,
  resolution = DEFAULT_H3_RESOLUTION,
): string | null {
  if (!isValidCoordinate(lat, lon)) {
    return null;
  }

  const spacing = 0.0041 * Math.pow(3, (8 - resolution) / 2);
  const y = Math.round(lat / (spacing * 1.5));
  const xOffset = y % 2 !== 0 ? (spacing * Math.sqrt(3)) / 2 : 0.0;
  const x = Math.round((lon - xOffset) / (spacing * Math.sqrt(3)));

  const unsignedX = (x + 100000) & 0xffffff;
  const unsignedY = (y + 100000) & 0xffffff;

  return `8${resolution.toString(16)}${unsignedX.toString(16).padStart(6, '0')}${unsignedY
    .toString(16)
    .padStart(6, '0')}`;
}

export function getGridDisk(
  cellIndex: string,
  ringSize = DEFAULT_SEARCH_RING_SIZE,
): string[] {
  const results = new Set<string>([cellIndex]);
  if (cellIndex.length < 14) {
    return Array.from(results);
  }

  const resChar = cellIndex.slice(1, 2);
  const xVal = Number.parseInt(cellIndex.slice(2, 8), 16);
  const yVal = Number.parseInt(cellIndex.slice(8, 14), 16);
  if (!Number.isFinite(xVal) || !Number.isFinite(yVal)) {
    return Array.from(results);
  }

  for (let dx = -ringSize; dx <= ringSize; dx++) {
    for (let dy = -ringSize; dy <= ringSize; dy++) {
      if (Math.abs(dx) + Math.abs(dy) <= ringSize * 2) {
        const nx = (xVal + dx) & 0xffffff;
        const ny = (yVal + dy) & 0xffffff;
        results.add(
          `8${resChar}${nx.toString(16).padStart(6, '0')}${ny
            .toString(16)
            .padStart(6, '0')}`,
        );
      }
    }
  }

  return Array.from(results);
}

