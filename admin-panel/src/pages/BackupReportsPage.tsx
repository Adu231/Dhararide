import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CalendarClock,
  Car,
  CheckCircle2,
  CreditCard,
  Database,
  Download,
  FileSpreadsheet,
  History,
  Lock,
  MessageSquareWarning,
  Navigation,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldAlert,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { adminService } from '../services/adminService';
import {
  BackupAuditLog,
  BackupRecord,
  BackupScheduleConfig,
  ReportEntityType,
} from '../types/dharride';
import { exportRowsToExcel } from '../utils/excelExport';
import { EmptyState, ErrorState, Pagination, StatusBadge, TableSkeleton } from '../components/ui/CommonUI';

const PAGE_SIZE = 6;

const EXPORT_ITEMS: {
  type: ReportEntityType;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { type: 'customers', label: 'Customers', description: 'Names, phones, language & account status', icon: Users },
  { type: 'drivers', label: 'Drivers', description: 'Vehicle no., KYC status, rides & earnings (no Aadhaar/DL files)', icon: Car },
  { type: 'rides', label: 'Rides', description: 'Routes, passengers, agreed fares & timestamps', icon: Navigation },
  { type: 'payments', label: 'Payments & Transactions', description: 'Cash/UPI records & 0% commission summary', icon: CreditCard },
  { type: 'complaints', label: 'Complaints & Support', description: 'Tickets, categories, status & admin notes', icon: MessageSquareWarning },
  { type: 'notifications', label: 'Notifications', description: 'Platform alerts & read/unread logs', icon: Bell },
  { type: 'settings', label: 'App Settings & Configs', description: 'Platform rules, language & schedule config', icon: Settings },
];

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(2)} ${sizes[i]}`;
}

export const BackupReportsPage: React.FC = () => {
  const { isLiveBackend } = useAuth();

  // Excel Export state
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [exportingType, setExportingType] = useState<ReportEntityType | null>(null);
  const [exportFeedback, setExportFeedback] = useState<{ kind: 'success' | 'info' | 'error'; message: string } | null>(null);

  // Database Backup state
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [schedule, setSchedule] = useState<BackupScheduleConfig | null>(null);
  const [auditLogs, setAuditLogs] = useState<BackupAuditLog[]>([]);
  const [loadingBackups, setLoadingBackups] = useState(true);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [creatingBackup, setCreatingBackup] = useState(false);

  // Backup History filters & pagination
  const [typeFilter, setTypeFilter] = useState<'all' | 'manual' | 'scheduled'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'completed' | 'in_progress' | 'failed'>('all');
  const [page, setPage] = useState(1);

  // Restore Modal state
  const [restoreTarget, setRestoreTarget] = useState<BackupRecord | null>(null);
  const [restoreConfirmText, setRestoreConfirmText] = useState('');
  const [restoring, setRestoring] = useState(false);
  const [backupActionMsg, setBackupActionMsg] = useState<{ kind: 'success' | 'error'; message: string } | null>(null);

  const loadBackupData = async () => {
    setLoadingBackups(true);
    setBackupError(null);
    try {
      const [bList, sched, logs] = await Promise.all([
        adminService.getBackups(),
        adminService.getBackupSchedule(),
        adminService.getBackupAuditLogs(),
      ]);
      setBackups(bList);
      setSchedule(sched);
      setAuditLogs(logs);
    } catch (err) {
      setBackups([]);
      setSchedule(null);
      setAuditLogs([]);
      setRestoreTarget(null);
      setBackupError(err instanceof Error ? err.message : 'Failed to load backup history');
    } finally {
      setLoadingBackups(false);
    }
  };

  useEffect(() => {
    loadBackupData();
  }, []);

  const handleExportExcel = async (type: ReportEntityType) => {
    setExportingType(type);
    setExportFeedback(null);
    try {
      const rows = await adminService.getReportRows(type, startDate || undefined, endDate || undefined);
      const res = exportRowsToExcel(type, rows, startDate || undefined, endDate || undefined);
      if (!res.exported) {
        setExportFeedback({
          kind: 'info',
          message: `No ${type} records found for the selected date range. Empty report was not downloaded.`,
        });
      } else {
        setExportFeedback({
          kind: 'success',
          message: `Exported ${res.count} record(s) to ${res.fileName} (sensitive PII & tokens excluded).`,
        });
      }
    } catch (err) {
      setExportFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Failed to export Excel report',
      });
    } finally {
      setExportingType(null);
    }
  };

  const handleManualBackup = async () => {
    setCreatingBackup(true);
    setBackupActionMsg(null);
    try {
      const created = await adminService.triggerManualBackup();
      setBackupActionMsg({
        kind: 'success',
        message: `Backup ${created.id} confirmed by backend (${formatBytes(created.sizeBytes)}).`,
      });
      await loadBackupData();
    } catch (err) {
      setBackupActionMsg({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Backup creation failed',
      });
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleDownloadBackup = async (backup: BackupRecord) => {
    setBackupActionMsg(null);
    try {
      const signedUrl = await adminService.getBackupDownloadUrl(backup.id);
      window.open(signedUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setBackupActionMsg({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Failed to generate secure download link',
      });
    }
  };

  const handleConfirmRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restoreTarget || restoreConfirmText !== 'RESTORE') return;
    setRestoring(true);
    setBackupActionMsg(null);
    try {
      const res = await adminService.restoreBackup(restoreTarget.id, restoreConfirmText);
      setBackupActionMsg({
        kind: 'success',
        message: `Database restored from ${restoreTarget.id}. Pre-restore safety snapshot saved as ${res.safetyBackupId}.`,
      });
      setRestoreTarget(null);
      setRestoreConfirmText('');
      await loadBackupData();
    } catch (err) {
      setBackupActionMsg({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Database restore failed',
      });
    } finally {
      setRestoring(false);
    }
  };

  const filteredBackups = useMemo(() => {
    return backups.filter((b) => {
      const matchesType = typeFilter === 'all' || b.type === typeFilter;
      const matchesStatus = statusFilter === 'all' || b.status === statusFilter;
      return matchesType && matchesStatus;
    });
  }, [backups, typeFilter, statusFilter]);

  const totalPages = Math.ceil(filteredBackups.length / PAGE_SIZE);
  const paginatedBackups = filteredBackups.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div>
        <h1 className="text-xl font-black text-[#111111]">Data Backup &amp; Reports</h1>
        <p className="text-xs text-gray-500">
          Export sanitized Excel (.xlsx) reports, manage MongoDB Atlas backups, and review restore audit logs
        </p>
      </div>

      {/* SECTION 1: EXCEL REPORTS EXPORT */}
      <section className="bg-white rounded-2xl border border-gray-200 p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-gray-100">
          <div>
            <h2 className="text-sm font-black text-[#111111] flex items-center gap-2">
              <FileSpreadsheet className="w-4.5 h-4.5 text-emerald-700" />
              Excel (.xlsx) Reports Export
            </h2>
            <p className="text-xs text-gray-500 mt-0.5">
              Includes Report Metadata sheet &amp; readable headers. Aadhaar, OTPs, passwords, and tokens are never exported.
            </p>
          </div>

          {/* Date Range Filters */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="font-semibold text-gray-600">From:</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="px-2.5 py-1.5 rounded-xl border border-gray-200 bg-white"
            />
            <label className="font-semibold text-gray-600">To:</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="px-2.5 py-1.5 rounded-xl border border-gray-200 bg-white"
            />
            {(startDate || endDate) && (
              <button
                onClick={() => {
                  setStartDate('');
                  setEndDate('');
                }}
                className="px-2.5 py-1.5 rounded-xl border border-gray-200 font-bold hover:bg-gray-50"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {exportFeedback && (
          <div
            className={`p-3 rounded-xl text-xs font-medium flex items-center gap-2 border ${
              exportFeedback.kind === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : exportFeedback.kind === 'error'
                ? 'bg-red-50 border-red-200 text-red-800'
                : 'bg-amber-50 border-amber-200 text-amber-800'
            }`}
          >
            {exportFeedback.kind === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{exportFeedback.message}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {EXPORT_ITEMS.map((item) => {
            const Icon = item.icon;
            const isBusy = exportingType === item.type;
            return (
              <div
                key={item.type}
                className="p-4 rounded-2xl border border-gray-200 bg-gray-50/40 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-center gap-2 mb-1.5">
                    <div className="w-8 h-8 rounded-xl bg-[#FFF8E1] border border-[#FFC107]/40 flex items-center justify-center text-[#111111]">
                      <Icon className="w-4 h-4" />
                    </div>
                    <h3 className="text-xs font-bold text-[#111111]">{item.label}</h3>
                  </div>
                  <p className="text-[11px] text-gray-500 leading-relaxed">{item.description}</p>
                </div>

                <button
                  disabled={exportingType !== null}
                  onClick={() => handleExportExcel(item.type)}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#111111] text-[#FFC107] text-xs font-bold hover:bg-black/85 disabled:opacity-50 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  {isBusy ? 'Generating .xlsx...' : 'Export .xlsx'}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* SECTION 2: FULL DATABASE BACKUP & AUTOMATIC DAILY SCHEDULE */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white rounded-2xl border border-gray-200 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-black text-[#111111] flex items-center gap-2">
                <Database className="w-4.5 h-4.5 text-[#111111]" />
                Full MongoDB Atlas Database Backup
              </h2>
              <p className="text-xs text-gray-500 mt-0.5">
                Restorable encrypted archive of all collections stored in external object storage (S3 / R2 / GCS).
              </p>
            </div>
            <button
              disabled={!isLiveBackend || creatingBackup}
              onClick={handleManualBackup}
              className="shrink-0 inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#FFC107] text-[#111111] text-xs font-black hover:bg-[#E0A800] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${creatingBackup ? 'animate-spin' : ''}`} />
              {creatingBackup ? 'Running Backup...' : 'Create Manual Backup'}
            </button>
          </div>

          {!isLiveBackend && (
            <div className="p-4 rounded-2xl bg-[#FFF8E1] border border-[#FFC107] text-xs text-[#111111] space-y-2">
              <div className="font-bold flex items-center gap-1.5">
                <Lock className="w-4 h-4" />
                Backend &amp; External Storage Configuration Required
              </div>
              <p className="text-gray-700 leading-relaxed">
                Database backups and restores cannot execute from the browser and are disabled until a live backend URL is configured in{' '}
                <code className="bg-white/80 px-1 rounded font-mono">VITE_API_BASE_URL</code>. Required backend infrastructure:
              </p>
              <ul className="list-disc pl-5 text-gray-700 space-y-0.5">
                <li><strong>MongoDB Atlas URI / mongodump</strong> configured exclusively on the backend server.</li>
                <li><strong>Encrypted External Bucket</strong> (AWS S3 / Cloudflare R2 / GCS) separate from primary DB.</li>
                <li><strong>Signed Download URLs</strong> &amp; server-side Admin role enforcement (see <code className="font-mono">BACKEND_API_SPEC.md</code>).</li>
              </ul>
            </div>
          )}

          {backupActionMsg && (
            <div
              className={`p-3 rounded-xl text-xs font-medium border ${
                backupActionMsg.kind === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              {backupActionMsg.message}
            </div>
          )}
        </div>

        {/* Automatic Daily Backup Schedule Card */}
        <div className="bg-white rounded-2xl border border-gray-200 p-5 flex flex-col justify-between space-y-3">
          <div>
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-sm font-black text-[#111111] flex items-center gap-2">
                <CalendarClock className="w-4.5 h-4.5 text-[#111111]" />
                Automatic Daily Backup
              </h2>
              <StatusBadge status={isLiveBackend && schedule?.enabled ? 'active' : 'pending'} />
            </div>
            <p className="text-xs text-gray-500">
              Scheduled strictly on the backend server (never in browser tabs) with idempotency lock to prevent duplicate runs.
            </p>
          </div>

          <div className="p-3 rounded-xl bg-gray-50 border border-gray-100 text-xs space-y-1.5">
            <div className="flex justify-between">
              <span className="text-gray-500">Schedule Time</span>
              <span className="font-bold text-[#111111]">02:00 AM IST</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">Cron / Timezone</span>
              <span className="font-mono font-semibold text-[#111111]">0 2 * * * (Asia/Kolkata)</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">Last Automated Run</span>
              <span className="font-semibold text-[#111111]">
                {schedule?.lastRunAt || (isLiveBackend ? 'Pending first run' : 'Backend not connected')}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 3: BACKUP HISTORY TABLE */}
      <section className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
        <div className="p-4 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="w-4.5 h-4.5 text-[#111111]" />
            <h2 className="text-sm font-black text-[#111111]">Backup History</h2>
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <select
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value as typeof typeFilter);
                setPage(1);
              }}
              className="px-3 py-1.5 rounded-xl border border-gray-200 bg-white font-semibold"
            >
              <option value="all">All Types</option>
              <option value="scheduled">Scheduled (02:00 AM IST)</option>
              <option value="manual">Manual</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as typeof statusFilter);
                setPage(1);
              }}
              className="px-3 py-1.5 rounded-xl border border-gray-200 bg-white font-semibold"
            >
              <option value="all">All Statuses</option>
              <option value="completed">Completed</option>
              <option value="in_progress">In Progress</option>
              <option value="failed">Failed</option>
            </select>
          </div>
        </div>

        {loadingBackups ? (
          <TableSkeleton rows={4} />
        ) : backupError ? (
          <div className="p-4">
            <ErrorState message={backupError} onRetry={loadBackupData} />
          </div>
        ) : paginatedBackups.length === 0 ? (
          <EmptyState
            title={isLiveBackend ? 'No backups recorded yet' : 'No live backup history available'}
            subtitle={
              isLiveBackend
                ? 'Trigger a manual backup or wait for the 02:00 AM IST scheduled job.'
                : 'Connect a live backend via VITE_API_BASE_URL to view verified MongoDB Atlas backup archives.'
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-200 text-[11px] font-bold uppercase text-gray-500">
                    <th className="py-3 px-4">Backup ID</th>
                    <th className="py-3 px-4">Date &amp; Time</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4">File Size</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-xs">
                  {paginatedBackups.map((b) => (
                    <tr key={b.id} className="hover:bg-gray-50/70">
                      <td className="py-3 px-4 font-mono font-bold text-[#111111]">{b.id}</td>
                      <td className="py-3 px-4 text-gray-600">{b.createdAt}</td>
                      <td className="py-3 px-4 capitalize font-semibold">{b.type}</td>
                      <td className="py-3 px-4 font-medium">{formatBytes(b.sizeBytes)}</td>
                      <td className="py-3 px-4">
                        <StatusBadge status={b.status === 'in_progress' ? 'inProgress' : b.status === 'failed' ? 'rejected' : 'completed'} />
                      </td>
                      <td className="py-3 px-4 text-right space-x-2">
                        <button
                          disabled={b.status !== 'completed'}
                          onClick={() => handleDownloadBackup(b)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-gray-200 font-semibold hover:bg-gray-100 disabled:opacity-40"
                        >
                          <Download className="w-3.5 h-3.5" /> Download
                        </button>
                        <button
                          disabled={b.status !== 'completed'}
                          onClick={() => {
                            setRestoreTarget(b);
                            setRestoreConfirmText('');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-50 text-red-700 font-semibold hover:bg-red-100 disabled:opacity-40"
                        >
                          <RotateCcw className="w-3.5 h-3.5" /> Restore
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} totalPages={totalPages} totalItems={filteredBackups.length} onPageChange={setPage} />
          </>
        )}
      </section>

      {/* SECTION 4: RESTORE AUDIT LOG */}
      <section className="bg-white rounded-2xl border border-gray-200 p-5">
        <h2 className="text-sm font-black text-[#111111] mb-3">Backup &amp; Restore Audit Log</h2>
        {auditLogs.length === 0 ? (
          <p className="text-xs text-gray-500 py-4 text-center bg-gray-50 rounded-xl">
            {isLiveBackend ? 'No backup or restore audit events yet.' : 'Audit logs will stream from the backend once connected.'}
          </p>
        ) : (
          <div className="divide-y divide-gray-100 text-xs">
            {auditLogs.map((log) => (
              <div key={log.id} className="py-2.5 flex items-center justify-between gap-4">
                <div>
                  <span className="font-bold text-[#111111]">{log.action}</span> • Backup{' '}
                  <code className="font-mono">{log.backupId}</code> by <strong>{log.adminName}</strong>
                  <div className="text-gray-500">{log.details}</div>
                </div>
                <span className="text-gray-400 shrink-0">{log.timestamp}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* CONTROLLED RESTORE CONFIRMATION MODAL */}
      {restoreTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form onSubmit={handleConfirmRestore} className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-red-700">
                <ShieldAlert className="w-5 h-5" />
                <h3 className="text-base font-black">Confirm Database Restore</h3>
              </div>
              <button type="button" onClick={() => setRestoreTarget(null)} className="p-1.5 rounded-lg hover:bg-gray-100">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 space-y-1.5">
              <p className="font-bold">WARNING: This operation will overwrite current database records!</p>
              <p>
                Before restoring backup <code className="font-mono font-bold">{restoreTarget.id}</code> ({restoreTarget.createdAt}),
                the backend will automatically capture and store a separate pre-restore safety backup of the current database.
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#111111] mb-1.5">
                Type <code className="bg-gray-100 px-1.5 py-0.5 rounded font-mono">RESTORE</code> to confirm:
              </label>
              <input
                type="text"
                required
                value={restoreConfirmText}
                onChange={(e) => setRestoreConfirmText(e.target.value)}
                placeholder="RESTORE"
                className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-gray-200 focus:outline-none focus:border-red-600"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRestoreTarget(null)}
                className="px-4 py-2 text-xs font-bold rounded-xl border border-gray-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={restoreConfirmText !== 'RESTORE' || restoring}
                className="px-4 py-2 text-xs font-bold rounded-xl bg-red-600 text-white disabled:opacity-50"
              >
                {restoring ? 'Restoring Database...' : 'Execute Controlled Restore'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

