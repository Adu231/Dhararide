import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpCircle,
  CheckCircle2,
  Info,
  Power,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import { EmptyState, ErrorState, TableSkeleton } from '../components/ui/CommonUI';
import { adminService } from '../services/adminService';
import { isLiveBackendConfigured } from '../services/apiClient';
import { DEFAULT_APP_UPDATE_PREVIEW } from '../services/appUpdateStorage';
import { AppUpdateConfig, AppUpdateType } from '../types/dharride';

interface FormErrors {
  latestVersionName?: string;
  latestVersionCode?: string;
  minSupportedVersionCode?: string;
  title?: string;
  description?: string;
  releaseNotes?: string;
}

const SEMVER_REGEX = /^\d+\.\d+\.\d+$/;

export interface AppUpdateManagementService {
  getAppUpdateConfig: () => Promise<AppUpdateConfig | null>;
  saveAppUpdateConfig: (
    config: Omit<AppUpdateConfig, 'updatedAt' | 'source'>
  ) => Promise<AppUpdateConfig>;
  resetAppUpdateConfig: () => Promise<AppUpdateConfig>;
}

export interface AppUpdateManagementPageProps {
  service?: AppUpdateManagementService;
  initialState?: {
    loading?: boolean;
    error?: string | null;
    config?: AppUpdateConfig | null;
  };
}

