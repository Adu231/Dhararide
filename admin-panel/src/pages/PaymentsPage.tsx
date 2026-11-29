import React, { useEffect, useMemo, useState } from 'react';
import { Banknote, CheckCircle2, QrCode, Search, ShieldCheck } from 'lucide-react';
import { adminService } from '../services/adminService';
import { PaymentTransaction } from '../types/dharride';
import { EmptyState, ErrorState, Pagination, StatusBadge, TableSkeleton } from '../components/ui/CommonUI';

const PAGE_SIZE = 8;

export const PaymentsPage: React.FC = () => {
  const [payments, setPayments] = useState<PaymentTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'completed' | 'pending'>('all');
  const [methodFilter, setMethodFilter] = useState<'all' | 'cash' | 'onlineUpi'>('all');
  const [dateFilter, setDateFilter] = useState('');
  const [page, setPage] = useState(1);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await adminService.getPayments();
      setPayments(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load payment records');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const filtered = useMemo(() => {
    return payments.filter((p) => {
      const q = search.trim().toLowerCase();
      const matchesSearch =
        !q ||
        p.rideId.toLowerCase().includes(q) ||
        p.customerName.toLowerCase().includes(q) ||
        (p.driverName && p.driverName.toLowerCase().includes(q)) ||
        (p.transactionId && p.transactionId.toLowerCase().includes(q));
      const matchesStatus = statusFilter === 'all' || p.paymentStatus === statusFilter;
      const matchesMethod = methodFilter === 'all' || p.paymentMethod === methodFilter;
      const matchesDate = !dateFilter || p.createdAt.startsWith(dateFilter);
      return matchesSearch && matchesStatus && matchesMethod && matchesDate;
    });
  }, [payments, search, statusFilter, methodFilter, dateFilter]);

  const totalPages = Math.ceil(filtered.length / PAGE_SIZE);
  const paginated = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const summary = useMemo(() => {
    const completed = payments.filter((p) => p.paymentStatus === 'completed');
    return {
      totalDirectFare: completed.reduce((acc, p) => acc + p.amount, 0),
      cashTotal: completed.filter((p) => p.paymentMethod === 'cash').reduce((acc, p) => acc + p.amount, 0),
      upiTotal: completed.filter((p) => p.paymentMethod === 'onlineUpi').reduce((acc, p) => acc + p.amount, 0),
      commissionCollected: 0, // Zero-commission policy
    };
  }, [payments]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-black text-[#111111]">Payments & Transactions</h1>
        <p className="text-xs text-gray-500">
          Direct customer-to-driver fare records • DharRide operates on a 0% Platform Commission model
        </p>
      </div>

      {/* Zero Commission Banner & Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white p-4 rounded-2xl border border-gray-200">
          <div className="flex items-center justify-between text-xs text-gray-500 mb-1">
            <span>Settled Driver Fare Volume</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-[#111111]">₹{summary.totalDirectFare}</div>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-gray-200">
          <div className="flex items-center justify-between text-xs text-gray-500 mb-1">
            <span>Cash Payments</span>
            <Banknote className="w-4 h-4 text-[#111111]" />
          </div>
          <div className="text-2xl font-black text-[#111111]">₹{summary.cashTotal}</div>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-gray-200">
          <div className="flex items-center justify-between text-xs text-gray-500 mb-1">
            <span>Online UPI Payments</span>
            <QrCode className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-black text-[#111111]">₹{summary.upiTotal}</div>
        </div>
        <div className="bg-[#FFF8E1] p-4 rounded-2xl border border-[#FFC107]">
          <div className="flex items-center justify-between text-xs font-bold text-[#111111] mb-1">
            <span>Platform Commission</span>
            <ShieldCheck className="w-4 h-4 text-[#111111]" />
          </div>
          <div className="text-2xl font-black text-[#111111]">₹0 (0%)</div>
        </div>
      </div>

      {/* Filters */}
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
            placeholder="Search by Ride ID, Transaction ID, customer, or driver..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-gray-200 focus:outline-none focus:border-[#111111]"
          />
        </div>
        <select
          value={methodFilter}
          onChange={(e) => {
            setMethodFilter(e.target.value as typeof methodFilter);
            setPage(1);
          }}
          className="px-3 py-2 text-xs rounded-xl border border-gray-200 bg-white font-semibold"
        >
          <option value="all">All Methods</option>
          <option value="cash">Cash</option>
          <option value="onlineUpi">Online UPI</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as typeof statusFilter);
            setPage(1);
          }}
          className="px-3 py-2 text-xs rounded-xl border border-gray-200 bg-white font-semibold"
        >
          <option value="all">All Statuses</option>
          <option value="completed">Completed</option>
          <option value="pending">Pending</option>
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
          <EmptyState title="No payment records found" subtitle="Try adjusting your filters." />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-200 text-[11px] font-bold uppercase text-gray-500">
                    <th className="py-3 px-4">Payment / Ride</th>
                    <th className="py-3 px-4">Customer → Driver</th>
                    <th className="py-3 px-4">Method & Txn ID</th>
                    <th className="py-3 px-4">Fare Amount</th>
                    <th className="py-3 px-4">Platform Fee</th>
                    <th className="py-3 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-xs">
                  {paginated.map((p) => (
                    <tr key={p.id} className="hover:bg-gray-50/70">
                      <td className="py-3 px-4">
                        <div className="font-bold text-[#111111]">{p.rideId}</div>
                        <div className="text-[11px] text-gray-400">{p.createdAt}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold">{p.customerName}</div>
                        <div className="text-[11px] text-gray-500">Driver: {p.driverName || 'Unassigned'}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold">{p.paymentMethod === 'cash' ? 'Cash (Direct)' : 'Online UPI'}</div>
                        {p.transactionId && (
                          <div className="text-[11px] font-mono text-gray-500">{p.transactionId}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 font-black text-[#111111]">₹{p.amount}</td>
                      <td className="py-3 px-4 font-bold text-emerald-700">₹0 (0%)</td>
                      <td className="py-3 px-4">
                        <StatusBadge status={p.paymentStatus} />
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
    </div>
  );
};

