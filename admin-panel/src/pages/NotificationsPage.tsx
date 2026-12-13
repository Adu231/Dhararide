import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck } from 'lucide-react';
import { adminService } from '../services/adminService';
import { AdminNotification } from '../types/dharride';
import { EmptyState, ErrorState, TableSkeleton } from '../components/ui/CommonUI';

export const NotificationsPage: React.FC = () => {
  const navigate = useNavigate();
  const [items, setItems] = useState<AdminNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await adminService.getNotifications();
      setItems(data);
    } catch (err) {
      setItems([]);
      setError(err instanceof Error ? err.message : 'Failed to load alerts');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleMarkRead = async (n: AdminNotification) => {
    try {
      await adminService.markNotificationRead(n.id);
      await loadData();
      if (n.targetRoute) navigate(n.targetRoute);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update notification');
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await adminService.markAllNotificationsRead();
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update notifications');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-black text-[#111111]">Notifications & Alerts</h1>
          <p className="text-xs text-gray-500">
            Pending KYC alerts, new registrations, ride issues, and support tickets
          </p>
        </div>
        <button
          onClick={handleMarkAllRead}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#111111] text-[#FFC107] text-xs font-bold"
        >
          <CheckCheck className="w-4 h-4" /> Mark All Read
        </button>
      </div>

      <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
        {loading ? (
          <TableSkeleton rows={3} />
        ) : error ? (
          <div className="p-4">
            <ErrorState message={error} onRetry={loadData} />
          </div>
        ) : items.length === 0 ? (
          <EmptyState title="No platform alerts" subtitle="You are all caught up." />
        ) : (
          <div className="divide-y divide-gray-100">
            {items.map((n) => (
              <div
                key={n.id}
                onClick={() => handleMarkRead(n)}
                className={`p-4 flex items-start gap-3.5 cursor-pointer transition hover:bg-gray-50 ${
                  !n.isRead ? 'bg-[#FFF8E1]/50' : ''
                }`}
              >
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    !n.isRead ? 'bg-[#FFC107] text-[#111111]' : 'bg-gray-100 text-gray-500'
                  }`}
                >
                  <Bell className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-[#111111]">{n.title}</span>
                    {!n.isRead && (
                      <span className="w-2 h-2 rounded-full bg-red-500" />
                    )}
                  </div>
                  <p className="text-xs text-gray-600 mt-0.5">{n.message}</p>
                </div>
                <span className="text-[11px] text-gray-400 shrink-0">{n.timestamp}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

