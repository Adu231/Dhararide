import {
  cellToLatLng,
  getResolution,
  gridDisk,
  isValidCell,
  latLngToCell,
} from 'h3-js';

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
 * Standard Uber H3 geospatial indexing (via `h3-js`) at Resolution 8
 * for accurate icosahedral hexagon discovery and k-ring expansion without
 * paid map APIs.
 */
export function geoToCell(
  lat: number,
  lon: number,
  resolution = DEFAULT_H3_RESOLUTION,
): string | null {
  if (!isValidCoordinate(lat, lon)) {
    return null;
  }
  const safeRes = Math.min(Math.max(0, Math.floor(resolution)), 15);
  try {
    return latLngToCell(lat, lon, safeRes);
  } catch {
    return null;
  }
}

export function getGridDisk(
  cellIndex: string,
  ringSize = DEFAULT_SEARCH_RING_SIZE,
): string[] {
  if (!cellIndex || !isValidCell(cellIndex)) {
    return [];
  }
  const boundedRing = Math.min(Math.max(0, Math.floor(ringSize)), 10);
  try {
    return gridDisk(cellIndex, boundedRing);
  } catch {
    return [cellIndex];
  }
}

export function isValidH3Index(cellIndex: string): boolean {
  return Boolean(cellIndex && isValidCell(cellIndex));
}

export function getH3Resolution(cellIndex: string): number {
  return getResolution(cellIndex);
}

export function getH3CellCenter(cellIndex: string): [number, number] | null {
  if (!isValidH3Index(cellIndex)) {
    return null;
  }
  const [lat, lng] = cellToLatLng(cellIndex);
  return [lat, lng];
}
