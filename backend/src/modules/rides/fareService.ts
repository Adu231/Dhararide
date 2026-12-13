export interface FareBreakdownDto {
  distanceKm: number;
  baseFare: number;
  baseDistanceKm: number;
  billableDistanceKm: number;
  distanceFare: number;
  ratePerKm: number;
  platformFee: number;
  rawTotalFare: number;
  totalFare: number;
  cashRoundedFare: number;
}

export const DHARRIDE_BASE_FARE_INR = 20;
export const DHARRIDE_BASE_DISTANCE_KM = 1.5;
export const DHARRIDE_RATE_PER_KM_INR = 12;
export const DHARRIDE_PLATFORM_FEE_INR = 0;

/**
 * Mirrors Flutter `FareCalculationService` strictly on the backend:
 * - Base fare: ₹20 covering the first 1.5 km
 * - Incremental distance beyond 1.5 km: ₹12/km
 * - Platform commission: 0% (₹0)
 * - Cash-friendly ₹5 rounding, minimum ₹20
 */
export function calculateServerFare(distanceKm: number): FareBreakdownDto {
  const safeDistance =
    Number.isFinite(distanceKm) && distanceKm > 0
      ? Number(distanceKm.toFixed(3))
      : 0;

  const billableKm =
    safeDistance > DHARRIDE_BASE_DISTANCE_KM
      ? safeDistance - DHARRIDE_BASE_DISTANCE_KM
      : 0;

  const distanceFare = Number((billableKm * DHARRIDE_RATE_PER_KM_INR).toFixed(2));
  const rawTotalFare = Number((DHARRIDE_BASE_FARE_INR + distanceFare).toFixed(2));
  const totalFare = Math.max(DHARRIDE_BASE_FARE_INR, Math.round(rawTotalFare));
  const cashRoundedFare = Math.max(
    DHARRIDE_BASE_FARE_INR,
    Math.round(rawTotalFare / 5) * 5,
  );

  return {
    distanceKm: safeDistance,
    baseFare: DHARRIDE_BASE_FARE_INR,
    baseDistanceKm: DHARRIDE_BASE_DISTANCE_KM,
    billableDistanceKm: Number(billableKm.toFixed(2)),
    distanceFare,
    ratePerKm: DHARRIDE_RATE_PER_KM_INR,
    platformFee: DHARRIDE_PLATFORM_FEE_INR,
    rawTotalFare,
    totalFare,
    cashRoundedFare,
  };
}