export const AppUpdateManagementPage: React.FC<AppUpdateManagementPageProps> = ({
  service = adminService,
  initialState,
}) => {
  const initialConfig = initialState?.config ?? null;
  const [savedConfig, setSavedConfig] = useState<AppUpdateConfig | null>(initialConfig);
  const [loading, setLoading] = useState<boolean>(
    initialState?.loading ?? (!initialState?.error && initialState?.config === undefined)
  );
  const [loadError, setLoadError] = useState<string | null>(initialState?.error ?? null);
  const [mutationError, setMutationError] = useState<{
    message: string;
    retry: () => void;
  } | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Controlled form state
  const [latestVersionName, setLatestVersionName] = useState(
    initialConfig?.latestVersionName ?? DEFAULT_APP_UPDATE_PREVIEW.latestVersionName
  );
  const [latestVersionCode, setLatestVersionCode] = useState(
    String(initialConfig?.latestVersionCode ?? DEFAULT_APP_UPDATE_PREVIEW.latestVersionCode)
  );
  const [minSupportedVersionCode, setMinSupportedVersionCode] = useState(
    String(
      initialConfig?.minSupportedVersionCode ??
        DEFAULT_APP_UPDATE_PREVIEW.minSupportedVersionCode
    )
  );
  const [updateType, setUpdateType] = useState<AppUpdateType>(
    initialConfig?.updateType ?? DEFAULT_APP_UPDATE_PREVIEW.updateType
  );
  const [title, setTitle] = useState(initialConfig?.title ?? DEFAULT_APP_UPDATE_PREVIEW.title);
  const [description, setDescription] = useState(
    initialConfig?.description ?? DEFAULT_APP_UPDATE_PREVIEW.description
  );
  const [releaseNotes, setReleaseNotes] = useState(
    initialConfig?.releaseNotes ?? DEFAULT_APP_UPDATE_PREVIEW.releaseNotes
  );
  const [enabled, setEnabled] = useState(
    initialConfig?.enabled ?? DEFAULT_APP_UPDATE_PREVIEW.enabled
  );

  const [errors, setErrors] = useState<FormErrors>({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const syncFormFromConfig = useCallback((cfg: AppUpdateConfig) => {
    setLatestVersionName(cfg.latestVersionName);
    setLatestVersionCode(String(cfg.latestVersionCode));
    setMinSupportedVersionCode(String(cfg.minSupportedVersionCode));
    setUpdateType(cfg.updateType);
    setTitle(cfg.title);
    setDescription(cfg.description);
    setReleaseNotes(cfg.releaseNotes);
    setEnabled(cfg.enabled);
    setErrors({});
  }, []);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setMutationError(null);
    try {
      const cfg = await service.getAppUpdateConfig();
      setSavedConfig(cfg);
      if (cfg) {
        syncFormFromConfig(cfg);
      }
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Failed to load app update configuration.'
      );
    } finally {
      setLoading(false);
    }
  }, [service, syncFormFromConfig]);

  useEffect(() => {
    if (initialState) return;
    void loadConfig();
  }, [initialState, loadConfig]);

  const validate = (): boolean => {
    const nextErrors: FormErrors = {};
    const trimmedVer = latestVersionName.trim();
    const parsedLatestCode = Number(latestVersionCode);
    const parsedMinCode = Number(minSupportedVersionCode);

    if (!SEMVER_REGEX.test(trimmedVer)) {
      nextErrors.latestVersionName = 'Use semantic version format like 1.0.2';
    }
    if (!Number.isInteger(parsedLatestCode) || parsedLatestCode < 1) {
      nextErrors.latestVersionCode = 'Enter a positive integer version code (e.g. 3)';
    }
    if (!Number.isInteger(parsedMinCode) || parsedMinCode < 1) {
      nextErrors.minSupportedVersionCode = 'Enter a positive integer minimum version code';
    } else if (
      Number.isInteger(parsedLatestCode) &&
      parsedLatestCode >= 1 &&
      parsedMinCode > parsedLatestCode
    ) {
      nextErrors.minSupportedVersionCode =
        'Minimum supported version code cannot exceed Latest Version Code';
    }

    if (!title.trim()) {
      nextErrors.title = 'Update title is required';
    }
    if (!description.trim()) {
      nextErrors.description = 'Update description is required';
    }
    if (!releaseNotes.trim()) {
      nextErrors.releaseNotes = "What's New / Release notes are required";
    }

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleRequestPublish = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    setConfirmOpen(true);
  };

  const executePublish = async (
    payload: Omit<AppUpdateConfig, 'updatedAt' | 'source'>
  ) => {
    setIsSaving(true);
    setMutationError(null);
    setToastMessage(null);
    try {
      const updated = await service.saveAppUpdateConfig(payload);
      setSavedConfig(updated);
      setConfirmOpen(false);
      setToastMessage(
        isLiveBackendConfigured()
          ? 'App update configuration saved to backend.'
          : 'Local update preview configuration saved.'
      );
      if (typeof window !== 'undefined') {
        window.setTimeout(() => setToastMessage(null), 3500);
      }
    } catch (err) {
      setConfirmOpen(false);
      setMutationError({
        message:
          err instanceof Error
            ? err.message
            : 'Failed to save app update configuration.',
        retry: () => {
          void executePublish(payload);
        },
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmPublish = () => {
    const payload: Omit<AppUpdateConfig, 'updatedAt' | 'source'> = {
      latestVersionName: latestVersionName.trim(),
      latestVersionCode: Number(latestVersionCode),
      minSupportedVersionCode: Number(minSupportedVersionCode),
      updateType,
      title: title.trim(),
      description: description.trim(),
      releaseNotes: releaseNotes.trim(),
      enabled,
    };
    void executePublish(payload);
  };

  const handleReset = async () => {
    setIsSaving(true);
    setMutationError(null);
    setToastMessage(null);
    try {
      const resetCfg = await service.resetAppUpdateConfig();
      setSavedConfig(resetCfg);
      syncFormFromConfig(resetCfg);
      setToastMessage(
        isLiveBackendConfigured()
          ? 'App update configuration reset on backend.'
          : 'Reset to default local preview configuration.'
      );
      if (typeof window !== 'undefined') {
        window.setTimeout(() => setToastMessage(null), 3000);
      }
    } catch (err) {
      setMutationError({
        message:
          err instanceof Error
            ? err.message
            : 'Failed to reset app update configuration.',
        retry: () => {
          void handleReset();
        },
      });
    } finally {
      setIsSaving(false);
    }
  };

  const formattedUpdatedAt = useMemo(() => {
    if (!savedConfig?.updatedAt) return '-';
    try {
      return new Date(savedConfig.updatedAt).toLocaleString();
    } catch {
      return savedConfig.updatedAt;
    }
  }, [savedConfig?.updatedAt]);

  return (
    <div className="space-y-5 max-w-6xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-[#111111]">App Update Management</h1>
          <p className="text-xs text-gray-500">
            Configure Android app version thresholds, release notes, and mandatory/optional update prompts
          </p>
        </div>
        <div className="flex items-center gap-2 self-start">
          <button
            type="button"
            onClick={() => void loadConfig()}
            disabled={loading || isSaving}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-gray-300 bg-white text-xs font-bold text-[#111111] hover:bg-gray-50 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => void handleReset()}
            disabled={loading || isSaving}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-gray-300 bg-white text-xs font-bold text-[#111111] hover:bg-gray-50 disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Preview
          </button>
        </div>
      </div>

      {/* Frontend-Only Notice Banner */}
      <div className="bg-amber-50 border border-[#FFC107]/60 rounded-2xl p-4 flex items-start gap-3">
        <Info className="w-5 h-5 text-[#111111] shrink-0 mt-0.5" />
        <div className="text-xs text-[#111111] leading-relaxed">
          <span className="font-black">Frontend Preview Mode (Local Only):</span> Changes saved here are stored locally in your browser for UI demonstration. Backend API (<code className="bg-white/80 px-1 rounded">GET/PUT /api/admin/app-update</code>) and Google Play In-App Updates integration are pending.
        </div>
      </div>

      {toastMessage && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl px-4 py-3 flex items-center gap-2.5 text-xs font-bold text-emerald-800">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          {toastMessage}
        </div>
      )}

      {mutationError && (
        <ErrorState message={mutationError.message} onRetry={mutationError.retry} />
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
          <TableSkeleton rows={5} />
        </div>
      ) : loadError ? (
        <ErrorState message={loadError} onRetry={() => void loadConfig()} />
      ) : !savedConfig ? (
        <div className="bg-white rounded-2xl border border-gray-200 p-6 space-y-3">
          <EmptyState
            title="No app update configuration found"
            subtitle="No configuration was returned from GET /api/admin/app-update. Retry loading or initialize the form from defaults."
          />
          <div className="flex items-center justify-center gap-2 pb-2">
            <button
              type="button"
              onClick={() => void loadConfig()}
              className="px-4 py-2 rounded-xl border border-gray-300 bg-white text-xs font-bold text-[#111111] hover:bg-gray-50"
            >
              Retry Load
            </button>
            <button
              type="button"
              onClick={() => {
                const draft = { ...DEFAULT_APP_UPDATE_PREVIEW };
                setSavedConfig(draft);
                syncFormFromConfig(draft);
              }}
              className="px-4 py-2 rounded-xl bg-[#FFC107] text-xs font-black text-[#111111] hover:bg-[#FFB300]"
            >
              Initialize Draft Form
            </button>
          </div>
        </div>
      ) : (
        <>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-gray-200">
          <div className="flex items-center justify-between text-xs font-semibold text-gray-500">
            <span>Current Configured Version</span>
            <Smartphone className="w-4 h-4 text-[#111111]" />
          </div>
          <div className="mt-2 text-lg font-black text-[#111111]">
            v{savedConfig.latestVersionName}
          </div>
          <div className="text-[11px] text-gray-500 mt-0.5">
            Version Code: <span className="font-bold text-[#111111]">{savedConfig.latestVersionCode}</span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-gray-200">
          <div className="flex items-center justify-between text-xs font-semibold text-gray-500">
            <span>Minimum Supported Version</span>
            <ShieldAlert className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-2 text-lg font-black text-[#111111]">
            Code {savedConfig.minSupportedVersionCode}
          </div>
          <div className="text-[11px] text-gray-500 mt-0.5">
            Builds below this require update
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-gray-200">
          <div className="flex items-center justify-between text-xs font-semibold text-gray-500">
            <span>Update Type</span>
            <ArrowUpCircle className="w-4 h-4 text-[#111111]" />
          </div>
          <div className="mt-2">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-black uppercase ${
                savedConfig.updateType === 'mandatory'
                  ? 'bg-red-100 text-red-800'
                  : 'bg-[#FFC107]/25 text-[#111111]'
              }`}
            >
              {savedConfig.updateType === 'mandatory' ? 'Mandatory' : 'Optional'}
            </span>
          </div>
          <div className="text-[11px] text-gray-500 mt-1.5">
            {savedConfig.updateType === 'mandatory'
              ? 'Blocks app until updated'
              : 'User can dismiss with Later'}
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-gray-200">
          <div className="flex items-center justify-between text-xs font-semibold text-gray-500">
            <span>Configuration Status</span>
            <Power className="w-4 h-4 text-[#111111]" />
          </div>
          <div className="mt-2">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-black ${
                savedConfig.enabled
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-gray-100 text-gray-700'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  savedConfig.enabled ? 'bg-emerald-600' : 'bg-gray-500'
                }`}
              />
              {savedConfig.enabled ? 'Enabled (Preview)' : 'Disabled'}
            </span>
          </div>
          <div className="text-[11px] text-gray-500 mt-1.5 truncate" title={formattedUpdatedAt}>
            Saved: {formattedUpdatedAt}
          </div>
        </div>
      </div>

      {/* Main Form + Live Preview Split */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <form
          onSubmit={handleRequestPublish}
          className="lg:col-span-2 bg-white p-5 rounded-2xl border border-gray-200 space-y-5"
        >
          <div className="flex items-center justify-between border-b border-gray-100 pb-3">
            <h2 className="text-sm font-black text-[#111111]">Release Configuration</h2>
            <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
              <span className="text-xs font-bold text-gray-700">
                {enabled ? 'Update Enabled' : 'Update Disabled'}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={enabled}
                onClick={() => setEnabled((v) => !v)}
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                  enabled ? 'bg-[#FFC107]' : 'bg-gray-300'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-[#111111] transition-transform ${
                    enabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </label>
          </div>

          {/* Version Inputs */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-bold text-[#111111] mb-1.5">
                Latest Version Name
              </label>
              <input
                type="text"
                value={latestVersionName}
                onChange={(e) => setLatestVersionName(e.target.value)}
                placeholder="1.0.2"
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-xs font-semibold text-[#111111] focus:outline-none focus:border-[#FFC107]"
              />
              {errors.latestVersionName && (
                <p className="text-[11px] text-red-600 mt-1 font-medium">
                  {errors.latestVersionName}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-[#111111] mb-1.5">
                Latest Version Code
              </label>
              <input
                type="number"
                min={1}
                value={latestVersionCode}
                onChange={(e) => setLatestVersionCode(e.target.value)}
                placeholder="3"
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-xs font-semibold text-[#111111] focus:outline-none focus:border-[#FFC107]"
              />
              {errors.latestVersionCode && (
                <p className="text-[11px] text-red-600 mt-1 font-medium">
                  {errors.latestVersionCode}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-[#111111] mb-1.5">
                Minimum Supported Code
              </label>
              <input
                type="number"
                min={1}
                value={minSupportedVersionCode}
                onChange={(e) => setMinSupportedVersionCode(e.target.value)}
                placeholder="2"
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-xs font-semibold text-[#111111] focus:outline-none focus:border-[#FFC107]"
              />
              {errors.minSupportedVersionCode && (
                <p className="text-[11px] text-red-600 mt-1 font-medium">
                  {errors.minSupportedVersionCode}
                </p>
              )}
            </div>
          </div>

          {/* Update Type */}
          <div>
            <label className="block text-xs font-bold text-[#111111] mb-2">Update Type</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setUpdateType('optional')}
                className={`p-3.5 rounded-xl border text-left transition-all ${
                  updateType === 'optional'
                    ? 'border-[#FFC107] bg-[#FFC107]/15 ring-1 ring-[#FFC107]'
                    : 'border-gray-200 hover:bg-gray-50'
                }`}
              >
                <div className="text-xs font-black text-[#111111]">Optional Update</div>
                <div className="text-[11px] text-gray-600 mt-0.5">
                  Shows Update Now and Later button so users can dismiss.
                </div>
              </button>

              <button
                type="button"
                onClick={() => setUpdateType('mandatory')}
                className={`p-3.5 rounded-xl border text-left transition-all ${
                  updateType === 'mandatory'
                    ? 'border-red-500 bg-red-50 ring-1 ring-red-500'
                    : 'border-gray-200 hover:bg-gray-50'
                }`}
              >
                <div className="text-xs font-black text-[#111111]">Mandatory Update</div>
                <div className="text-[11px] text-gray-600 mt-0.5">
                  Non-dismissible prompt without Later or Close button.
                </div>
              </button>
            </div>
          </div>

          {/* Title & Description */}
          <div>
            <label className="block text-xs font-bold text-[#111111] mb-1.5">Update Title</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="New Update Available"
              className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-xs font-semibold text-[#111111] focus:outline-none focus:border-[#FFC107]"
            />
            {errors.title && (
              <p className="text-[11px] text-red-600 mt-1 font-medium">{errors.title}</p>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold text-[#111111] mb-1.5">
              Update Description
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe why users should update to this release..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-xs text-[#111111] focus:outline-none focus:border-[#FFC107]"
            />
            {errors.description && (
              <p className="text-[11px] text-red-600 mt-1 font-medium">{errors.description}</p>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold text-[#111111] mb-1.5">
              What&apos;s New / Release Notes
            </label>
            <textarea
              rows={4}
              value={releaseNotes}
              onChange={(e) => setReleaseNotes(e.target.value)}
              placeholder="• Faster route tracking&#10;• Bug fixes"
              className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-xs text-[#111111] focus:outline-none focus:border-[#FFC107]"
            />
            {errors.releaseNotes && (
              <p className="text-[11px] text-red-600 mt-1 font-medium">{errors.releaseNotes}</p>
            )}
          </div>

          <div className="pt-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-t border-gray-100">
            <span className="text-[11px] text-gray-500">
              Saves locally in browser preview storage only.
            </span>
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#FFC107] text-[#111111] text-xs font-black hover:bg-[#FFB300] transition-colors disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4" />
              {isSaving ? 'Saving...' : 'Publish Update'}
            </button>
          </div>
        </form>

        {/* Mobile Prompt Preview Card */}
        <div className="bg-white p-5 rounded-2xl border border-gray-200 flex flex-col justify-between space-y-4">
          <div>
            <div className="text-xs font-black uppercase tracking-wider text-gray-500 mb-3">
              Flutter Prompt Preview ({updateType === 'mandatory' ? 'Mandatory' : 'Optional'})
            </div>
            <div className="rounded-2xl border border-gray-200 bg-[#F8F9FA] p-4 space-y-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-[#FFC107] text-[#111111] flex items-center justify-center font-black text-lg">
                  D
                </div>
                <div>
                  <div className="text-xs font-black text-[#111111]">DharRide</div>
                  <div className="text-[10px] font-bold text-gray-500">
                    v{latestVersionName || '1.0.2'} (Code {latestVersionCode || '3'})
                  </div>
                </div>
              </div>

              <div className="text-sm font-black text-[#111111]">
                {title.trim() || 'New Update Available'}
              </div>
              <p className="text-[11px] text-gray-600 leading-relaxed">
                {description.trim() || 'Update description preview.'}
              </p>

              <div className="bg-white rounded-xl border border-gray-200 p-3 space-y-1">
                <div className="text-[10px] font-black uppercase tracking-wider text-gray-500">
                  What&apos;s New
                </div>
                <div className="text-[11px] text-[#111111] whitespace-pre-line leading-relaxed">
                  {releaseNotes.trim() || '• Performance improvements'}
                </div>
              </div>

              <div className="pt-1 space-y-2">
                <div className="w-full py-2.5 rounded-xl bg-[#FFC107] text-[#111111] text-center text-xs font-black">
                  Update Now
                </div>
                {updateType === 'optional' && (
                  <div className="w-full py-2 rounded-xl border border-gray-300 bg-white text-[#111111] text-center text-xs font-bold">
                    Later
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="text-[11px] text-gray-500 leading-relaxed border-t border-gray-100 pt-3">
            Google Play In-App Updates will handle the actual download &amp; install flow once Play Store integration is connected.
          </div>
        </div>
      </div>

      {/* Confirmation Modal */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl border border-gray-200">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#FFC107]/25 text-[#111111] flex items-center justify-center">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-[#111111]">
                    Confirm Update Configuration
                  </h3>
                  <p className="text-[11px] text-gray-500">
                    Frontend preview only — saved locally
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="p-1 rounded-lg text-gray-400 hover:text-[#111111]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-[#F8F9FA] rounded-xl p-3.5 text-xs space-y-1.5 border border-gray-200">
              <div className="flex justify-between">
                <span className="text-gray-500">Latest Version:</span>
                <span className="font-bold text-[#111111]">
                  v{latestVersionName.trim()} (Code {latestVersionCode})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Min Supported Code:</span>
                <span className="font-bold text-[#111111]">{minSupportedVersionCode}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Update Type:</span>
                <span className="font-bold text-[#111111] uppercase">{updateType}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Status:</span>
                <span className="font-bold text-[#111111]">
                  {enabled ? 'Enabled' : 'Disabled'}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="px-4 py-2 rounded-xl border border-gray-300 text-xs font-bold text-[#111111] hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={handleConfirmPublish}
                className="px-4 py-2 rounded-xl bg-[#FFC107] text-xs font-black text-[#111111] hover:bg-[#FFB300] disabled:opacity-50"
              >
                {isSaving ? 'Saving...' : 'Confirm & Save Preview'}
              </button>
            </div>
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
};

