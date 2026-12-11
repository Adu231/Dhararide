import { ReviewModerationStatus, RideModel } from '../types/dharride';

export type RatedFilter = 'all' | 'rated' | 'unrated';
export type RatingScoreFilter = 'all' | '5' | '4' | '3' | '2' | '1';
export type ModerationFilter = 'all' | ReviewModerationStatus;

export interface RatingFilterOptions {
  ratedFilter: RatedFilter;
  scoreFilter: RatingScoreFilter;
  moderationFilter?: ModerationFilter;
  search?: string;
}

export interface RatingSummaryStats {
  totalRides: number;
  ratedCount: number;
  unratedCount: number;
  commentedCount: number;
  visibleCount: number;
  flaggedCount: number;
  hiddenCount: number;
  averageRating: number | null;
}

/**
 * Returns true strictly when a ride carries an authentic customer rating (1-5).
 */
export function hasSubmittedRating(ride: RideModel): boolean {
  return (
    typeof ride.ratingGiven === 'number' &&
    Number.isFinite(ride.ratingGiven) &&
    ride.ratingGiven >= 1 &&
    ride.ratingGiven <= 5
  );
}

/**
 * Effective moderation state for rated rides (defaults to 'visible' when unmoderated).
 * Returns null for unrated rides.
 */
export function getEffectiveModerationStatus(
  ride: RideModel
): ReviewModerationStatus | null {
  if (!hasSubmittedRating(ride)) return null;
  return ride.reviewModerationStatus ?? 'visible';
}

export function formatModerationStatusLabel(
  status: ReviewModerationStatus
): string {
  switch (status) {
    case 'visible':
      return 'Published';
    case 'flagged':
      return 'Flagged';
    case 'hidden':
      return 'Hidden';
  }
}

/**
 * Filters rides by rated/unrated status, exact star score, moderation state, and search text.
 */
export function filterRidesByRating(
  rides: RideModel[],
  options: RatingFilterOptions
): RideModel[] {
  const {
    ratedFilter,
    scoreFilter,
    moderationFilter = 'all',
    search = '',
  } = options;
  const q = search.trim().toLowerCase();

  return rides.filter((ride) => {
    const isRated = hasSubmittedRating(ride);

    if (ratedFilter === 'rated' && !isRated) return false;
    if (ratedFilter === 'unrated' && isRated) return false;

    if (scoreFilter !== 'all') {
      const targetScore = Number(scoreFilter);
      if (!isRated || Math.round(ride.ratingGiven as number) !== targetScore) {
        return false;
      }
    }

    if (moderationFilter !== 'all') {
      const modStatus = getEffectiveModerationStatus(ride);
      if (modStatus !== moderationFilter) return false;
    }

    if (q) {
      const haystack = [
        ride.id,
        ride.driverName || '',
        ride.autoNumber || '',
        ride.customerName,
        ride.ratingComment || '',
        ride.pickup.placeName,
        ride.destination.placeName,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });
}

/**
 * Computes summary counts strictly from actual RideModel records without inventing data.
 */
export function getRatingSummary(rides: RideModel[]): RatingSummaryStats {
  const ratedRides = rides.filter(hasSubmittedRating);
  const ratedCount = ratedRides.length;
  const unratedCount = rides.length - ratedCount;
  const commentedCount = ratedRides.filter(
    (r) => Boolean(r.ratingComment && r.ratingComment.trim().length > 0)
  ).length;

  let visibleCount = 0;
  let flaggedCount = 0;
  let hiddenCount = 0;
  let scoreSum = 0;

  for (const r of ratedRides) {
    scoreSum += r.ratingGiven as number;
    const status = getEffectiveModerationStatus(r);
    if (status === 'visible') visibleCount += 1;
    else if (status === 'flagged') flaggedCount += 1;
    else if (status === 'hidden') hiddenCount += 1;
  }

  return {
    totalRides: rides.length,
    ratedCount,
    unratedCount,
    commentedCount,
    visibleCount,
    flaggedCount,
    hiddenCount,
    averageRating: ratedCount > 0 ? Number((scoreSum / ratedCount).toFixed(2)) : null,
  };
}

/**
 * Applies review moderation metadata while strictly preserving original ride & rating values.
 */
export function applyReviewModeration(
  ride: RideModel,
  nextStatus: ReviewModerationStatus,
  note?: string,
  adminName = 'System Admin',
  moderatedAt = new Date().toISOString().slice(0, 16).replace('T', ' ')
): RideModel {
  if (!hasSubmittedRating(ride)) {
    throw new Error('Only rides with a submitted customer rating can be moderated.');
  }

  const cleanNote = note?.trim();
  return {
    ...ride,
    reviewModerationStatus: nextStatus,
    reviewModerationNote: cleanNote || undefined,
    reviewModeratedAt: moderatedAt,
    reviewModeratedBy: adminName,
  };
}

