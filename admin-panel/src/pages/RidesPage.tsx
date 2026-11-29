import React, { useEffect, useMemo, useState } from 'react';
import { Eye, MapPin, Search, Users, X } from 'lucide-react';
import { adminService } from '../services/adminService';
import { RideModel } from '../types/dharride';
import { EmptyState, ErrorState, Pagination, StatusBadge, TableSkeleton } from '../components/ui/CommonUI';

const PAGE_SIZE = 8;

export const RidesPage: React.FC = () => {
  const [rides, setRides] = useState<RideModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [tab, setTab] = useState<'all' | 'ongoing' | 'completed' | 'cancelled'>('all');
  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [page, setPage] = useState(1);
  const [selectedRide, setSelectedRide] = useState<RideModel | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await adminService.getRides();
      setRides(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load rides');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const filtered = useMemo(() => {
    return rides.filter((r) => {
      const isOngoing = ['searching', 'driverAccepted', 'driverArriving', 'driverArrived', 'rideStarted'].includes(r.status);
      const matchesTab =
        tab === 'all' ||
        (tab === 'ongoing' && isOngoing) ||
        (tab === 'completed' && r.status === 'rideCompleted') ||
        (tab === 'cancelled' && r.status === 'cancelled');

      const q = search.trim().toLowerCase();
      const matchesSearch =
        !q ||
        r.id.toLowerCase().includes(q) ||
        r.customerName.toLowerCase().includes(q) ||
        (r.driverName && r.driverName.toLowerCase().includes(q)) ||
        (r.autoNumber && r.autoNumber.toLowerCase().includes(q));

      const matchesDate = !dateFilter || r.createdAt.startsWith(dateFilter);
      return matchesTab && matchesSearch && matchesDate;
    });
  }, [rides, tab, search, dateFilter]);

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
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition ${
              tab === t.key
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
          className="px-3 py-2 text-xs rounded-xl border border-gray-200 bg-white"
        />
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
                        <StatusBadge status={r.status} />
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
                {selectedRide.cancelReason && (
                  <div className="text-red-700 pt-1"><strong>Cancellation Reason:</strong> {selectedRide.cancelReason}</div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

