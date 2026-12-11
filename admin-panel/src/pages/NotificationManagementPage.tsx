import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BellRing,
  CalendarClock,
  CheckCircle2,
  Clock,
  Eye,
  FileEdit,
  Info,
  Megaphone,
  RefreshCw,
  Search,
  Send,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { EmptyState, ErrorState, TableSkeleton } from '../components/ui/CommonUI';
import { adminService } from '../services/adminService';
import { isLiveBackendConfigured } from '../services/apiClient';
import {
  AdminPushNotificationRecord,
  PushNotificationStatus,
  PushNotificationType,
  PushTargetAudience,
} from '../types/dharride';

const NOTIFICATION_TYPE_OPTIONS: { value: PushNotificationType; label: string }[] = [
  { value: 'general_announcement', label: 'General Announcement' },
  { value: 'ride_booking_reminder', label: 'Ride Booking Reminder' },
  { value: 'important_notice', label: 'Important Notice' },
  { value: 'service_update', label: 'Service Update' },
  { value: 'promotional', label: 'Promotional Notification' },
  { value: 'maintenance_alert', label: 'Maintenance Alert' },
  { value: 'custom', label: 'Custom Notification' },
];

const AUDIENCE_OPTIONS: {
  value: PushTargetAudience;
  label: string;
  hint: string;
}[] = [
  { value: 'all_users', label: 'All Users', hint: 'Customers & Drivers' },
  { value: 'customers', label: 'Customers Only', hint: 'Passenger app role' },
  { value: 'drivers', label: 'Drivers Only', hint: 'Auto driver app role' },
  { value: 'specific_user', label: 'Specific User', hint: 'Future user search' },
];

type HistoryFilter =
  | 'all'
  | 'customers'
  | 'drivers'
  | 'all_users'
  | 'draft'
  | 'scheduled'
  | 'published_preview';

function getTypeLabel(type: PushNotificationType): string {
  return NOTIFICATION_TYPE_OPTIONS.find((t) => t.value === type)?.label ?? type;
}

function getAudienceLabel(audience: PushTargetAudience): string {
  switch (audience) {
    case 'all_users':
      return 'All Users';
    case 'customers':
      return 'Customers Only';
    case 'drivers':
      return 'Drivers Only';
    case 'specific_user':
      return 'Specific User';
  }
}

export interface NotificationManagementService {
  getPushNotifications: () => Promise<AdminPushNotificationRecord[]>;
  createPushNotification: (
    record: AdminPushNotificationRecord
  ) => Promise<AdminPushNotificationRecord[]>;
  deletePushNotification: (id: string) => Promise<AdminPushNotificationRecord[]>;
}

export interface NotificationManagementPageProps {
  service?: NotificationManagementService;
  initialState?: {
    loading?: boolean;
    error?: string | null;
    records?: AdminPushNotificationRecord[];
    targetAudience?: PushTargetAudience;
  };
}

