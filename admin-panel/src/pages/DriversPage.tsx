import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  FileText,
  Lock,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { adminService } from '../services/adminService';
import { DriverDocumentItem, DriverModel, DriverVerificationStatus, RideModel } from '../types/dharride';
import { EmptyState, ErrorState, Pagination, StatusBadge, TableSkeleton } from '../components/ui/CommonUI';

const PAGE_SIZE = 8;

const DOCUMENT_LABELS: Record<string, string> = {
  aadhaarFront: 'Aadhaar Card – Front Side',
  aadhaarBack: 'Aadhaar Card – Back Side',
  drivingLicenceFront: 'Driving Licence – Front Side',
  drivingLicenceBack: 'Driving Licence – Back Side',
  rcBook: 'Vehicle RC Book',
  driverPhoto: 'Driver Profile Photo',
  driverProfilePhoto: 'Driver Profile Photo',
};

const isDriverSuspended = (driver: DriverModel): boolean =>
  Boolean(driver.isSuspended) || driver.verificationStatus === 'suspended';

export const DriversPage: React.FC = () => {
  const [drivers, setDrivers] = useState<DriverModel[]>([]);
  const [rides, setRides] = useState<RideModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [tab, setTab] = useState<'all' | DriverVerificationStatus>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [selectedDriver, setSelectedDriver] = useState<DriverModel | null>(null);
  const [previewDoc, setPreviewDoc] = useState<{ label: string; url: string; fileName: string } | null>(null);
  const [rejectModalDriver, setRejectModalDriver] = useState<DriverModel | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [actionLoading, setActionLoading] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [d, r] = await Promise.all([adminService.getDrivers(), adminService.getRides()]);
      setDrivers(d);
      setRides(r);
      if (selectedDriver) {
        const refreshed = d.find((item) => item.id === selectedDriver.id) || null;
        setSelectedDriver(refreshed);
      }
    } catch (err) {
      setDrivers([]);
      setRides([]);
      setSelectedDriver(null);
      setPreviewDoc(null);
      setError(err instanceof Error ? err.message : 'Failed to load drivers');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const filtered = useMemo(() => {
    return drivers.filter((d) => {
      const suspended = isDriverSuspended(d);
      const matchesTab =
        tab === 'all' ||
        (tab === 'suspended'
          ? suspended
          : tab === 'approved'
            ? d.verificationStatus === 'approved' && !suspended
            : d.verificationStatus === tab);
      const q = search.trim().toLowerCase();
      const matchesSearch =
        !q ||
        d.name.toLowerCase().includes(q) ||
        d.phone.includes(q) ||
        d.autoNumber.toLowerCase().includes(q);
      return matchesTab && matchesSearch;
    });
  }, [drivers, tab, search]);

  const totalPages = Math.ceil(filtered.length / PAGE_SIZE);
  const paginated = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const handleApprove = async (driver: DriverModel) => {
    setActionLoading(true);
    try {
      await adminService.approveDriver(driver.id);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to approve driver');
    } finally {
      setActionLoading(false);
    }
  };

  const handleRejectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectModalDriver || !rejectReason.trim()) return;
    setActionLoading(true);
    try {
      await adminService.rejectDriver(rejectModalDriver.id, rejectReason.trim());
      setRejectModalDriver(null);
      setRejectReason('');
      await loadData();
    } catch (err) {
      setRejectModalDriver(null);
      setError(err instanceof Error ? err.message : 'Unable to reject driver');
    } finally {
      setActionLoading(false);
    }
  };

  const handleToggleSuspend = async (driver: DriverModel) => {
    setActionLoading(true);
    try {
      const shouldSuspend = !isDriverSuspended(driver);
      await adminService.setDriverSuspension(driver.id, shouldSuspend);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update driver suspension');
    } finally {
      setActionLoading(false);
    }
  };

  const handleOpenSecureDoc = async (driver: DriverModel, label: string, item: DriverDocumentItem) => {
    try {
      const signedUrl = await adminService.getDriverDocumentUrl(driver.id, item.secureStorageKey);
      setPreviewDoc({ label, url: signedUrl, fileName: item.fileName });
    } catch (err) {
      setPreviewDoc(null);
      setError(err instanceof Error ? err.message : 'Access denied while loading document');
    }
  };

  const driverRides = useMemo(() => {
    if (!selectedDriver) return [];
    return rides.filter((r) => r.driverId === selectedDriver.id);
  }, [rides, selectedDriver]);

  const tabs: { key: 'all' | DriverVerificationStatus; label: string }[] = [
    { key: 'all', label: `All Drivers (${drivers.length})` },
    { key: 'pending', label: `Pending (${drivers.filter((d) => d.verificationStatus === 'pending').length})` },
    { key: 'approved', label: `Approved (${drivers.filter((d) => d.verificationStatus === 'approved' && !isDriverSuspended(d)).length})` },
    { key: 'rejected', label: `Rejected (${drivers.filter((d) => d.verificationStatus === 'rejected').length})` },
    { key: 'suspended', label: `Suspended (${drivers.filter((d) => isDriverSuspended(d)).length})` },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-black text-[#111111]">Driver & KYC Management</h1>
        <p className="text-xs text-gray-500">
          Review driver registrations, inspect encrypted KYC documents, and approve or reject applications
        </p>
      </div>

      {/* Status Tabs */}
      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => {
              setTab(t.key);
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

      {/* Search */}
      <div className="bg-white p-4 rounded-2xl border border-gray-200">
        <div className="relative">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search by driver name, mobile, or vehicle number..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-gray-200 focus:outline-none focus:border-[#111111]"
          />
        </div>
      </div>

      {/* Drivers Table */}
      <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
        {loading ? (
          <TableSkeleton />
        ) : error ? (
          <div className="p-4">
            <ErrorState message={error} onRetry={loadData} />
          </div>
        ) : paginated.length === 0 ? (
          <EmptyState title="No drivers in this category" subtitle="Adjust your filter or search query." />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-200 text-[11px] font-bold uppercase text-gray-500">
                    <th className="py-3 px-4">Driver</th>
                    <th className="py-3 px-4">Vehicle No.</th>
                    <th className="py-3 px-4">Availability</th>
                    <th className="py-3 px-4">Rides / Rating</th>
                    <th className="py-3 px-4">KYC Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-xs">
                  {paginated.map((d) => (
                    <tr key={d.id} className="hover:bg-gray-50/70">
                      <td className="py-3 px-4">
                        <div className="font-bold text-[#111111]">{d.name}</div>
                        <div className="text-[11px] text-gray-500">+91 {d.phone}</div>
                      </td>
                      <td className="py-3 px-4 font-mono font-bold text-[#111111]">{d.autoNumber}</td>
                      <td className="py-3 px-4">
                        <StatusBadge status={d.availability} />
                      </td>
                      <td className="py-3 px-4">
                        <span className="font-bold">{d.totalRides}</span> rides • ⭐ {d.rating.toFixed(1)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap gap-1">
                          <StatusBadge status={d.verificationStatus} />
                          {d.isSuspended && d.verificationStatus !== 'suspended' && (
                            <StatusBadge status="suspended" />
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          onClick={() => setSelectedDriver(d)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FFC107] text-[#111111] font-bold hover:bg-[#E0A800]"
                        >
                          <Eye className="w-3.5 h-3.5" /> Inspect & Manage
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

      {/* Driver Detail & Secure KYC Drawer */}
      {selectedDriver && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40">
          <div className="w-full max-w-2xl bg-white h-full overflow-y-auto p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-gray-100">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-black text-[#111111]">{selectedDriver.name}</h2>
                  <StatusBadge status={selectedDriver.verificationStatus} />
                  {selectedDriver.isSuspended &&
                    selectedDriver.verificationStatus !== 'suspended' && (
                      <StatusBadge status="suspended" />
                    )}
                </div>
                <p className="text-xs text-gray-500 mt-0.5">
                  +91 {selectedDriver.phone} • {selectedDriver.autoNumber} • UPI: {selectedDriver.upiId || 'Not set'}
                </p>
              </div>
              <button onClick={() => setSelectedDriver(null)} className="p-2 rounded-xl hover:bg-gray-100">
                <X className="w-5 h-5" />
              </button>
            </div>

            {selectedDriver.rejectionReason && (
              <div className="mt-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
                <strong>Rejection Reason:</strong> {selectedDriver.rejectionReason}
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex flex-wrap gap-2.5 mt-4 pb-4 border-b border-gray-100">
              {selectedDriver.verificationStatus !== 'approved' && (
                <button
                  disabled={actionLoading}
                  onClick={() => handleApprove(selectedDriver)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" /> Approve Driver
                </button>
              )}
              {selectedDriver.verificationStatus !== 'rejected' && (
                <button
                  disabled={actionLoading}
                  onClick={() => setRejectModalDriver(selectedDriver)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700 disabled:opacity-50"
                >
                  <XCircle className="w-4 h-4" /> Reject Application
                </button>
              )}
              {(selectedDriver.verificationStatus === 'approved' ||
                isDriverSuspended(selectedDriver)) && (
                <button
                  disabled={actionLoading}
                  onClick={() => handleToggleSuspend(selectedDriver)}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold ${
                    isDriverSuspended(selectedDriver)
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border border-amber-200'
                  }`}
                >
                  {isDriverSuspended(selectedDriver) ? (
                    <>
                      <ShieldCheck className="w-4 h-4" /> Reactivate Driver
                    </>
                  ) : (
                    <>
                      <ShieldAlert className="w-4 h-4" /> Suspend Driver
                    </>
                  )}
                </button>
              )}
            </div>

            {/* Secure KYC Document Vault */}
            <div className="mt-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-bold uppercase text-gray-500 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-[#111111]" />
                  Secure Verification Documents (6 Required)
                </h3>
                {selectedDriver.documents?.documentConsentGiven && (
                  <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">
                    Consent Signed ✓
                  </span>
                )}
              </div>

              {!selectedDriver.documents ? (
                <p className="text-xs text-gray-500 p-4 rounded-xl bg-gray-50 text-center">
                  No KYC documents attached for this legacy seed driver.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(['aadhaarFront', 'aadhaarBack', 'drivingLicenceFront', 'drivingLicenceBack', 'rcBook', 'driverPhoto'] as const).map(
                    (key) => {
                      const doc = selectedDriver.documents?.[key];
                      const label = DOCUMENT_LABELS[key];
                      return (
                        <div key={key} className="p-3 rounded-xl border border-gray-200 bg-gray-50/50 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-[#111111] truncate">{label}</div>
                            <div className="text-[11px] text-gray-500 truncate">
                              {doc ? `${doc.fileName} (${Math.round(doc.fileSizeBytes / 1024)} KB)` : 'Not uploaded'}
                            </div>
                          </div>
                          {doc && (
                            <button
                              onClick={() => handleOpenSecureDoc(selectedDriver, label, doc)}
                              className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#111111] text-[#FFC107] text-[11px] font-bold"
                            >
                              <FileText className="w-3.5 h-3.5" /> View
                            </button>
                          )}
                        </div>
                      );
                    }
                  )}
                </div>
              )}
            </div>

            {/* Driver Ride History */}
            <div className="mt-6">
              <h3 className="text-xs font-bold uppercase text-gray-500 mb-3">
                Assigned Ride History ({driverRides.length})
              </h3>
              {driverRides.length === 0 ? (
                <p className="text-xs text-gray-500 p-4 bg-gray-50 rounded-xl text-center">No rides recorded yet.</p>
              ) : (
                <div className="space-y-2">
                  {driverRides.map((r) => (
                    <div key={r.id} className="p-3 rounded-xl border border-gray-200 text-xs flex items-center justify-between">
                      <div>
                        <div className="font-bold text-[#111111]">{r.id} • {r.customerName}</div>
                        <div className="text-gray-500">{r.pickup.placeName} → {r.destination.placeName}</div>
                      </div>
                      <div className="text-right">
                        <StatusBadge status={r.status} />
                        <div className="font-bold mt-1">₹{r.finalFare ?? r.suggestedFare}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Mandatory Rejection Reason Modal */}
      {rejectModalDriver && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={handleRejectSubmit} className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl">
            <h3 className="text-base font-black text-[#111111]">Reject Driver Application</h3>
            <p className="text-xs text-gray-500 mt-1">
              Provide a clear rejection reason for <strong>{rejectModalDriver.name}</strong> (mandatory).
            </p>
            <textarea
              required
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Enter reason for rejection..."
              className="w-full mt-3 p-3 text-xs rounded-xl border border-gray-200 focus:outline-none focus:border-[#111111]"
            />
            <div className="flex justify-end gap-2 mt-4">
              <button
                type="button"
                onClick={() => setRejectModalDriver(null)}
                className="px-4 py-2 text-xs font-bold rounded-xl border border-gray-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!rejectReason.trim() || actionLoading}
                className="px-4 py-2 text-xs font-bold rounded-xl bg-red-600 text-white disabled:opacity-50"
              >
                Confirm Rejection
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Secure Document Preview Modal */}
      {previewDoc && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between px-5 py-3.5 bg-[#111111] text-white">
              <div>
                <div className="text-sm font-bold">{previewDoc.label}</div>
                <div className="text-[11px] text-gray-400">{previewDoc.fileName} • Authenticated Admin Session</div>
              </div>
              <button onClick={() => setPreviewDoc(null)} className="p-1.5 rounded-lg hover:bg-white/10">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 bg-gray-100 flex items-center justify-center">
              <img src={previewDoc.url} alt={previewDoc.label} className="max-h-[65vh] rounded-xl border border-gray-200 bg-white" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

