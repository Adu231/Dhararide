import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { mockStore } from '../src/services/mockAdapter.ts';
import {
  applyReviewModeration,
  filterRidesByRating,
  getEffectiveModerationStatus,
  getRatingSummary,
  hasSubmittedRating,
} from '../src/utils/rideRatings.ts';
import {
  RideRatingModerationModal,
  RideRatingPanel,
  StarRatingBadge,
} from '../src/components/reviews/RideRatingSection.tsx';
import { RatingsReviewsPage } from '../src/pages/RatingsReviewsPage.tsx';

test('rating summary reflects authentic mockStore rides without inventing ratings', () => {
  const summary = getRatingSummary(mockStore.rides);
  assert.equal(summary.totalRides, mockStore.rides.length);
  assert.equal(summary.ratedCount, 2);
  assert.equal(summary.unratedCount, mockStore.rides.length - 2);
  assert.equal(summary.commentedCount, 1);
  assert.equal(summary.averageRating, 5);
});

test('filterRidesByRating accurately filters rated, unrated, score, and moderation states', () => {
  const ratedOnly = filterRidesByRating(mockStore.rides, {
    ratedFilter: 'rated',
    scoreFilter: 'all',
  });
  assert.deepEqual(
    ratedOnly.map((r) => r.id),
    ['RIDE-9021', 'RIDE-9018']
  );

  const unratedOnly = filterRidesByRating(mockStore.rides, {
    ratedFilter: 'unrated',
    scoreFilter: 'all',
  });
  assert.equal(unratedOnly.length, mockStore.rides.length - 2);
  assert.equal(unratedOnly.every((r) => !hasSubmittedRating(r)), true);

  const fiveStars = filterRidesByRating(mockStore.rides, {
    ratedFilter: 'all',
    scoreFilter: '5',
  });
  assert.equal(fiveStars.length, 2);

  const fourStars = filterRidesByRating(mockStore.rides, {
    ratedFilter: 'all',
    scoreFilter: '4',
  });
  assert.equal(fourStars.length, 0);

  const commentSearch = filterRidesByRating(mockStore.rides, {
    ratedFilter: 'rated',
    scoreFilter: 'all',
    search: 'punctual pickup',
  });
  assert.deepEqual(
    commentSearch.map((r) => r.id),
    ['RIDE-9021']
  );
});

test('review moderation rejects unrated rides and keeps original rating & ride fields immutable', () => {
  const unrated = mockStore.rides.find((r) => !hasSubmittedRating(r))!;
  assert.throws(
    () => applyReviewModeration(unrated, 'flagged', 'No rating present'),
    /submitted customer rating/i
  );

  const rated = mockStore.rides.find((r) => r.id === 'RIDE-9021')!;
  const flagged = mockStore.moderateRideReview(
    'RIDE-9021',
    'flagged',
    'Needs quality team check'
  );

  assert.equal(flagged.reviewModerationStatus, 'flagged');
  assert.equal(flagged.reviewModerationNote, 'Needs quality team check');
  assert.equal(getEffectiveModerationStatus(flagged), 'flagged');

  // Original ride & rating data must remain unchanged
  assert.equal(flagged.ratingGiven, rated.ratingGiven);
  assert.equal(flagged.ratingComment, rated.ratingComment);
  assert.equal(flagged.finalFare, rated.finalFare);
  assert.equal(flagged.pickup.placeName, rated.pickup.placeName);
  assert.equal(flagged.destination.placeName, rated.destination.placeName);

  // Restore to visible cleanly so mockStore returns to default state
  const restored = mockStore.moderateRideReview('RIDE-9021', 'visible', 'Verified ok');
  assert.equal(restored.reviewModerationStatus, 'visible');
});

test('Rating components & moderation modal render cleanly without exposing customer phone numbers', () => {
  const ratedRide = mockStore.rides.find((r) => r.id === 'RIDE-9021')!;
  const unratedRide = mockStore.rides.find((r) => !hasSubmittedRating(r))!;

  const badgeHtml = renderToStaticMarkup(
    React.createElement(StarRatingBadge, { rating: 5 })
  );
  assert.match(badgeHtml, /5\/5/);

  const unratedBadgeHtml = renderToStaticMarkup(
    React.createElement(StarRatingBadge, { rating: undefined })
  );
  assert.match(unratedBadgeHtml, /Unrated/);

  const panelHtml = renderToStaticMarkup(
    React.createElement(RideRatingPanel, {
      ride: ratedRide,
      onModerated: () => {},
    })
  );
  assert.match(panelHtml, /Clean auto and punctual pickup\./);
  assert.match(panelHtml, /Flag Review/);
  assert.match(panelHtml, /Hide Review/);
  assert.equal(panelHtml.includes(ratedRide.customerPhone), false);

  const unratedPanelHtml = renderToStaticMarkup(
    React.createElement(RideRatingPanel, {
      ride: unratedRide,
      onModerated: () => {},
    })
  );
  assert.match(unratedPanelHtml, /No customer rating has been submitted/);

  const modalHtml = renderToStaticMarkup(
    React.createElement(RideRatingModerationModal, {
      ride: ratedRide,
      targetStatus: 'hidden',
      onClose: () => {},
      onConfirmed: () => {},
    })
  );
  assert.match(modalHtml, /Hide Customer Review/);
  assert.match(modalHtml, /Original rating score and review text remain immutable/);
  assert.match(modalHtml, /Confirm Action/);

  const pageInitialHtml = renderToStaticMarkup(
    React.createElement(RatingsReviewsPage)
  );
  assert.match(pageInitialHtml, /Ratings &amp; Reviews/);
  assert.match(pageInitialHtml, /Rated Rides/);
  assert.match(pageInitialHtml, /Unrated Rides/);
});

test('aligned schema keeps PaymentStatus, ComplaintStatus, driverProfilePhoto, and isSuspended separation consistent', () => {
  const completedPaidRide = mockStore.rides.find((r) => r.id === 'RIDE-9021')!;
  assert.equal(completedPaidRide.paymentStatus, 'confirmed');

  const inReviewComplaint = mockStore.complaints.find((c) => c.id === 'CMP-101')!;
  assert.equal(inReviewComplaint.status, 'inReview');

  const drv1 = mockStore.drivers.find((d) => d.id === 'drv_01')!;
  assert.equal(drv1.documents?.driverPhoto?.type, 'driverProfilePhoto');
  assert.equal(drv1.isSuspended, false);

  mockStore.setDriverSuspension('drv_01', true);
  const suspendedDrv = mockStore.drivers.find((d) => d.id === 'drv_01')!;
  assert.equal(suspendedDrv.isSuspended, true);
  assert.equal(suspendedDrv.verificationStatus, 'approved');

  mockStore.setDriverSuspension('drv_01', false);
  const reactivatedDrv = mockStore.drivers.find((d) => d.id === 'drv_01')!;
  assert.equal(reactivatedDrv.isSuspended, false);
  assert.equal(reactivatedDrv.verificationStatus, 'approved');
});

