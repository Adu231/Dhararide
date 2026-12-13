import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Eye, Lock, MapPin, MessageSquareText, Phone, Search, Users, X } from 'lucide-react';
import { RideRatingPanel, StarRatingBadge } from '../components/reviews/RideRatingSection';
import { adminService } from '../services/adminService';
import { RideModel } from '../types/dharride';
import { EmptyState, ErrorState, Pagination, StatusBadge, TableSkeleton } from '../components/ui/CommonUI';
import {
  filterRidesByRating,
  getEffectiveModerationStatus,
  hasSubmittedRating,
  RatedFilter,
  RatingScoreFilter,
} from '../utils/rideRatings';

const PAGE_SIZE = 8;

const formatRideStatusLabel = (status?: string) => {
  switch (status) {
    case 'searching':
      return 'Searching Driver';
    case 'driverAccepted':
      return 'Driver Accepted';
    case 'driverArriving':
      return 'Driver Arriving';
    case 'driverArrived':
      return 'Driver Arrived';
    case 'rideStarted':
      return 'Ride Started';
    case 'rideCompleted':
      return 'Completed';
    case 'cancelled':
      return 'Cancelled';
    default:
      return status || 'Unknown';
  }
};

export const RidesPage: React.FC = () => {
  const [rides, setRides] = useState<RideModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [tab, setTab] = useState<'all' | 'ongoing' | 'completed' | 'cancelled'>('all');
  const [cancelRoleFilter, setCancelRoleFilter] = useState<'all' | 'customer' | 'driver'>('all');
  const [cancelReasonFilter, setCancelReasonFilter] = useState<string>('all');
  const [ratedFilter, setRatedFilter] = useState<RatedFilter>('all');
  const [scoreFilter, setScoreFilter] = useState<RatingScoreFilter>('all');
  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [toDateFilter, setToDateFilter] = useState('');
  const [page, setPage] = useState(1);
  const [selectedRide, setSelectedRide] = useState<RideModel | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await adminService.getRides();
      setRides(data);
    } catch (err) {
      setRides([]);
      setSelectedRide(null);
      setError(err instanceof Error ? err.message : 'Failed to load rides');
    } finally {
      setLoading(false);

    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const uniqueCancelReasons = useMemo(() => {
    const map = new Map<string, string>();
    rides
      .filter((r) => r.status === 'cancelled')
      .forEach((r) => {
        const reasonText = r.cancellationReason || r.cancelReason;
        if (reasonText) {
          const key = r.cancellationReasonCode || reasonText;
          if (!map.has(key)) map.set(key, reasonText);
        }
      });
    return Array.from(map.entries()).map(([key, label]) => ({ key, label }));
  }, [rides]);

  const filtered = useMemo(() => {
    return rides.filter((r) => {
      const isOngoing = ['searching', 'driverAccepted', 'driverArriving', 'driverArrived', 'rideStarted'].includes(r.status);
      const matchesTab =
        tab === 'all' ||
        (tab === 'ongoing' && isOngoing) ||
        (tab === 'completed' && r.status === 'rideCompleted') ||
        (tab === 'cancelled' && r.status === 'cancelled');

      const matchesCancelRole =
        tab !== 'cancelled' ||
        cancelRoleFilter === 'all' ||
        r.cancelledByRole === cancelRoleFilter;

      const reasonKey =
        r.cancellationReasonCode || r.cancellationReason || r.cancelReason || '';
      const matchesCancelReason =
        tab !== 'cancelled' ||
        cancelReasonFilter === 'all' ||
        reasonKey === cancelReasonFilter;

      const q = search.trim().toLowerCase();
      const matchesSearch =
        !q ||
        r.id.toLowerCase().includes(q) ||
        r.customerName.toLowerCase().includes(q) ||
        (r.driverName && r.driverName.toLowerCase().includes(q)) ||
        (r.autoNumber && r.autoNumber.toLowerCase().includes(q)) ||
        (r.cancelledByName && r.cancelledByName.toLowerCase().includes(q));

      const rawDate = (r.cancelledAt || r.createdAt || '').slice(0, 10);
      const matchesDate =
        tab === 'cancelled'
          ? (!dateFilter || (rawDate && rawDate >= dateFilter)) &&
            (!toDateFilter || (rawDate && rawDate <= toDateFilter))
          : !dateFilter || r.createdAt.startsWith(dateFilter);

      const matchesRating =
        filterRidesByRating([r], { ratedFilter, scoreFilter }).length > 0;

      return (
        matchesTab &&
        matchesCancelRole &&
        matchesCancelReason &&
        matchesSearch &&
        matchesDate &&
        matchesRating
      );
    });
  }, [rides, tab, cancelRoleFilter, cancelReasonFilter, ratedFilter, scoreFilter, search, dateFilter, toDateFilter]);

  const handleRideModerated = (updated: RideModel) => {
    setRides((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    setSelectedRide((prev) => (prev && prev.id === updated.id ? updated : prev));
  };

  const totalPages = Math.ceil(filtered.length / PAGE_SIZE);
  const paginated = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-black text-[#111111]">Ride Management</h1>
        <p className="text-xs text-gray-500">
          Monitor live ongoing rides, completed trips, fares, and cancellation reasons
        </p>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { key: 'all', label: 'All Rides' },
          { key: 'ongoing', label: 'Ongoing' },
          { key: 'completed', label: 'Completed' },
          { key: 'cancelled', label: 'Cancelled' },
        ].map((t) => (
          <button
            key={t.key}
            onClick={() => {
              setTab(t.key as typeof tab);
              setPage(1);
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition ${tab === t.key
              ? 'bg-[#111111] text-[#FFC107]'
              : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-50'
              }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Search & Date Filter */}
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
            placeholder="Search by Ride ID, customer name, driver name, or auto number..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-gray-200 focus:outline-none focus:border-[#111111]"
          />
        </div>
        <input
          type="date"
          value={dateFilter}
          onChange={(e) => {
            setDateFilter(e.target.value);
            setPage(1);
          }}
          title={tab === 'cancelled' ? 'From date' : 'Filter by date'}
          className="px-3 py-2 text-xs rounded-xl border border-gray-200 bg-white"
        />
        <select
          value={ratedFilter}
          onChange={(e) => {
            const next = e.target.value as RatedFilter;
            setRatedFilter(next);
            if (next === 'unrated') setScoreFilter('all');
            setPage(1);
          }}
          aria-label="Filter by rating availability"
          className="px-3 py-2 text-xs rounded-xl border border-gray-200 bg-white"
        >
          <option value="all">All Ratings</option>
          <option value="rated">Rated Only</option>
          <option value="unrated">Unrated Only</option>
        </select>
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
          <option value="all">All Scores</option>
          <option value="5">5 Stars</option>
          <option value="4">4 Stars</option>
          <option value="3">3 Stars</option>
          <option value="2">2 Stars</option>
          <option value="1">1 Star</option>
        </select>
        {tab === 'cancelled' && (
          <>
            <input
              type="date"
              value={toDateFilter}
              onChange={(e) => {
                setToDateFilter(e.target.value);
                setPage(1);
              }}
              title="To date"
              className="px-3 py-2 text-xs rounded-xl border border-gray-200 bg-white"
            />
            <select
              value={cancelRoleFilter}
              onChange={(e) => {
                setCancelRoleFilter(e.target.value as typeof cancelRoleFilter);
                setPage(1);
              }}
              className="px-3 py-2 text-xs rounded-xl border border-gray-200 bg-white"
            >
              <option value="all">All Cancelled Rides</option>
              <option value="customer">Cancelled by Customers</option>
              <option value="driver">Cancelled by Drivers</option>
            </select>
            <select
              value={cancelReasonFilter}
              onChange={(e) => {
                setCancelReasonFilter(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 text-xs rounded-xl border border-gray-200 bg-white max-w-[220px]"
            >
              <option value="all">All Cancellation Reasons</option>
              {uniqueCancelReasons.map((reason) => (
                <option key={reason.key} value={reason.key}>
                  {reason.label}
                </option>
              ))}
            </select>
          </>
        )}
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
          <EmptyState title="No rides found" subtitle="Try adjusting your filters or search query." />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-200 text-[11px] font-bold uppercase text-gray-500">
                    <th className="py-3 px-4">Ride ID</th>
                    <th className="py-3 px-4">Route (Pickup → Drop)</th>
                    <th className="py-3 px-4">Customer</th>
                    <th className="py-3 px-4">Driver</th>
                    <th className="py-3 px-4">Fare</th>
                    <th className="py-3 px-4">Rating</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-xs">
                  {paginated.map((r) => (
                    <tr key={r.id} className="hover:bg-gray-50/70">
                      <td className="py-3 px-4">
                        <div className="font-bold text-[#111111]">{r.id}</div>
                        <div className="text-[11px] text-gray-400">{r.createdAt}</div>
                      </td>
                      <td className="py-3 px-4 max-w-xs">
                        <div className="font-semibold text-[#111111] truncate">{r.pickup.placeName}</div>
                        <div className="text-gray-500 truncate">→ {r.destination.placeName}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold">{r.customerName}</div>
                        <div className="text-[11px] text-gray-500">+91 {r.customerPhone}</div>
                      </td>
                      <td className="py-3 px-4">
                        {r.driverName ? (
                          <>
                            <div className="font-semibold">{r.driverName}</div>
                            <div className="text-[11px] text-gray-500">{r.autoNumber}</div>
                          </>
                        ) : (
                          <span className="text-gray-400">Unassigned</span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-bold text-[#111111]">
                        ₹{r.finalFare ?? r.suggestedFare}
                        <div className="text-[10px] font-normal text-gray-500 uppercase">
                          {r.paymentMethod === 'cash' ? 'Cash' : 'UPI'}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-col items-start gap-1">
                          <StarRatingBadge rating={r.ratingGiven} compact />
                          {hasSubmittedRating(r) &&
                            getEffectiveModerationStatus(r) !== 'visible' && (
                              <StatusBadge
                                status={getEffectiveModerationStatus(r)!}
                              />
                            )}
                          {r.ratingComment && r.ratingComment.trim().length > 0 && (
                            <div
                              className="inline-flex items-center gap-1 text-[10px] text-gray-600 max-w-[150px] truncate"
                              title={r.ratingComment}
                            >
                              <MessageSquareText className="w-3 h-3 shrink-0 text-gray-400" />
                              <span className="truncate">{r.ratingComment}</span>
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <StatusBadge status={r.status} />
                        {r.status === 'cancelled' && r.cancelledByRole && (
                          <div className="mt-1">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                r.cancelledByRole === 'driver'
                                  ? 'bg-blue-50 text-blue-700 border border-blue-200'
                                  : 'bg-amber-50 text-amber-800 border border-amber-200'
                              }`}
                            >
                              {r.cancelledByRole === 'driver' ? 'By Driver' : 'By Customer'}
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          onClick={() => setSelectedRide(r)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-gray-200 font-semibold hover:bg-gray-100"
                        >
                          <Eye className="w-3.5 h-3.5" /> Details
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} totalPages={totalPages} totalItems={filtered.length} onPageChange={setPage} />
          </>
        )}
      </div>

      {/* Ride Detail Modal/Drawer */}
      {selectedRide && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40">
          <div className="w-full max-w-lg bg-white h-full overflow-y-auto p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-gray-100">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-black text-[#111111]">{selectedRide.id}</h2>
                  <StatusBadge status={selectedRide.status} />
                </div>
                <p className="text-xs text-gray-500 mt-0.5">Created: {selectedRide.createdAt}</p>
              </div>
              <button onClick={() => setSelectedRide(null)} className="p-2 rounded-xl hover:bg-gray-100">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 mt-5 text-xs">
              <div className="p-4 rounded-2xl bg-gray-50 border border-gray-100 space-y-3">
                <div className="flex items-start gap-2.5">
                  <MapPin className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-[10px] font-bold uppercase text-gray-400">Pickup Location</div>
                    <div className="font-bold text-[#111111]">{selectedRide.pickup.placeName}</div>
                    <div className="text-gray-500">{selectedRide.pickup.address}</div>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <MapPin className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-[10px] font-bold uppercase text-gray-400">Destination</div>
                    <div className="font-bold text-[#111111]">{selectedRide.destination.placeName}</div>
                    <div className="text-gray-500">{selectedRide.destination.address}</div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="p-3.5 rounded-xl border border-gray-200">
                  <div className="text-gray-500">Customer</div>
                  <div className="font-bold text-[#111111] mt-0.5">{selectedRide.customerName}</div>
                  <div className="text-gray-500">+91 {selectedRide.customerPhone}</div>
                </div>
                <div className="p-3.5 rounded-xl border border-gray-200">
                  <div className="text-gray-500">Assigned Driver</div>
                  <div className="font-bold text-[#111111] mt-0.5">{selectedRide.driverName || 'Unassigned'}</div>
                  <div className="text-gray-500">{selectedRide.autoNumber || '—'}</div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="p-3.5 rounded-xl bg-[#FFF8E1] border border-[#FFC107]/40">
                  <div className="text-gray-600">Agreed Fare</div>
                  <div className="text-base font-black text-[#111111] mt-0.5">
                    ₹{selectedRide.finalFare ?? selectedRide.suggestedFare}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl border border-gray-200">
                  <div className="text-gray-500">Passengers</div>
                  <div className="font-bold text-[#111111] mt-1 flex items-center gap-1">
                    <Users className="w-3.5 h-3.5" /> {selectedRide.passengerCount}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl border border-gray-200">
                  <div className="text-gray-500">Payment</div>
                  <div className="font-bold text-[#111111] mt-1">
                    {selectedRide.paymentMethod === 'cash' ? 'Cash' : 'Online UPI'}
                  </div>
                </div>
              </div>

              <div className="p-3.5 rounded-xl border border-gray-200 space-y-1">
                <div><strong>Created:</strong> {selectedRide.createdAt}</div>
                {selectedRide.acceptedAt && <div><strong>Accepted:</strong> {selectedRide.acceptedAt}</div>}
                {selectedRide.completedAt && <div><strong>Completed:</strong> {selectedRide.completedAt}</div>}
              </div>

              <RideRatingPanel
                ride={selectedRide}
                onModerated={handleRideModerated}
              />

              {selectedRide.status === 'cancelled' && (
                <div className="p-4 rounded-2xl bg-red-50 border border-red-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-red-700 font-extrabold">
                      <AlertTriangle className="w-4 h-4" />
                      <span>Cancellation Details</span>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                        selectedRide.cancelledByRole === 'driver'
                          ? 'bg-blue-50 text-blue-700 border border-blue-200'
                          : 'bg-amber-50 text-amber-800 border border-amber-200'
                      }`}
                    >
                      {selectedRide.cancelledByRole === 'driver'
                        ? 'Cancelled by Driver'
                        : 'Cancelled by Customer'}
                    </span>
                  </div>

                  <div className="space-y-1">
                    <div className="text-[10px] font-bold uppercase text-red-700">
                      Selected Reason
                    </div>
                    <div className="font-bold text-sm text-red-950">
                      {selectedRide.cancellationReason ||
                        selectedRide.cancelReason ||
                        'Not specified'}
                    </div>
                    {selectedRide.cancellationReasonCode && (
                      <div className="text-[11px] font-mono text-red-700">
                        Code: {selectedRide.cancellationReasonCode}
                      </div>
                    )}
                    {selectedRide.cancellationNote && (
                      <div className="mt-1.5 pt-1.5 border-t border-red-200">
                        <span className="text-[10px] font-bold uppercase text-red-700">
                          Additional Explanation (Other):
                        </span>
                        <div className="italic text-red-900 mt-0.5">
                          "{selectedRide.cancellationNote}"
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-red-200">
                    <div>
                      <div className="text-[10px] font-bold uppercase text-red-700">
                        Cancelled By
                      </div>
                      <div className="font-bold text-[#111111]">
                        {selectedRide.cancelledByName ||
                          (selectedRide.cancelledByRole === 'driver'
                            ? selectedRide.driverName
                            : selectedRide.customerName) ||
                          'Unknown'}
                      </div>
                      {(selectedRide.cancelledByPhone ||
                        (selectedRide.cancelledByRole === 'driver'
                          ? selectedRide.driverPhone
                          : selectedRide.customerPhone)) && (
                        <div className="flex items-center gap-1 text-gray-700 mt-0.5">
                          <Phone className="w-3 h-3" />
                          {selectedRide.cancelledByPhone ||
                            (selectedRide.cancelledByRole === 'driver'
                              ? selectedRide.driverPhone
                              : selectedRide.customerPhone)}
                        </div>
                      )}
                      {selectedRide.cancelledByUserId && (
                        <div className="text-[10px] font-mono text-gray-500 mt-0.5">
                          User ID: {selectedRide.cancelledByUserId}
                        </div>
                      )}
                    </div>

                    <div className="space-y-1">
                      <div>
                        <span className="text-red-700 font-semibold">Cancelled At:</span>{' '}
                        <span className="font-bold text-[#111111]">
                          {selectedRide.cancelledAt || selectedRide.createdAt}
                        </span>
                      </div>
                      <div>
                        <span className="text-red-700 font-semibold">Previous Status:</span>{' '}
                        <span className="font-bold text-[#111111]">
                          {formatRideStatusLabel(selectedRide.previousStatusBeforeCancel)}
                        </span>
                      </div>
                      <div>
                        <span className="text-red-700 font-semibold">Final Status:</span>{' '}
                        <span className="font-bold text-red-800">Cancelled</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 pt-2 border-t border-red-200 text-[11px] text-red-800">
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Immutable audit record: original cancellation reason and actor details cannot be silently modified.
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

