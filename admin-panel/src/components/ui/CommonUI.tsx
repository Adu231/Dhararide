import React from 'react';
import { AlertCircle, ChevronLeft, ChevronRight, Inbox } from 'lucide-react';

export const StatusBadge: React.FC<{ status: string }> = ({ status }) => {
  const map: Record<string, { bg: string; text: string; label: string }> = {
    approved: { bg: 'bg-emerald-50 border-emerald-200', text: 'text-emerald-700', label: 'Approved' },
    completed: { bg: 'bg-emerald-50 border-emerald-200', text: 'text-emerald-700', label: 'Completed' },
    rideCompleted: { bg: 'bg-emerald-50 border-emerald-200', text: 'text-emerald-700', label: 'Completed' },
    resolved: { bg: 'bg-emerald-50 border-emerald-200', text: 'text-emerald-700', label: 'Resolved' },
    active: { bg: 'bg-emerald-50 border-emerald-200', text: 'text-emerald-700', label: 'Active' },
    online: { bg: 'bg-emerald-50 border-emerald-200', text: 'text-emerald-700', label: 'Online' },

    pending: { bg: 'bg-amber-50 border-amber-200', text: 'text-amber-700', label: 'Pending' },
    markedPaid: { bg: 'bg-blue-50 border-blue-200', text: 'text-blue-700', label: 'Marked Paid' },
    confirmed: { bg: 'bg-emerald-50 border-emerald-200', text: 'text-emerald-700', label: 'Confirmed' },
    searching: { bg: 'bg-amber-50 border-amber-200', text: 'text-amber-700', label: 'Searching' },
    inProgress: { bg: 'bg-amber-50 border-amber-200', text: 'text-amber-700', label: 'In Progress' },
    inReview: { bg: 'bg-amber-50 border-amber-200', text: 'text-amber-700', label: 'In Review' },
    closed: { bg: 'bg-gray-100 border-gray-200', text: 'text-gray-600', label: 'Closed' },

    driverAccepted: { bg: 'bg-blue-50 border-blue-200', text: 'text-blue-700', label: 'Driver Assigned' },
    driverArriving: { bg: 'bg-blue-50 border-blue-200', text: 'text-blue-700', label: 'Arriving' },
    driverArrived: { bg: 'bg-blue-50 border-blue-200', text: 'text-blue-700', label: 'Arrived' },
    rideStarted: { bg: 'bg-indigo-50 border-indigo-200', text: 'text-indigo-700', label: 'In Progress' },
    open: { bg: 'bg-blue-50 border-blue-200', text: 'text-blue-700', label: 'Open' },

    rejected: { bg: 'bg-red-50 border-red-200', text: 'text-red-700', label: 'Rejected' },
    suspended: { bg: 'bg-red-50 border-red-200', text: 'text-red-700', label: 'Suspended' },
    cancelled: { bg: 'bg-red-50 border-red-200', text: 'text-red-700', label: 'Cancelled' },
    offline: { bg: 'bg-gray-100 border-gray-200', text: 'text-gray-600', label: 'Offline' },

    visible: { bg: 'bg-emerald-50 border-emerald-200', text: 'text-emerald-700', label: 'Published' },
    flagged: { bg: 'bg-amber-50 border-amber-200', text: 'text-amber-700', label: 'Flagged' },
    hidden: { bg: 'bg-red-50 border-red-200', text: 'text-red-700', label: 'Hidden' },
  };

  const style = map[status] || { bg: 'bg-gray-100 border-gray-200', text: 'text-gray-700', label: status };
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${style.bg} ${style.text}`}>
      {style.label}
    </span>
  );
};

export const TableSkeleton: React.FC<{ rows?: number }> = ({ rows = 5 }) => (
  <div className="space-y-3 p-4">
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="h-12 bg-gray-100 rounded-xl animate-pulse" />
    ))}
  </div>
);

export const EmptyState: React.FC<{ title: string; subtitle?: string }> = ({ title, subtitle }) => (
  <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
    <div className="w-12 h-12 rounded-2xl bg-gray-100 flex items-center justify-center mb-3">
      <Inbox className="w-6 h-6 text-gray-400" />
    </div>
    <h3 className="text-sm font-bold text-[#111111]">{title}</h3>
    {subtitle && <p className="text-xs text-gray-500 mt-1 max-w-sm">{subtitle}</p>}
  </div>
);

export const ErrorState: React.FC<{ message: string; onRetry?: () => void }> = ({ message, onRetry }) => (
  <div className="flex flex-col items-center justify-center py-10 px-4 text-center bg-red-50/60 border border-red-200 rounded-2xl">
    <AlertCircle className="w-8 h-8 text-red-600 mb-2" />
    <p className="text-sm font-semibold text-red-800">{message}</p>
    {onRetry && (
      <button
        onClick={onRetry}
        className="mt-3 px-4 py-1.5 text-xs font-bold bg-[#111111] text-white rounded-lg hover:bg-black/80 transition"
      >
        Retry
      </button>
    )}
  </div>
);

export const Pagination: React.FC<{
  page: number;
  totalPages: number;
  totalItems: number;
  onPageChange: (p: number) => void;
}> = ({ page, totalPages, totalItems, onPageChange }) => {
  if (totalItems === 0) return null;
  return (
    <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100 text-xs text-gray-600">
      <span>
        Page <strong className="text-[#111111]">{page}</strong> of{' '}
        <strong className="text-[#111111]">{Math.max(1, totalPages)}</strong> ({totalItems} records)
      </span>
      <div className="flex items-center gap-1.5">
        <button
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="p-1.5 rounded-lg border border-gray-200 disabled:opacity-40 hover:bg-gray-50"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <button
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="p-1.5 rounded-lg border border-gray-200 disabled:opacity-40 hover:bg-gray-50"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

