import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  Flag,
  MapPin,
  MessageSquareText,
  RefreshCw,
  Search,
  Star,
  X,
} from 'lucide-react';
import {
  RideRatingModerationModal,
  RideRatingPanel,
  StarRatingBadge,
} from '../components/reviews/RideRatingSection';
import {
  EmptyState,
  ErrorState,
  Pagination,
  StatusBadge,
  TableSkeleton,
} from '../components/ui/CommonUI';
import { adminService } from '../services/adminService';
import { ReviewModerationStatus, RideModel } from '../types/dharride';
import {
  filterRidesByRating,
  getEffectiveModerationStatus,
  getRatingSummary,
  hasSubmittedRating,
  ModerationFilter,
  RatedFilter,
  RatingScoreFilter,
} from '../utils/rideRatings';

const PAGE_SIZE = 8;

export const RatingsReviewsPage: React.FC = () => {
  const [rides, setRides] = useState<RideModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [ratedFilter, setRatedFilter] = useState<RatedFilter>('rated');
  const [scoreFilter, setScoreFilter] = useState<RatingScoreFilter>('all');
  const [moderationFilter, setModerationFilter] =
    useState<ModerationFilter>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [selectedRide, setSelectedRide] = useState<RideModel | null>(null);
  const [quickModeration, setQuickModeration] = useState<{
    ride: RideModel;
    target: ReviewModerationStatus;
  } | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await adminService.getRides();
      setRides(data);
    } catch (err) {
      setRides([]);
      setSelectedRide(null);
      setQuickModeration(null);
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to load ratings and reviews.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const summary = useMemo(() => getRatingSummary(rides), [rides]);

  const filtered = useMemo(
    () =>
      filterRidesByRating(rides, {
        ratedFilter,
        scoreFilter,
        moderationFilter: ratedFilter === 'unrated' ? 'all' : moderationFilter,
        search,
      }),
    [rides, ratedFilter, scoreFilter, moderationFilter, search]
  );

  const totalPages = Math.ceil(filtered.length / PAGE_SIZE);
  const paginated = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const handleRideModerated = (updated: RideModel) => {
    setRides((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    setSelectedRide((prev) => (prev && prev.id === updated.id ? updated : prev));
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-[#111111]">
            Ratings &amp; Reviews
          </h1>
          <p className="text-xs text-gray-500">
            Review submitted customer trip ratings, comments, and moderation status
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-gray-200 bg-white text-xs font-bold text-[#111111] hover:bg-gray-50 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-gray-200">
          <div className="flex items-center justify-between text-xs font-semibold text-gray-500">
            <span>Rated Rides</span>
            <Star className="w-4 h-4 fill-[#FFC107] text-[#111111]" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-[#111111]">
              {summary.ratedCount}
            </span>
            <span className="text-xs font-semibold text-gray-500">
              {summary.averageRating !== null
                ? `• Avg ${summary.averageRating} ★`
                : '• No ratings yet'}
            </span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-gray-200">
          <div className="flex items-center justify-between text-xs font-semibold text-gray-500">
            <span>Unrated Rides</span>
            <Eye className="w-4 h-4 text-gray-400" />
          </div>
          <div className="mt-2 text-2xl font-black text-[#111111]">
            {summary.unratedCount}
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-gray-200">
          <div className="flex items-center justify-between text-xs font-semibold text-gray-500">
            <span>Written Reviews</span>
            <MessageSquareText className="w-4 h-4 text-blue-600" />
          </div>
          <div className="mt-2 text-2xl font-black text-[#111111]">
            {summary.commentedCount}
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-gray-200">
          <div className="flex items-center justify-between text-xs font-semibold text-gray-500">
            <span>Flagged / Hidden</span>
            <Flag className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-2 text-2xl font-black text-[#111111]">
            {summary.flaggedCount + summary.hiddenCount}
          </div>
        </div>
      </div>

      {/* Rated / Unrated Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { key: 'rated', label: `Rated Rides (${summary.ratedCount})` },
          { key: 'unrated', label: `Unrated Rides (${summary.unratedCount})` },
          { key: 'all', label: `All Rides (${summary.totalRides})` },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => {
              setRatedFilter(tab.key as RatedFilter);
              if (tab.key === 'unrated') {
                setScoreFilter('all');
                setModerationFilter('all');
              }
              setPage(1);
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition ${
              ratedFilter === tab.key
                ? 'bg-[#111111] text-[#FFC107]'
                : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-50'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Filters & Search */}
      <div className="bg-white p-4 rounded-2xl border border-gray-200 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search by Ride ID, driver, customer name, or review comment..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-gray-200 focus:outline-none focus:border-[#111111]"
          />
        </div>

        <select
          value={scoreFilter}
          disabled={ratedFilter === 'unrated'}
          onChange={(e) => {
            setScoreFilter(e.target.value as RatingScoreFilter);
            setPage(1);
          }}
          aria-label="Filter by rating score"
          className="px-3 py-2 text-xs rounded-xl border border-gray-200 bg-white disabled:opacity-50"
        >
          <option value="all">All Star Scores</option>
          <option value="5">5 Stars</option>
          <option value="4">4 Stars</option>
          <option value="3">3 Stars</option>
          <option value="2">2 Stars</option>
          <option value="1">1 Star</option>
        </select>

        <select
          value={moderationFilter}
          disabled={ratedFilter === 'unrated'}
          onChange={(e) => {
            setModerationFilter(e.target.value as ModerationFilter);
            setPage(1);
          }}
          aria-label="Filter by moderation status"
          className="px-3 py-2 text-xs rounded-xl border border-gray-200 bg-white disabled:opacity-50"
        >
          <option value="all">All Moderation Statuses</option>
          <option value="visible">Published</option>
          <option value="flagged">Flagged</option>
          <option value="hidden">Hidden</option>
        </select>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
        {loading ? (
          <TableSkeleton />
        ) : error ? (
          <div className="p-4">
            <ErrorState message={error} onRetry={loadData} />
          </div>
        ) : paginated.length === 0 ? (
          <EmptyState
            title="No ratings or reviews match these filters"
            subtitle="Only genuine RideModel rating records are shown here. Adjust filters or search query."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-200 text-[11px] font-bold uppercase text-gray-500">
                    <th className="py-3 px-4">Ride ID</th>
                    <th className="py-3 px-4">Driver &amp; Route</th>
                    <th className="py-3 px-4">Reviewer</th>
                    <th className="py-3 px-4">Rating</th>
                    <th className="py-3 px-4">Review Comment</th>
                    <th className="py-3 px-4">Moderation</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-xs">
                  {paginated.map((r) => {
                    const isRated = hasSubmittedRating(r);
                    const modStatus = getEffectiveModerationStatus(r);
                    return (
                      <tr key={r.id} className="hover:bg-gray-50/70">
                        <td className="py-3 px-4">
                          <div className="font-bold text-[#111111]">{r.id}</div>
                          <div className="text-[11px] text-gray-400">
                            {r.completedAt || r.createdAt}
                          </div>
                        </td>
                        <td className="py-3 px-4 max-w-[230px]">
                          <div className="font-semibold text-[#111111]">
                            {r.driverName || 'Unassigned'}{' '}
                            {r.autoNumber ? (
                              <span className="text-[11px] font-normal text-gray-500">
                                ({r.autoNumber})
                              </span>
                            ) : null}
                          </div>
                          <div className="text-[11px] text-gray-500 truncate">
                            {r.pickup.placeName} → {r.destination.placeName}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          {/* Display name only to avoid unnecessarily exposing customer phone numbers */}
                          <div className="font-semibold text-[#111111]">
                            {r.customerName}
                          </div>
                          <div className="text-[10px] text-gray-400">
                            {r.status === 'rideCompleted' ? 'Completed Ride' : 'Ride Record'}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <StarRatingBadge rating={r.ratingGiven} />
                        </td>
                        <td className="py-3 px-4 max-w-xs">
                          {isRated ? (
                            r.ratingComment && r.ratingComment.trim().length > 0 ? (
                              <span className="text-[#111111] line-clamp-2">
                                &ldquo;{r.ratingComment}&rdquo;
                              </span>
                            ) : (
                              <span className="text-gray-400 italic">
                                No written comment
                              </span>
                            )
                          ) : (
                            <span className="text-gray-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          {modStatus ? (
                            <StatusBadge status={modStatus} />
                          ) : (
                            <span className="text-gray-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {isRated && modStatus !== 'flagged' && (
                              <button
                                type="button"
                                title="Flag review"
                                onClick={() =>
                                  setQuickModeration({
                                    ride: r,
                                    target: 'flagged',
                                  })
                                }
                                className="p-1.5 rounded-lg border border-amber-200 text-amber-800 hover:bg-amber-50"
                              >
                                <Flag className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {isRated && modStatus === 'flagged' && (
                              <button
                                type="button"
                                title="Restore published status"
                                onClick={() =>
                                  setQuickModeration({
                                    ride: r,
                                    target: 'visible',
                                  })
                                }
                                className="p-1.5 rounded-lg border border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setSelectedRide(r)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-gray-200 font-semibold hover:bg-gray-100"
                            >
                              <Eye className="w-3.5 h-3.5" /> Inspect
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination
              page={page}
              totalPages={totalPages}
              totalItems={filtered.length}
              onPageChange={setPage}
            />
          </>
        )}
      </div>

      {/* Review & Ride Detail Drawer */}
      {selectedRide && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40">
          <div className="w-full max-w-lg bg-white h-full overflow-y-auto p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-gray-100">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-black text-[#111111]">
                    {selectedRide.id}
                  </h2>
                  <StatusBadge status={selectedRide.status} />
                </div>
                <p className="text-xs text-gray-500 mt-0.5">
                  Created: {selectedRide.createdAt}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRide(null)}
                className="p-2 rounded-xl hover:bg-gray-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 mt-5 text-xs">
              <RideRatingPanel
                ride={selectedRide}
                onModerated={handleRideModerated}
              />

              <div className="p-4 rounded-2xl bg-gray-50 border border-gray-100 space-y-3">
                <div className="flex items-start gap-2.5">
                  <MapPin className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-[10px] font-bold uppercase text-gray-400">
                      Pickup Location
                    </div>
                    <div className="font-bold text-[#111111]">
                      {selectedRide.pickup.placeName}
                    </div>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <MapPin className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-[10px] font-bold uppercase text-gray-400">
                      Destination
                    </div>
                    <div className="font-bold text-[#111111]">
                      {selectedRide.destination.placeName}
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="p-3.5 rounded-xl border border-gray-200">
                  <div className="text-gray-500">Customer</div>
                  <div className="font-bold text-[#111111] mt-0.5">
                    {selectedRide.customerName}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl border border-gray-200">
                  <div className="text-gray-500">Assigned Driver</div>
                  <div className="font-bold text-[#111111] mt-0.5">
                    {selectedRide.driverName || 'Unassigned'}
                  </div>
                  <div className="text-gray-500">
                    {selectedRide.autoNumber || '—'}
                  </div>
                </div>
              </div>

              <div className="p-3.5 rounded-xl border border-gray-200 flex items-center justify-between">
                <div>
                  <div className="text-gray-500">Agreed Fare</div>
                  <div className="font-black text-base text-[#111111]">
                    ₹{selectedRide.finalFare ?? selectedRide.suggestedFare}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-gray-500">Payment</div>
                  <div className="font-bold text-[#111111]">
                    {selectedRide.paymentMethod === 'cash' ? 'Cash' : 'Online UPI'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Quick Moderation Dialog */}
      {quickModeration && (
        <RideRatingModerationModal
          ride={quickModeration.ride}
          targetStatus={quickModeration.target}
          onClose={() => setQuickModeration(null)}
          onConfirmed={(updated) => {
            setQuickModeration(null);
            handleRideModerated(updated);
          }}
        />
      )}
    </div>
  );
};

