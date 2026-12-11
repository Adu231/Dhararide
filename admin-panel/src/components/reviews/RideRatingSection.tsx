import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  Flag,
  Lock,
  MessageSquareText,
  Star,
  X,
} from 'lucide-react';
import { adminService } from '../../services/adminService';
import { ReviewModerationStatus, RideModel } from '../../types/dharride';
import {
  formatModerationStatusLabel,
  getEffectiveModerationStatus,
  hasSubmittedRating,
} from '../../utils/rideRatings';
import { StatusBadge } from '../ui/CommonUI';

export const StarRatingBadge: React.FC<{
  rating?: number;
  compact?: boolean;
}> = ({ rating, compact = false }) => {
  if (typeof rating !== 'number' || !Number.isFinite(rating) || rating < 1) {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-gray-100 text-gray-500 border border-gray-200">
        Unrated
      </span>
    );
  }

  const clamped = Math.max(1, Math.min(5, Math.round(rating)));

  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-[#FFF8E1] text-[#111111] border border-[#FFC107]/60">
      <Star className="w-3 h-3 fill-[#FFC107] text-[#111111]" />
      <span>{clamped}/5</span>
      {!compact && (
        <span className="text-[10px] font-semibold text-gray-600">
          ({clamped === 1 ? 'Star' : 'Stars'})
        </span>
      )}
    </span>
  );
};

interface ModerationDialogProps {
  ride: RideModel;
  targetStatus: ReviewModerationStatus;
  onClose: () => void;
  onConfirmed: (updatedRide: RideModel) => void;
}

