import React, { useEffect, useState } from 'react';
import { MessageSquare, X } from 'lucide-react';
import { adminService } from '../services/adminService';
import { ComplaintModel, ComplaintStatus } from '../types/dharride';
import { EmptyState, ErrorState, StatusBadge, TableSkeleton } from '../components/ui/CommonUI';

export const SupportPage: React.FC = () => {
  const [complaints, setComplaints] = useState<ComplaintModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | ComplaintStatus>('all');
  const [selected, setSelected] = useState<ComplaintModel | null>(null);
  const [notesInput, setNotesInput] = useState('');
  const [statusInput, setStatusInput] = useState<ComplaintStatus>('open');

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await adminService.getComplaints();
      setComplaints(data);
    } catch (err) {
      setComplaints([]);
      setSelected(null);
      setError(err instanceof Error ? err.message : 'Failed to load complaints');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const filtered = complaints.filter((c) => statusFilter === 'all' || c.status === statusFilter);

  const openDetail = (c: ComplaintModel) => {
    setSelected(c);
    setStatusInput(c.status);
    setNotesInput(c.adminNotes || '');
  };

  const handleSaveUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    try {
      await adminService.updateComplaint(selected.id, statusInput, notesInput.trim() || undefined);
      setSelected(null);
      await loadData();
    } catch (err) {
      setSelected(null);
      setError(err instanceof Error ? err.message : 'Unable to update complaint');
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-black text-[#111111]">Feedback & Support</h1>
        <p className="text-xs text-gray-500">
          Review customer and driver complaints, track resolution progress, and add admin notes
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {(['all', 'open', 'inReview', 'resolved', 'closed'] as const).map((s) => (
          <button
            key={s}
            onClick={() => setStatusFilter(s)}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition ${
              statusFilter === s
                ? 'bg-[#111111] text-[#FFC107]'
                : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-50'
            }`}
          >
            {s === 'all' ? 'All Tickets' : s === 'inReview' ? 'In Review' : s.charAt(0).toUpperCase() + s.slice(1)}
          </button>
        ))}
      </div>

      <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
        {loading ? (
          <TableSkeleton rows={4} />
        ) : error ? (
          <div className="p-4">
            <ErrorState message={error} onRetry={loadData} />
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState title="No support tickets found" subtitle="All feedback and support tickets are cleared." />
        ) : (
          <div className="divide-y divide-gray-100">
            {filtered.map((c) => (
              <div key={c.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-gray-50/70">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-black text-[#111111]">{c.id}</span>
                    <span className="px-2 py-0.5 text-[10px] font-bold uppercase rounded bg-gray-100 text-gray-700">
                      {c.userRole}
                    </span>
                    <span className="text-xs font-semibold text-gray-600">• {c.category}</span>
                    <StatusBadge status={c.status} />
                  </div>
                  <p className="text-xs text-[#111111] font-medium">{c.description}</p>
                  <div className="text-[11px] text-gray-500">
                    Reported by <strong>{c.userName}</strong> {c.rideId ? `• Ride ${c.rideId}` : ''} • {c.createdAt}
                  </div>
                </div>
                <button
                  onClick={() => openDetail(c)}
                  className="self-start sm:self-center shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FFC107] text-[#111111] text-xs font-bold hover:bg-[#E0A800]"
                >
                  <MessageSquare className="w-3.5 h-3.5" /> Update Status
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={handleSaveUpdate} className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-[#111111]">Update Ticket {selected.id}</h3>
              <button type="button" onClick={() => setSelected(null)} className="p-1.5 rounded-lg hover:bg-gray-100">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-gray-600 bg-gray-50 p-3 rounded-xl">{selected.description}</p>
            <div>
              <label className="block text-xs font-bold mb-1">Status</label>
              <select
                value={statusInput}
                onChange={(e) => setStatusInput(e.target.value as ComplaintStatus)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 bg-white font-semibold"
              >
                <option value="open">Open</option>
                <option value="inReview">In Review</option>
                <option value="resolved">Resolved</option>
                <option value="closed">Closed</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">Admin Resolution Notes</label>
              <textarea
                rows={3}
                value={notesInput}
                onChange={(e) => setNotesInput(e.target.value)}
                placeholder="Add internal notes or resolution summary..."
                className="w-full p-3 text-xs rounded-xl border border-gray-200 focus:outline-none focus:border-[#111111]"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setSelected(null)} className="px-4 py-2 text-xs font-bold rounded-xl border border-gray-200">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-bold rounded-xl bg-[#111111] text-[#FFC107]">
                Save Update
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