export const NotificationManagementPage: React.FC<NotificationManagementPageProps> = ({
  service = adminService,
  initialState,
}) => {
  const [records, setRecords] = useState<AdminPushNotificationRecord[]>(
    () => initialState?.records ?? []
  );
  const [loading, setLoading] = useState<boolean>(
    initialState?.loading ?? (initialState?.records === undefined && !initialState?.error)
  );
  const [loadError, setLoadError] = useState<string | null>(initialState?.error ?? null);
  const [actionError, setActionError] = useState<{
    message: string;
    retry: () => void;
  } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Compose form state
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [notificationType, setNotificationType] =
    useState<PushNotificationType>('general_announcement');
  const [targetAudience, setTargetAudience] = useState<PushTargetAudience>(
    initialState?.targetAudience ?? 'all_users'
  );
  const [specificUserQuery, setSpecificUserQuery] = useState('');
  const [deepLink, setDeepLink] = useState('');
  const [scheduleMode, setScheduleMode] = useState<'send_now' | 'schedule'>('send_now');
  const [scheduledFor, setScheduledFor] = useState('');

  const [formError, setFormError] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [previewRecord, setPreviewRecord] =
    useState<AdminPushNotificationRecord | null>(null);
  const [filter, setFilter] = useState<HistoryFilter>('all');

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await service.getPushNotifications();
      setRecords(data);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Failed to load notification records.'
      );
    } finally {
      setLoading(false);
    }
  }, [service]);

  useEffect(() => {
    if (initialState) return;
    void loadNotifications();
  }, [initialState, loadNotifications]);

  const summary = useMemo(() => {
    return {
      total: records.length,
      drafts: records.filter((r) => r.status === 'draft').length,
      scheduled: records.filter((r) => r.status === 'scheduled').length,
      published: records.filter((r) => r.status === 'published_preview').length,
    };
  }, [records]);

  const filteredRecords = useMemo(() => {
    return records.filter((r) => {
      if (filter === 'all') return true;
      if (filter === 'customers' || filter === 'drivers' || filter === 'all_users') {
        return r.targetAudience === filter;
      }
      return r.status === filter;
    });
  }, [records, filter]);

  const showNotice = (msg: string) => {
    setNoticeMessage(msg);
    if (typeof window !== 'undefined') {
      window.setTimeout(() => setNoticeMessage(null), 4000);
    }
  };

  const clearForm = () => {
    setTitle('');
    setMessage('');
    setNotificationType('general_announcement');
    setTargetAudience('all_users');
    setSpecificUserQuery('');
    setDeepLink('');
    setScheduleMode('send_now');
    setScheduledFor('');
    setFormError(null);
    setActionError(null);
  };

  const buildDraftRecord = (
    status: PushNotificationStatus
  ): AdminPushNotificationRecord => ({
    id: `PN-${Date.now()}`,
    title: title.trim() || 'DharRide Notification Preview',
    message: message.trim() || 'Notification message preview.',
    notificationType,
    targetAudience,
    specificUserQuery:
      targetAudience === 'specific_user' ? specificUserQuery.trim() : undefined,
    deepLink: deepLink.trim() || undefined,
    scheduleMode,
    scheduledFor: scheduleMode === 'schedule' ? scheduledFor : undefined,
    createdAt: new Date().toISOString(),
    status,
  });

  const validateForSave = (requireScheduleTime: boolean): boolean => {
    if (!title.trim()) {
      setFormError('Notification Title is required.');
      return false;
    }
    if (!message.trim()) {
      setFormError('Notification Message is required.');
      return false;
    }
    if (targetAudience === 'specific_user' && !specificUserQuery.trim()) {
      setFormError(
        'Enter a user reference ID or mobile number for Specific User targeting (directory search requires /api/admin/users/search).'
      );
      return false;
    }
    if (requireScheduleTime && !scheduledFor) {
      setFormError('Select a schedule date and time.');
      return false;
    }
    setFormError(null);
    return true;
  };

  const persistNotificationRecord = async (record: AdminPushNotificationRecord) => {
    setIsSubmitting(true);
    setActionError(null);
    try {
      const updated = await service.createPushNotification(record);
      setRecords(updated);

      const live = isLiveBackendConfigured();
      if (record.status === 'published_preview') {
        showNotice(
          live
            ? 'Notification request submitted to backend API.'
            : 'Saved as a local preview record only. Real push delivery requires backend + FCM integration.'
        );
      } else if (record.status === 'scheduled') {
        showNotice(
          live
            ? 'Scheduled notification saved to backend.'
            : 'Scheduled notification saved locally for preview. Backend scheduler is pending.'
        );
      } else {
        showNotice(
          live
            ? 'Notification draft saved.'
            : 'Notification draft saved locally.'
        );
      }
    } catch (err) {
      setActionError({
        message:
          err instanceof Error ? err.message : 'Failed to save notification record.',
        retry: () => {
          void persistNotificationRecord(record);
        },
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveRecord = (status: PushNotificationStatus) => {
    const isSchedule = status === 'scheduled';
    if (!validateForSave(isSchedule)) return;
    const record = buildDraftRecord(status);
    void persistNotificationRecord(record);
  };

  const handlePreview = () => {
    setFormError(null);
    setPreviewRecord(buildDraftRecord('draft'));
  };

  const handleDeleteRecord = async (id: string) => {
    setIsSubmitting(true);
    setActionError(null);
    try {
      const updated = await service.deletePushNotification(id);
      setRecords(updated);
    } catch (err) {
      setActionError({
        message:
          err instanceof Error ? err.message : 'Failed to delete notification record.',
        retry: () => {
          void handleDeleteRecord(id);
        },
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-5 max-w-6xl">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-[#111111]">Notification Management</h1>
          <p className="text-xs text-gray-500">
            Compose role-targeted push notifications, preview mobile cards, and manage notification records
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadNotifications()}
          disabled={loading || isSubmitting}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-gray-200 bg-white text-xs font-bold text-[#111111] hover:bg-gray-50 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Frontend-Only Honest Banner */}
      <div className="bg-amber-50 border border-[#FFC107]/60 rounded-2xl p-4 flex items-start gap-3">
        <Info className="w-5 h-5 text-[#111111] shrink-0 mt-0.5" />
        <div className="text-xs text-[#111111] leading-relaxed">
          <span className="font-black">Frontend Preview Mode (Local Only):</span> Backend APIs and Firebase Cloud Messaging (FCM) are not yet connected. Actions below create local preview/draft/scheduled records only—no real push notifications are delivered to devices.
        </div>
      </div>

      {actionError && (
        <ErrorState message={actionError.message} onRetry={actionError.retry} />
      )}

      {noticeMessage && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl px-4 py-3 flex items-center gap-2.5 text-xs font-bold text-emerald-800">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          {noticeMessage}
        </div>
      )}

      {/* Dashboard Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-gray-200">
          <div className="flex items-center justify-between text-xs font-semibold text-gray-500">
            <span>Total Notifications</span>
            <Megaphone className="w-4 h-4 text-[#111111]" />
          </div>
          <div className="mt-2 text-2xl font-black text-[#111111]">{summary.total}</div>
          <div className="text-[11px] text-gray-500 mt-0.5">Local preview records</div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-gray-200">
          <div className="flex items-center justify-between text-xs font-semibold text-gray-500">
            <span>Draft Notifications</span>
            <FileEdit className="w-4 h-4 text-gray-600" />
          </div>
          <div className="mt-2 text-2xl font-black text-[#111111]">{summary.drafts}</div>
          <div className="text-[11px] text-gray-500 mt-0.5">Saved for editing</div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-gray-200">
          <div className="flex items-center justify-between text-xs font-semibold text-gray-500">
            <span>Scheduled Notifications</span>
            <CalendarClock className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-2 text-2xl font-black text-[#111111]">
            {summary.scheduled}
          </div>
          <div className="text-[11px] text-gray-500 mt-0.5">Awaiting backend scheduler</div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-gray-200">
          <div className="flex items-center justify-between text-xs font-semibold text-gray-500">
            <span>Published Records</span>
            <BellRing className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-black text-[#111111]">
            {summary.published}
          </div>
          <div className="text-[11px] text-gray-500 mt-0.5">Local preview record only</div>
        </div>
      </div>

      {/* Compose Notification Section */}
      <div className="bg-white p-5 rounded-2xl border border-gray-200 space-y-5">
        <div className="border-b border-gray-100 pb-3 flex items-center justify-between">
          <h2 className="text-sm font-black text-[#111111]">Compose Notification</h2>
          <span className="text-[11px] font-bold text-gray-500">
            Role-Based Targeting Ready
          </span>
        </div>

        {formError && (
          <div className="bg-red-50 border border-red-200 text-red-700 text-xs font-semibold rounded-xl px-3.5 py-2.5">
            {formError}
          </div>
        )}

        {/* Target Audience Selector */}
        <div>
          <label className="block text-xs font-bold text-[#111111] mb-2">
            Target Audience (Role-Based)
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {AUDIENCE_OPTIONS.map((opt) => {
              const selected = targetAudience === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setTargetAudience(opt.value)}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    selected
                      ? 'border-[#FFC107] bg-[#FFC107]/15 ring-1 ring-[#FFC107]'
                      : 'border-gray-200 hover:bg-gray-50'
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs font-black text-[#111111]">
                    {opt.value === 'specific_user' ? (
                      <UserCheck className="w-4 h-4" />
                    ) : (
                      <Users className="w-4 h-4" />
                    )}
                    {opt.label}
                  </div>
                  <div className="text-[11px] text-gray-500 mt-0.5">{opt.hint}</div>
                </button>
              );
            })}
          </div>

          {targetAudience === 'specific_user' && (
            <div className="mt-3 p-3.5 rounded-xl bg-[#F8F9FA] border border-gray-200 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-[11px] font-bold text-[#111111]">
                  Specific User Picker (Unavailable Pending Backend)
                </label>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-100 text-amber-800 border border-amber-200">
                  Requires /api/admin/users/search
                </span>
              </div>
              <p className="text-[11px] text-gray-600 leading-relaxed">
                Live user directory search is unavailable until <code className="bg-white px-1 py-0.5 rounded border border-gray-200 text-[#111111]">GET /api/admin/users/search</code> is connected. No fake search suggestions are generated. Enter a known user ID or mobile number below for local draft preview reference.
              </p>
              <div className="relative">
                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={specificUserQuery}
                  onChange={(e) => setSpecificUserQuery(e.target.value)}
                  placeholder="Reference user phone or ID (e.g. CUST-101 or 9822012345)"
                  className="w-full pl-9 pr-3.5 py-2 rounded-xl border border-gray-300 bg-white text-xs text-[#111111] focus:outline-none focus:border-[#FFC107]"
                />
              </div>
            </div>
          )}
        </div>

        {/* Title & Type */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-[#111111] mb-1.5">
              Notification Title
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Monsoon Ride Safety Notice"
              className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-xs font-semibold text-[#111111] focus:outline-none focus:border-[#FFC107]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#111111] mb-1.5">
              Notification Type
            </label>
            <select
              value={notificationType}
              onChange={(e) =>
                setNotificationType(e.target.value as PushNotificationType)
              }
              className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 bg-white text-xs font-semibold text-[#111111] focus:outline-none focus:border-[#FFC107]"
            >
              {NOTIFICATION_TYPE_OPTIONS.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Message */}
        <div>
          <label className="block text-xs font-bold text-[#111111] mb-1.5">
            Notification Message
          </label>
          <textarea
            rows={3}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Write the message that Customers or Drivers will see..."
            className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-xs text-[#111111] focus:outline-none focus:border-[#FFC107]"
          />
        </div>

        {/* Optional Deep Link + Schedule Selection */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-[#111111] mb-1.5">
              Optional Action / Deep Link
            </label>
            <input
              type="text"
              value={deepLink}
              onChange={(e) => setDeepLink(e.target.value)}
              placeholder="e.g. /customer/home or /ride-detail"
              className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-xs text-[#111111] focus:outline-none focus:border-[#FFC107]"
            />
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              {['/customer/home', '/ride-detail', '/customer/notifications', '/driver/notifications'].map(
                (route) => (
                  <button
                    key={route}
                    type="button"
                    onClick={() => setDeepLink(route)}
                    className="px-2 py-0.5 rounded-lg bg-gray-100 hover:bg-[#FFC107]/25 text-[10px] font-bold text-[#111111]"
                  >
                    {route}
                  </button>
                )
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#111111] mb-1.5">
              Delivery Timing
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setScheduleMode('send_now')}
                className={`flex-1 py-2.5 px-3 rounded-xl border text-xs font-bold ${
                  scheduleMode === 'send_now'
                    ? 'border-[#FFC107] bg-[#FFC107]/20 text-[#111111]'
                    : 'border-gray-300 text-gray-600'
                }`}
              >
                Send Now
              </button>
              <button
                type="button"
                onClick={() => setScheduleMode('schedule')}
                className={`flex-1 py-2.5 px-3 rounded-xl border text-xs font-bold ${
                  scheduleMode === 'schedule'
                    ? 'border-[#FFC107] bg-[#FFC107]/20 text-[#111111]'
                    : 'border-gray-300 text-gray-600'
                }`}
              >
                Schedule
              </button>
            </div>
            {scheduleMode === 'schedule' && (
              <input
                type="datetime-local"
                value={scheduledFor}
                onChange={(e) => setScheduledFor(e.target.value)}
                className="mt-2 w-full px-3.5 py-2 rounded-xl border border-gray-300 text-xs text-[#111111] focus:outline-none focus:border-[#FFC107]"
              />
            )}
          </div>
        </div>

        {/* Form Actions */}
        <div className="pt-3 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePreview}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-gray-300 bg-white text-xs font-bold text-[#111111] hover:bg-gray-50"
            >
              <Eye className="w-3.5 h-3.5" /> Preview Notification
            </button>
            <button
              type="button"
              onClick={clearForm}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-gray-200 text-xs font-semibold text-gray-600 hover:bg-gray-50"
            >
              Clear Form
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => handleSaveRecord('draft')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-gray-300 bg-white text-xs font-bold text-[#111111] hover:bg-gray-50 disabled:opacity-50"
            >
              <FileEdit className="w-3.5 h-3.5" /> Save as Draft
            </button>

            {scheduleMode === 'schedule' ? (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => handleSaveRecord('scheduled')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#111111] text-[#FFC107] text-xs font-black hover:bg-black/90 disabled:opacity-50"
              >
                <Clock className="w-3.5 h-3.5" /> Schedule Notification
              </button>
            ) : (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => handleSaveRecord('published_preview')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FFC107] text-[#111111] text-xs font-black hover:bg-[#FFB300] disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" /> Send Now (Preview)
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Notification History Table */}
      <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
        <div className="p-4 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-sm font-black text-[#111111]">Notification History</h2>
            <p className="text-[11px] text-gray-500">
              Local preview records prepared for future backend &amp; FCM synchronization
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', 'All'],
                ['customers', 'Customers'],
                ['drivers', 'Drivers'],
                ['all_users', 'All Users'],
                ['draft', 'Draft'],
                ['scheduled', 'Scheduled'],
                ['published_preview', 'Published (Preview)'],
              ] as [HistoryFilter, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                  filter === key
                    ? 'bg-[#111111] text-[#FFC107]'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <TableSkeleton rows={4} />
        ) : loadError ? (
          <div className="p-4">
            <ErrorState message={loadError} onRetry={() => void loadNotifications()} />
          </div>
        ) : filteredRecords.length === 0 ? (
          <EmptyState
            title="No notification records yet"
            subtitle="Compose a notification above to save a draft, schedule, or local preview record."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F8F9FA] text-[11px] font-bold uppercase text-gray-500 border-b border-gray-200">
                  <th className="py-3 px-4">Notification Title</th>
                  <th className="py-3 px-4">Target Audience</th>
                  <th className="py-3 px-4">Notification Type</th>
                  <th className="py-3 px-4">Created Date</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-xs">
                {filteredRecords.map((rec) => (
                  <tr key={rec.id} className="hover:bg-gray-50/70">
                    <td className="py-3 px-4">
                      <div className="font-bold text-[#111111]">{rec.title}</div>
                      <div className="text-[11px] text-gray-500 truncate max-w-xs">
                        {rec.message}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-semibold text-[#111111]">
                      {getAudienceLabel(rec.targetAudience)}
                      {rec.specificUserQuery && (
                        <div className="text-[10px] text-gray-500">
                          User: {rec.specificUserQuery}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-gray-700">
                      {getTypeLabel(rec.notificationType)}
                    </td>
                    <td className="py-3 px-4 text-gray-500">
                      {new Date(rec.createdAt).toLocaleString()}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${
                          rec.status === 'published_preview'
                            ? 'bg-emerald-100 text-emerald-800'
                            : rec.status === 'scheduled'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-gray-100 text-gray-700'
                        }`}
                      >
                        {rec.status === 'published_preview'
                          ? 'Published (Local Preview)'
                          : rec.status === 'scheduled'
                            ? 'Scheduled'
                            : 'Draft'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right space-x-1.5">
                      <button
                        type="button"
                        onClick={() => setPreviewRecord(rec)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-gray-200 text-[11px] font-bold text-[#111111] hover:bg-gray-100"
                      >
                        <Eye className="w-3 h-3" /> Preview
                      </button>
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => void handleDeleteRecord(rec.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-red-200 text-[11px] font-bold text-red-600 hover:bg-red-50 disabled:opacity-50"
                        title="Delete local record"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Mobile Notification Preview Modal */}
      {previewRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl border border-gray-200">
            <div className="flex items-center justify-between">
              <div className="text-xs font-black uppercase tracking-wider text-gray-500">
                DharRide Notification Preview
              </div>
              <button
                type="button"
                onClick={() => setPreviewRecord(null)}
                className="p-1 rounded-lg text-gray-400 hover:text-[#111111]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-2xl border border-[#FFC107] bg-white p-4 space-y-2.5 shadow-sm">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-[#FFC107] text-[#111111] flex items-center justify-center font-black text-xs">
                    D
                  </div>
                  <span className="text-xs font-black text-[#111111]">
                    DharRide • Now
                  </span>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-[#FFC107]/25 text-[10px] font-bold text-[#111111]">
                  {getAudienceLabel(previewRecord.targetAudience)}
                </span>
              </div>

              <div className="text-sm font-black text-[#111111]">
                {previewRecord.title}
              </div>
              <p className="text-xs text-gray-600 leading-relaxed">
                {previewRecord.message}
              </p>

              <div className="pt-1 flex items-center justify-between text-[10px] text-gray-500">
                <span>{getTypeLabel(previewRecord.notificationType)}</span>
                {previewRecord.deepLink && (
                  <code className="bg-gray-100 px-1.5 py-0.5 rounded text-[#111111]">
                    {previewRecord.deepLink}
                  </code>
                )}
              </div>
            </div>

            <div className="text-[11px] text-gray-500 text-center">
              Preview only — actual delivery uses FCM once backend is connected.
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