export const RideRatingModerationModal: React.FC<ModerationDialogProps> = ({
  ride,
  targetStatus,
  onClose,
  onConfirmed,
}) => {
  const [note, setNote] = useState(ride.reviewModerationNote || '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const currentStatus = getEffectiveModerationStatus(ride) || 'visible';
  const requiresNote = targetStatus === 'flagged' || targetStatus === 'hidden';

  const actionTitle =
    targetStatus === 'hidden'
      ? 'Hide Customer Review'
      : targetStatus === 'flagged'
      ? 'Flag Review for Admin Follow-up'
      : 'Restore / Publish Review';

  const actionDesc =
    targetStatus === 'hidden'
      ? 'This marks the review as Hidden from public driver display while preserving the immutable original rating record for audit.'
      : targetStatus === 'flagged'
      ? 'This flags the review for further quality review without altering the customer rating or comment.'
      : 'This restores the review status to Published visibility.';

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    if (requiresNote && note.trim().length < 4) {
      setError('Please enter a short moderation reason (at least 4 characters).');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const updated = await adminService.moderateRideReview(
        ride.id,
        targetStatus,
        note.trim() || undefined
      );
      onConfirmed(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to apply moderation status.');
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="moderation-dialog-title"
    >
      <div className="w-full max-w-md bg-white rounded-2xl border border-gray-200 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div>
            <h3
              id="moderation-dialog-title"
              className="text-sm font-black text-[#111111]"
            >
              {actionTitle}
            </h3>
            <p className="text-[11px] text-gray-500 mt-0.5">
              Ride {ride.id} • {formatModerationStatusLabel(currentStatus)} →{' '}
              {formatModerationStatusLabel(targetStatus)}
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="p-5 space-y-4 text-xs">
          <p className="text-gray-600 leading-relaxed">{actionDesc}</p>

          <div className="p-3 rounded-xl bg-gray-50 border border-gray-200 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-[#111111]">Original Customer Rating</span>
              <StarRatingBadge rating={ride.ratingGiven} />
            </div>
            <p className="text-gray-700 italic">
              {ride.ratingComment && ride.ratingComment.trim().length > 0
                ? `"${ride.ratingComment}"`
                : 'No written review comment provided.'}
            </p>
            <div className="flex items-center gap-1.5 text-[10px] text-gray-500 pt-1">
              <Lock className="w-3 h-3 shrink-0" />
              <span>Original rating score and review text remain immutable.</span>
            </div>
          </div>

          {error && (
            <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block font-bold text-[#111111] mb-1">
              Moderation Reason / Audit Note {requiresNote ? '*' : '(Optional)'}
            </label>
            <textarea
              rows={3}
              value={note}
              disabled={submitting}
              onChange={(e) => {
                setNote(e.target.value);
                if (error) setError(null);
              }}
              placeholder={
                requiresNote
                  ? 'Explain why this review is being flagged or hidden...'
                  : 'Optional note for moderation audit history...'
              }
              className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 focus:outline-none focus:border-[#111111]"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-gray-200 text-xs font-bold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={`px-4 py-2 rounded-xl text-xs font-black transition disabled:opacity-50 ${
                targetStatus === 'hidden'
                  ? 'bg-red-600 text-white hover:bg-red-700'
                  : targetStatus === 'flagged'
                  ? 'bg-amber-500 text-[#111111] hover:bg-amber-400'
                  : 'bg-[#111111] text-[#FFC107] hover:bg-black/90'
              }`}
            >
              {submitting ? 'Updating...' : 'Confirm Action'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface RideRatingPanelProps {
  ride: RideModel;
  onModerated: (updatedRide: RideModel) => void;
}

export const RideRatingPanel: React.FC<RideRatingPanelProps> = ({
  ride,
  onModerated,
}) => {
  const [pendingTarget, setPendingTarget] =
    useState<ReviewModerationStatus | null>(null);

  if (!hasSubmittedRating(ride)) {
    return (
      <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200 text-xs space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="font-extrabold text-[#111111] flex items-center gap-1.5">
            <Star className="w-4 h-4 text-gray-400" />
            Customer Rating &amp; Review
          </span>
          <StarRatingBadge rating={undefined} />
        </div>
        <p className="text-gray-500">
          No customer rating has been submitted for this ride.
        </p>
      </div>
    );
  }

  const effectiveStatus = getEffectiveModerationStatus(ride) || 'visible';
  const filledStars = Math.max(1, Math.min(5, Math.round(ride.ratingGiven!)));

  return (
    <>
      <div className="p-4 rounded-2xl bg-[#FFFBEB] border border-[#FFC107]/50 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-extrabold text-[#111111]">
            <Star className="w-4 h-4 fill-[#FFC107] text-[#111111]" />
            <span>Customer Rating &amp; Review</span>
          </div>
          <StatusBadge status={effectiveStatus} />
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-0.5" aria-label={`${filledStars} out of 5 stars`}>
            {[1, 2, 3, 4, 5].map((star) => (
              <Star
                key={star}
                className={`w-4 h-4 ${
                  star <= filledStars
                    ? 'fill-[#FFC107] text-[#111111]'
                    : 'text-gray-300'
                }`}
              />
            ))}
          </div>
          <span className="font-black text-[#111111]">{filledStars} / 5</span>
        </div>

        <div className="p-3 rounded-xl bg-white border border-amber-200/70 space-y-1">
          <div className="text-[10px] font-bold uppercase text-gray-400 flex items-center gap-1">
            <MessageSquareText className="w-3 h-3" />
            <span>Review Comment</span>
          </div>
          {ride.ratingComment && ride.ratingComment.trim().length > 0 ? (
            <p className="text-[#111111] font-medium leading-relaxed">
              &ldquo;{ride.ratingComment}&rdquo;
            </p>
          ) : (
            <p className="text-gray-400 italic">No written review comment provided.</p>
          )}
        </div>

        {ride.reviewModerationNote && (
          <div className="p-2.5 rounded-xl bg-white/80 border border-gray-200 text-[11px] space-y-0.5">
            <div className="font-bold text-gray-700">Moderation Audit Note</div>
            <div className="text-gray-600">{ride.reviewModerationNote}</div>
            {ride.reviewModeratedAt && (
              <div className="text-[10px] text-gray-400">
                {ride.reviewModeratedBy || 'Admin'} • {ride.reviewModeratedAt}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-amber-200/70">
          {effectiveStatus !== 'visible' && (
            <button
              type="button"
              onClick={() => setPendingTarget('visible')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold hover:bg-emerald-700"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Publish Review
            </button>
          )}
          {effectiveStatus !== 'flagged' && (
            <button
              type="button"
              onClick={() => setPendingTarget('flagged')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-bold hover:bg-amber-200"
            >
              <Flag className="w-3.5 h-3.5" />
              Flag Review
            </button>
          )}
          {effectiveStatus !== 'hidden' && (
            <button
              type="button"
              onClick={() => setPendingTarget('hidden')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-50 text-red-700 border border-red-200 text-[11px] font-bold hover:bg-red-100"
            >
              <EyeOff className="w-3.5 h-3.5" />
              Hide Review
            </button>
          )}
          <span className="ml-auto inline-flex items-center gap-1 text-[10px] text-gray-500">
            <Eye className="w-3 h-3" />
            Original rating is immutable
          </span>
        </div>
      </div>

      {pendingTarget && (
        <RideRatingModerationModal
          ride={ride}
          targetStatus={pendingTarget}
          onClose={() => setPendingTarget(null)}
          onConfirmed={(updated) => {
            setPendingTarget(null);
            onModerated(updated);
          }}
        />
      )}
    </>
  );
};

