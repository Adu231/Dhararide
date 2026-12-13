import React, { useEffect, useMemo, useState } from 'react';
import { Eye, Search, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { adminService } from '../services/adminService';
import { RideModel, UserModel } from '../types/dharride';
import { EmptyState, ErrorState, Pagination, StatusBadge, TableSkeleton } from '../components/ui/CommonUI';

const PAGE_SIZE = 8;

export const CustomersPage: React.FC = () => {
  const [customers, setCustomers] = useState<UserModel[]>([]);
  const [rides, setRides] = useState<RideModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended'>('all');
  const [dateFilter, setDateFilter] = useState('');
  const [page, setPage] = useState(1);
  const [selectedCustomer, setSelectedCustomer] = useState<UserModel | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [c, r] = await Promise.all([adminService.getCustomers(), adminService.getRides()]);
      setCustomers(c);
      setRides(r);
    } catch (err) {
      setCustomers([]);
      setRides([]);
      setSelectedCustomer(null);
      setError(err instanceof Error ? err.message : 'Failed to load customers');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const filtered = useMemo(() => {
    return customers.filter((c) => {
      const q = search.trim().toLowerCase();
      const matchesSearch = !q || c.name.toLowerCase().includes(q) || c.phone.includes(q);
      const matchesStatus =
        statusFilter === 'all' ||
        (statusFilter === 'active' && !c.isSuspended) ||
        (statusFilter === 'suspended' && c.isSuspended);
      const matchesDate = !dateFilter || c.createdAt.startsWith(dateFilter);
      return matchesSearch && matchesStatus && matchesDate;
    });
  }, [customers, search, statusFilter, dateFilter]);

  const totalPages = Math.ceil(filtered.length / PAGE_SIZE);
  const paginated = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const handleToggleSuspension = async (customer: UserModel) => {
    try {
      await adminService.toggleCustomerSuspension(customer.id);
      await loadData();
      if (selectedCustomer?.id === customer.id) {
        setSelectedCustomer({ ...customer, isSuspended: !customer.isSuspended });
      }
    } catch (err) {
      setSelectedCustomer(null);
      setError(err instanceof Error ? err.message : 'Unable to update customer status');
    }
  };

  const customerRides = useMemo(() => {
    if (!selectedCustomer) return [];
    return rides.filter((r) => r.customerId === selectedCustomer.id);
  }, [rides, selectedCustomer]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-black text-[#111111]">Customer Management</h1>
        <p className="text-xs text-gray-500">
          View registered customers, ride & payment history, and manage account status
        </p>
      </div>

      {/* Filters Bar */}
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
            placeholder="Search by customer name or mobile number..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-gray-200 focus:outline-none focus:border-[#111111]"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as 'all' | 'active' | 'suspended');
            setPage(1);
          }}
          className="px-3 py-2 text-xs rounded-xl border border-gray-200 bg-white font-semibold"
        >
          <option value="all">All Statuses</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
        </select>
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
          <EmptyState title="No customers found" subtitle="Try clearing your search or status filters." />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-200 text-[11px] font-bold uppercase text-gray-500">
                    <th className="py-3 px-4">Customer</th>
                    <th className="py-3 px-4">Mobile</th>
                    <th className="py-3 px-4">Language</th>
                    <th className="py-3 px-4">Registered</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-xs">
                  {paginated.map((c) => (
                    <tr key={c.id} className="hover:bg-gray-50/70">
                      <td className="py-3 px-4">
                        <div className="font-bold text-[#111111]">{c.name}</div>
                        <div className="text-[11px] text-gray-400">{c.id}</div>
                      </td>
                      <td className="py-3 px-4 font-medium">+91 {c.phone}</td>
                      <td className="py-3 px-4 uppercase font-semibold text-gray-600">{c.language}</td>
                      <td className="py-3 px-4 text-gray-600">{c.createdAt}</td>
                      <td className="py-3 px-4">
                        <StatusBadge status={c.isSuspended ? 'suspended' : 'active'} />
                      </td>
                      <td className="py-3 px-4 text-right space-x-2">
                        <button
                          onClick={() => setSelectedCustomer(c)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-gray-200 font-semibold hover:bg-gray-100"
                        >
                          <Eye className="w-3.5 h-3.5" /> View
                        </button>
                        <button
                          onClick={() => handleToggleSuspension(c)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-semibold ${
                            c.isSuspended
                              ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                              : 'bg-red-50 text-red-700 hover:bg-red-100'
                          }`}
                        >
                          {c.isSuspended ? (
                            <>
                              <ShieldCheck className="w-3.5 h-3.5" /> Reactivate
                            </>
                          ) : (
                            <>
                              <ShieldAlert className="w-3.5 h-3.5" /> Suspend
                            </>
                          )}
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

      {/* Customer Detail Drawer */}
      {selectedCustomer && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40">
          <div className="w-full max-w-lg bg-white h-full overflow-y-auto p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-gray-100">
              <div>
                <h2 className="text-lg font-black text-[#111111]">{selectedCustomer.name}</h2>
                <p className="text-xs text-gray-500">+91 {selectedCustomer.phone} • ID: {selectedCustomer.id}</p>
              </div>
              <button onClick={() => setSelectedCustomer(null)} className="p-2 rounded-xl hover:bg-gray-100">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 my-4 text-xs">
              <div className="p-3 rounded-xl bg-gray-50">
                <div className="text-gray-500">Account Status</div>
                <div className="mt-1"><StatusBadge status={selectedCustomer.isSuspended ? 'suspended' : 'active'} /></div>
              </div>
              <div className="p-3 rounded-xl bg-gray-50">
                <div className="text-gray-500">Created Date</div>
                <div className="font-bold text-[#111111] mt-1">{selectedCustomer.createdAt}</div>
              </div>
            </div>

            <h3 className="text-xs font-bold uppercase text-gray-500 mt-6 mb-3">
              Ride & Payment History ({customerRides.length})
            </h3>
            {customerRides.length === 0 ? (
              <p className="text-xs text-gray-500 py-4 bg-gray-50 rounded-xl text-center">No rides booked yet.</p>
            ) : (
              <div className="space-y-2.5">
                {customerRides.map((r) => (
                  <div key={r.id} className="p-3 rounded-xl border border-gray-200 text-xs">
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-bold text-[#111111]">{r.id}</span>
                      <StatusBadge status={r.status} />
                    </div>
                    <div className="text-gray-700 font-medium">
                      {r.pickup.placeName} → {r.destination.placeName}
                    </div>
                    <div className="flex items-center justify-between mt-2 text-gray-500">
                      <span>₹{r.finalFare ?? r.suggestedFare} ({r.paymentMethod === 'cash' ? 'Cash' : 'Online UPI'})</span>
                      <span>{r.createdAt}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

