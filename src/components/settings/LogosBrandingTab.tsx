import React, { useRef, useState } from 'react';
import {
  UploadCloud,
  Image as ImageIcon,
  Printer,
  CheckCircle2,
  Trash2,
  Save,
  RotateCcw,
  Sparkles,
  Receipt,
  FileCheck,
  Eye,
  Database,
  RefreshCw,
  Loader2,
  Check,
  AlertTriangle,
} from 'lucide-react';
import { StoreSettings, Location } from '../../types';
import { printTestReceipt } from '../../utils/printReceipt';
import { getCurrencySymbol } from '../../utils/currencyUtils';
import { useApp } from '../../context/AppContext';
import { optimizeLogoImage } from '../../utils/imageOptimizer';
import { resolveFontFamilyCss, getOrgNameFontCssStyle } from '../../utils/customFontManager';
import { SYSTEM_MONOGRAM, SYSTEM_NAME, getOrgHeaderDisplay } from '../../utils/systemBrand';
import { safeImageSrc } from '../../utils/imageUtils';

interface LogosBrandingTabProps {
  formSettings: StoreSettings;
  setFormSettings: React.Dispatch<React.SetStateAction<StoreSettings>>;
  currentLocation: Location;
  onSave: () => void;
  triggerSuccess: (msg: string) => void;
}

export const LogosBrandingTab: React.FC<LogosBrandingTabProps> = ({
  formSettings,
  setFormSettings,
  currentLocation,
  onSave,
  triggerSuccess,
}) => {
  const { updateStoreSettings, cloudDbSyncState, lastCloudDbSyncTime } = useApp();
  const [isTestingPrint, setIsTestingPrint] = useState(false);
  const [printSuccessNotice, setPrintSuccessNotice] = useState<string | null>(null);
  const [optimizingField, setOptimizingField] = useState<string | null>(null);
  const [isSavingToCloud, setIsSavingToCloud] = useState(false);
  const [cloudNotice, setCloudNotice] = useState<string | null>(null);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const currency = getCurrencySymbol(formSettings);

  const dashboardFileInputRef = useRef<HTMLInputElement | null>(null);
  const printerFileInputRef = useRef<HTMLInputElement | null>(null);
  const websiteFileInputRef = useRef<HTMLInputElement | null>(null);
  const faviconFileInputRef = useRef<HTMLInputElement | null>(null);

  // File to Base64 with automatic Canvas optimization & Cloud DB persistence
  const handleFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
    field: 'dashboardLogoUrl' | 'printerLogoUrl' | 'websiteLogoUrl' | 'faviconUrl'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setErrorNotice(null);
    if (file.size > 8 * 1024 * 1024) {
      setErrorNotice('Selected file is too large! Please choose an image under 8MB.');
      e.target.value = '';
      return;
    }

    setOptimizingField(field);
    const label =
      field === 'dashboardLogoUrl'
        ? 'Dashboard'
        : field === 'printerLogoUrl'
        ? 'Printer'
        : field === 'websiteLogoUrl'
        ? 'Website Header'
        : 'Browser Tab Favicon';

    try {
      // Downscale and optimize to prevent hitting Firestore 1MB document limit
      const optimizedDataUrl = await optimizeLogoImage(file, {
        maxWidth: field === 'faviconUrl' ? 64 : 600,
        maxHeight: field === 'faviconUrl' ? 64 : 600,
        quality: 0.85,
      });

      const updated: StoreSettings = {
        ...formSettings,
        [field]: optimizedDataUrl,
        webCustomizer: {
          ...(formSettings.webCustomizer || {}),
          ...(field === 'websiteLogoUrl' ? { websiteLogoUrl: optimizedDataUrl } : {}),
          ...(field === 'faviconUrl' ? { faviconUrl: optimizedDataUrl } : {}),
        } as any,
      };

      setFormSettings(updated);
      const isSavedToDb = await updateStoreSettings(updated);

      if (isSavedToDb) {
        triggerSuccess(`✅ ${label} logo saved directly to Cloud Firestore Database!`);
        setCloudNotice(`Successfully saved and synced ${label} logo to Cloud Firestore Database.`);
      } else {
        triggerSuccess(`${label} logo updated and cached for next cloud synchronization.`);
      }
    } catch (err) {
      console.error('Logo optimization/upload error:', err);
      setErrorNotice('Failed to process image. Please try a different image format (PNG, JPG, WebP).');
    } finally {
      setOptimizingField(null);
      e.target.value = '';
    }
  };

  const handleTestPrint = async () => {
    setIsTestingPrint(true);
    setPrintSuccessNotice(null);
    setErrorNotice(null);
    try {
      const ok = await printTestReceipt(formSettings, currentLocation);
      if (ok) {
        setPrintSuccessNotice('Receipt sent to printer spooler / print dialog opened.');
        triggerSuccess('Receipt print command executed successfully!');
      } else {
        setPrintSuccessNotice('Print preview opened. Check browser dialog.');
      }
    } catch (err) {
      console.error(err);
      setErrorNotice('Failed to launch printer. Please ensure popups/printing are allowed.');
    } finally {
      setIsTestingPrint(false);
    }
  };

  const handleSaveAllToCloud = async () => {
    setIsSavingToCloud(true);
    try {
      const ok = await updateStoreSettings(formSettings);
      if (ok) {
        setCloudNotice('All brand logos and settings verified & persisted to Cloud Firestore Database!');
        triggerSuccess('✅ All logos saved directly to Cloud Database (Firestore)!');
      } else {
        triggerSuccess('Logos saved in local cache. Will automatically push to Cloud DB.');
      }
    } catch {
      triggerSuccess('Encountered an issue saving to Cloud DB.');
    } finally {
      setIsSavingToCloud(false);
    }
  };

  return (
    <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-6">
      {/* Tab Header with Live Cloud DB Sync Indicator */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div>
          <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide flex items-center gap-2">
            <ImageIcon className="w-4 h-4 text-indigo-600" />
            <span>Brand Logos & Thermal Printer Graphics</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Upload custom logos for the dashboard navigation bar, customer storefront, and 80mm/58mm thermal receipts.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium">
            <Database className="w-3.5 h-3.5 text-emerald-600" />
            <span className="hidden md:inline">Cloud DB:</span>
            <span className="font-semibold">
              {cloudDbSyncState === 'syncing' ? 'Syncing...' : 'Connected & Synced'}
            </span>
            {lastCloudDbSyncTime && (
              <span className="text-[10px] text-emerald-600 opacity-80">({lastCloudDbSyncTime})</span>
            )}
          </div>

          <button
            type="button"
            onClick={handleSaveAllToCloud}
            disabled={isSavingToCloud}
            className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-2xs disabled:opacity-50"
          >
            {isSavingToCloud ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5 text-indigo-300" />
            )}
            <span>Push to Cloud DB</span>
          </button>
        </div>
      </div>

      {errorNotice && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg flex items-center justify-between text-xs text-rose-800 animate-fadeIn">
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorNotice(null)}
            className="text-rose-700 hover:text-rose-900 font-bold ml-2 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {cloudNotice && (
        <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-lg flex items-center justify-between text-xs text-indigo-900 animate-fadeIn">
          <div className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0" />
            <span>{cloudNotice}</span>
          </div>
          <button
            onClick={() => setCloudNotice(null)}
            className="text-indigo-700 hover:text-indigo-900 font-bold ml-2 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {printSuccessNotice && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center justify-between text-xs text-emerald-800">
          <div className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{printSuccessNotice}</span>
          </div>
          <button
            onClick={() => setPrintSuccessNotice(null)}
            className="text-emerald-700 hover:text-emerald-900 font-bold"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* ======================================================== */}
        {/* 1. DASHBOARD & SYSTEM NAVIGATION LOGO */}
        {/* ======================================================== */}
        <div className="space-y-3.5 p-4 rounded-xl border border-slate-200 bg-slate-50/50">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold text-xs">
                1
              </span>
              <div>
                <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wide">
                  Dashboard & Storefront Logo
                </h4>
                <p className="text-[10px] text-slate-500">
                  Visible in top navbar, header, and digital summaries.
                </p>
              </div>
            </div>
            {formSettings.dashboardLogoUrl && (
              <button
                type="button"
                onClick={() => {
                  const next = { ...formSettings, dashboardLogoUrl: '' };
                  setFormSettings(next);
                  updateStoreSettings(next);
                  triggerSuccess('Dashboard logo removed and saved.');
                }}
                className="text-[11px] text-rose-600 hover:text-rose-700 font-semibold flex items-center gap-1 cursor-pointer"
                title="Remove dashboard logo"
              >
                <Trash2 className="w-3 h-3" />
                <span>Remove</span>
              </button>
            )}
          </div>

          {/* Hidden File Input */}
          <input
            ref={dashboardFileInputRef}
            type="file"
            accept="image/png, image/jpeg, image/svg+xml, image/webp"
            className="hidden"
            onChange={(e) => handleFileChange(e, 'dashboardLogoUrl')}
          />

          {/* Upload Drop Zone / Button */}
          <div
            onClick={() => dashboardFileInputRef.current?.click()}
            className="border-2 border-dashed border-slate-300 hover:border-indigo-500 bg-white hover:bg-indigo-50/30 p-4 rounded-lg cursor-pointer text-center transition-all group"
          >
            <UploadCloud className="w-7 h-7 text-slate-400 group-hover:text-indigo-600 mx-auto mb-1 transition-colors" />
            <div className="text-xs font-bold text-slate-700 group-hover:text-indigo-700">
              Click to Upload Dashboard Logo
            </div>
            <p className="text-[10px] text-slate-400 mt-0.5">
              Supports PNG, SVG, JPG, WebP (Max 3MB). Transparent PNG recommended.
            </p>
          </div>

          {/* Direct URL Input */}
          <div>
            <label className="font-semibold text-slate-700 block mb-1 text-xs">
              Or Paste Direct Image URL / Base64:
            </label>
            <input
              type="text"
              value={formSettings.dashboardLogoUrl || ''}
              onChange={(e) => {
                const next = { ...formSettings, dashboardLogoUrl: e.target.value };
                setFormSettings(next);
                updateStoreSettings(next);
              }}
              placeholder="https://.../logo.png"
              className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-mono bg-white text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {/* Live Preview: Dark Header */}
          <div>
            <div className="text-[11px] font-semibold text-slate-600 mb-1 flex items-center justify-between">
              <span>Preview on Dark System Header:</span>
              <span className="text-[10px] text-slate-400">Live Simulation</span>
            </div>
            <div className="bg-slate-900 px-3 py-2.5 rounded-lg flex items-center justify-between border border-slate-800">
              <div className="flex items-center gap-2">
                {safeImageSrc(formSettings.dashboardLogoUrl) ? (
                  <img
                    src={safeImageSrc(formSettings.dashboardLogoUrl)}
                    alt="Dashboard Logo Preview"
                    className="h-8 max-w-[140px] object-contain rounded bg-white/10 p-0.5"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="w-8 h-8 bg-indigo-500 rounded flex items-center justify-center font-bold text-white text-xs tracking-tighter">
                    {SYSTEM_MONOGRAM}
                  </div>
                )}
                {(() => {
                  const { orgLabel, hasCustomOrg } = getOrgHeaderDisplay(formSettings.businessName);
                  return (
                    <div className="flex items-center gap-1.5">
                      <div
                        className="text-white font-bold text-xs tracking-tight max-w-[180px] truncate"
                        style={getOrgNameFontCssStyle(formSettings, { includeSize: false })}
                      >
                        {orgLabel}
                      </div>
                      {hasCustomOrg && (
                        <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 tracking-wider">
                          {SYSTEM_NAME}
                        </span>
                      )}
                    </div>
                  );
                })()}
              </div>
              <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-indigo-500/20 text-indigo-300">
                POS LIVE
              </span>
            </div>
          </div>
        </div>

        {/* ======================================================== */}
        {/* 2. THERMAL PRINTER & SALES RECEIPT LOGO */}
        {/* ======================================================== */}
        <div className="space-y-3.5 p-4 rounded-xl border border-slate-200 bg-slate-50/50">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-amber-100 text-amber-800 flex items-center justify-center font-bold text-xs">
                2
              </span>
              <div>
                <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wide">
                  Thermal Printer Receipt Logo
                </h4>
                <p className="text-[10px] text-slate-500">
                  Prints at the top of 80mm & 58mm customer paper receipts.
                </p>
              </div>
            </div>
            {formSettings.printerLogoUrl && (
              <button
                type="button"
                onClick={() => {
                  const next = { ...formSettings, printerLogoUrl: '' };
                  setFormSettings(next);
                  updateStoreSettings(next);
                  triggerSuccess('Thermal printer logo removed and saved.');
                }}
                className="text-[11px] text-rose-600 hover:text-rose-700 font-semibold flex items-center gap-1 cursor-pointer"
                title="Remove printer logo"
              >
                <Trash2 className="w-3 h-3" />
                <span>Remove</span>
              </button>
            )}
          </div>

          {/* Hidden File Input */}
          <input
            ref={printerFileInputRef}
            type="file"
            accept="image/png, image/jpeg, image/svg+xml, image/webp"
            className="hidden"
            onChange={(e) => handleFileChange(e, 'printerLogoUrl')}
          />

          {/* Upload Drop Zone / Button */}
          <div
            onClick={() => printerFileInputRef.current?.click()}
            className="border-2 border-dashed border-slate-300 hover:border-amber-500 bg-white hover:bg-amber-50/30 p-4 rounded-lg cursor-pointer text-center transition-all group"
          >
            <Printer className="w-7 h-7 text-slate-400 group-hover:text-amber-600 mx-auto mb-1 transition-colors" />
            <div className="text-xs font-bold text-slate-700 group-hover:text-amber-800">
              Click to Upload Thermal Printer Logo
            </div>
            <p className="text-[10px] text-slate-400 mt-0.5">
              High-contrast black & white graphic recommended for thermal paper.
            </p>
          </div>

          {/* Direct URL Input */}
          <div>
            <label className="font-semibold text-slate-700 block mb-1 text-xs">
              Or Direct Printer Logo URL / Data:
            </label>
            <input
              type="text"
              value={formSettings.printerLogoUrl || ''}
              onChange={(e) => {
                const next = { ...formSettings, printerLogoUrl: e.target.value };
                setFormSettings(next);
                updateStoreSettings(next);
              }}
              placeholder="data:image/png;base64,... or https://..."
              className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-mono bg-white text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-amber-500"
            />
          </div>

          {/* Toggle show on receipt */}
          <div className="bg-white p-2.5 rounded-lg border border-slate-200">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={formSettings.showLogoOnReceipt}
                onChange={(e) => {
                  const next = {
                    ...formSettings,
                    showLogoOnReceipt: e.target.checked,
                    invoiceHeader: {
                      ...(formSettings.invoiceHeader || {}),
                      showLogo: e.target.checked,
                    },
                  };
                  setFormSettings(next);
                  updateStoreSettings(next);
                }}
                className="w-4 h-4 text-amber-600 rounded border-slate-300 focus:ring-amber-500"
              />
              <div>
                <span className="font-bold text-slate-900 text-xs block">
                  Print Logo at Top of Receipts & Invoices
                </span>
                <span className="text-[10px] text-slate-500">
                  When enabled, renders the uploaded image scaled to fit 80mm/58mm thermal rolls.
                </span>
              </div>
            </label>
          </div>

          {/* Test Printer Calibration Action */}
          <div className="bg-amber-50/80 border border-amber-200 p-3 rounded-lg flex items-center justify-between gap-3">
            <div>
              <div className="font-bold text-amber-950 text-xs flex items-center gap-1.5">
                <Receipt className="w-3.5 h-3.5 text-amber-700" />
                <span>Test Real Printing Now</span>
              </div>
              <p className="text-[10px] text-amber-800">
                Sends a live test bill with your logo directly to the printer.
              </p>
            </div>
            <button
              type="button"
              onClick={handleTestPrint}
              disabled={isTestingPrint}
              className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-md text-xs flex items-center gap-1.5 shadow-xs transition-colors shrink-0 disabled:opacity-50 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{isTestingPrint ? 'Spooling...' : 'Print Test Bill'}</span>
            </button>
          </div>
        </div>

        {/* ======================================================== */}
        {/* 3. WEBSITE STOREFRONT HEADER LOGO */}
        {/* ======================================================== */}
        <div className="space-y-3.5 p-4 rounded-xl border border-slate-200 bg-slate-50/50">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold text-xs">
                3
              </span>
              <div>
                <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wide">
                  Website Storefront Header Logo
                </h4>
                <p className="text-[10px] text-slate-500">
                  Custom branding image displayed in the public storefront top header.
                </p>
              </div>
            </div>
            {formSettings.websiteLogoUrl && (
              <button
                type="button"
                onClick={() => {
                  const next = {
                    ...formSettings,
                    websiteLogoUrl: '',
                    webCustomizer: {
                      ...(formSettings.webCustomizer || {}),
                      websiteLogoUrl: '',
                    } as any,
                  };
                  setFormSettings(next);
                  updateStoreSettings(next);
                  triggerSuccess('Website logo removed and saved.');
                }}
                className="text-[11px] text-rose-600 hover:text-rose-700 font-semibold flex items-center gap-1 cursor-pointer"
                title="Remove website logo"
              >
                <Trash2 className="w-3 h-3" />
                <span>Remove</span>
              </button>
            )}
          </div>

          {/* Hidden File Input */}
          <input
            ref={websiteFileInputRef}
            type="file"
            accept="image/png, image/jpeg, image/svg+xml, image/webp"
            className="hidden"
            onChange={(e) => handleFileChange(e, 'websiteLogoUrl')}
          />

          {/* Upload Drop Zone / Button */}
          <div
            onClick={() => websiteFileInputRef.current?.click()}
            className="border-2 border-dashed border-slate-300 hover:border-indigo-500 bg-white hover:bg-indigo-50/30 p-4 rounded-lg cursor-pointer text-center transition-all group"
          >
            <UploadCloud className="w-7 h-7 text-slate-400 group-hover:text-indigo-600 mx-auto mb-1 transition-colors" />
            <div className="text-xs font-bold text-slate-700 group-hover:text-indigo-800">
              Click to Upload Website Storefront Logo
            </div>
            <p className="text-[10px] text-slate-400 mt-0.5">
              PNG, SVG, or JPG under 3MB. Transparent background recommended.
            </p>
          </div>

          {/* Direct URL Input */}
          <div>
            <label className="font-semibold text-slate-700 block mb-1 text-xs">
              Or Direct Website Logo URL / Data:
            </label>
            <input
              type="text"
              value={formSettings.websiteLogoUrl || ''}
              onChange={(e) => {
                const next = {
                  ...formSettings,
                  websiteLogoUrl: e.target.value,
                  webCustomizer: {
                    ...(formSettings.webCustomizer || {}),
                    websiteLogoUrl: e.target.value,
                  } as any,
                };
                setFormSettings(next);
                updateStoreSettings(next);
              }}
              placeholder="https://... or data:image/png;base64,..."
              className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-mono bg-white text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {/* Live Preview Box */}
          <div className="p-3 bg-white border border-slate-200 rounded-lg">
            <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
              Storefront Header Preview
            </span>
            <div className="h-12 bg-slate-50 border border-slate-200 rounded flex items-center px-3 gap-2">
              {safeImageSrc(formSettings.websiteLogoUrl) ? (
                <img
                  src={safeImageSrc(formSettings.websiteLogoUrl)}
                  alt="Website Header Preview"
                  className="max-h-8 max-w-[140px] object-contain"
                />
              ) : (
                <div className="flex items-center gap-1.5 text-xs text-slate-400">
                  <Sparkles className="w-4 h-4 text-indigo-500" />
                  <span
                    className="font-semibold text-slate-700"
                    style={getOrgNameFontCssStyle(formSettings, { includeSize: false })}
                  >
                    {formSettings.businessName || 'Storefront Title'}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* ======================================================== */}
        {/* 4. BROWSER TAB FAVICON */}
        {/* ======================================================== */}
        <div className="space-y-3.5 p-4 rounded-xl border border-slate-200 bg-slate-50/50">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold text-xs">
                4
              </span>
              <div>
                <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wide">
                  Browser Tab Favicon & Tab Icon
                </h4>
                <p className="text-[10px] text-slate-500">
                  Small icon shown in browser tabs and bookmarks bar.
                </p>
              </div>
            </div>
            {formSettings.faviconUrl && (
              <button
                type="button"
                onClick={() => {
                  const next = {
                    ...formSettings,
                    faviconUrl: '',
                    webCustomizer: {
                      ...(formSettings.webCustomizer || {}),
                      faviconUrl: '',
                    } as any,
                  };
                  setFormSettings(next);
                  updateStoreSettings(next);
                  triggerSuccess('Browser tab favicon removed and saved.');
                }}
                className="text-[11px] text-rose-600 hover:text-rose-700 font-semibold flex items-center gap-1 cursor-pointer"
                title="Remove browser tab favicon"
              >
                <Trash2 className="w-3 h-3" />
                <span>Remove</span>
              </button>
            )}
          </div>

          {/* Hidden File Input */}
          <input
            ref={faviconFileInputRef}
            type="file"
            accept="image/png, image/x-icon, image/svg+xml, image/webp, image/jpeg"
            className="hidden"
            onChange={(e) => handleFileChange(e, 'faviconUrl')}
          />

          {/* Upload Drop Zone / Button */}
          <div
            onClick={() => faviconFileInputRef.current?.click()}
            className="border-2 border-dashed border-slate-300 hover:border-emerald-500 bg-white hover:bg-emerald-50/30 p-4 rounded-lg cursor-pointer text-center transition-all group"
          >
            <UploadCloud className="w-7 h-7 text-slate-400 group-hover:text-emerald-600 mx-auto mb-1 transition-colors" />
            <div className="text-xs font-bold text-slate-700 group-hover:text-emerald-800">
              Click to Upload Browser Tab Favicon
            </div>
            <p className="text-[10px] text-slate-400 mt-0.5">
              Square PNG, ICO, or SVG recommended (32x32px or 64x64px).
            </p>
          </div>

          {/* Direct URL Input */}
          <div>
            <label className="font-semibold text-slate-700 block mb-1 text-xs">
              Or Direct Favicon URL / Data:
            </label>
            <input
              type="text"
              value={formSettings.faviconUrl || ''}
              onChange={(e) => {
                const next = {
                  ...formSettings,
                  faviconUrl: e.target.value,
                  webCustomizer: {
                    ...(formSettings.webCustomizer || {}),
                    faviconUrl: e.target.value,
                  } as any,
                };
                setFormSettings(next);
                updateStoreSettings(next);
              }}
              placeholder="https://... or data:image/png;base64,..."
              className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-mono bg-white text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          {/* Simulated Browser Tab Preview */}
          <div className="p-3 bg-white border border-slate-200 rounded-lg">
            <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
              Simulated Browser Tab Preview
            </span>
            <div className="h-12 bg-slate-200/70 border border-slate-300 rounded flex items-center px-3">
              <div className="bg-white border border-slate-300 rounded-t px-2.5 py-1 flex items-center gap-1.5 shadow-2xs max-w-[200px]">
                {safeImageSrc(formSettings.faviconUrl) ? (
                  <img
                    src={safeImageSrc(formSettings.faviconUrl)}
                    alt="Favicon"
                    className="w-3.5 h-3.5 object-contain rounded-xs"
                  />
                ) : (
                  <div className="w-3.5 h-3.5 rounded bg-indigo-600 flex items-center justify-center text-[8px] text-white font-bold">
                    T
                  </div>
                )}
                <span className="text-[11px] font-medium text-slate-700 truncate">
                  {formSettings.businessName || 'Textile Suite'}
                </span>
                <span className="text-[10px] text-slate-400 ml-1">×</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ======================================================== */}
      {/* 3. SIMULATED 80MM THERMAL RECEIPT ROLL PREVIEW */}
      {/* ======================================================== */}
      <div className="pt-2 border-t border-slate-200">
        <div className="flex items-center justify-between mb-2.5">
          <div className="flex items-center gap-2">
            <Eye className="w-4 h-4 text-slate-600" />
            <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wide">
              Live Simulated 80mm Thermal Receipt Preview
            </h4>
          </div>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
            Paper: {formSettings.receiptPaperSize}
          </span>
        </div>

        <div className="bg-slate-100 p-4 rounded-xl flex justify-center">
          <div className="bg-white text-black p-5 rounded shadow-md border border-slate-300 w-full max-w-[340px] font-mono text-[11px] leading-tight space-y-2 select-none">
            {/* Logo on thermal bill */}
            {formSettings.showLogoOnReceipt && (
              <div className="text-center pb-1">
                {safeImageSrc(formSettings.printerLogoUrl || formSettings.dashboardLogoUrl) ? (
                  <img
                    src={safeImageSrc(formSettings.printerLogoUrl || formSettings.dashboardLogoUrl)}
                    alt="Receipt Logo"
                    className="max-h-12 max-w-[180px] mx-auto object-contain filter grayscale contrast-150"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="font-extrabold text-sm tracking-wider uppercase border-b border-black pb-1">
                    *** {formSettings.businessName || 'ROYAL SILK MILLS'} ***
                  </div>
                )}
              </div>
            )}

            {/* Store details */}
            <div className="text-center space-y-0.5 border-b border-dashed border-slate-400 pb-2">
              <div
                className="font-bold text-xs uppercase leading-tight"
                style={getOrgNameFontCssStyle(formSettings, { includeSize: true })}
              >
                {formSettings.businessName || 'ROYAL SILK MILLS'}
              </div>
              <div
                className="text-[10px] text-slate-700"
                style={{
                  fontFamily: resolveFontFamilyCss(
                    formSettings.invoiceHeader?.branchNameFont?.fontFamily || 'Outfit',
                    formSettings.customReceiptFonts,
                    'sans-serif'
                  ),
                  fontStyle: formSettings.invoiceHeader?.branchNameFont?.fontStyle || 'italic',
                }}
              >
                {formSettings.tagline}
              </div>
              <div className="text-[10px] text-slate-700">{formSettings.address}</div>
              <div className="text-[10px]">
                Tax ID: <strong>{formSettings.gstinTaxId}</strong>
              </div>
              <div className="text-[10px]">PH: {formSettings.phone}</div>
            </div>

            {/* Bill info */}
            <div className="flex justify-between text-[10px] border-b border-dashed border-slate-400 pb-1.5">
              <div>
                <div>INV: <strong>{formSettings.invoicePrefix}8412</strong></div>
                <div>CUST: Eleanor Vance</div>
              </div>
              <div className="text-right">
                <div>DATE: 2026-09-07</div>
                <div>LOC: {currentLocation.name}</div>
              </div>
            </div>

            {/* Sample items */}
            <table className="w-full text-left text-[10px] border-b border-dashed border-slate-400 pb-1.5">
              <thead>
                <tr className="border-b border-black text-[9px] uppercase font-bold">
                  <th className="py-1">Item / Description</th>
                  <th className="py-1 text-right">Qty</th>
                  <th className="py-1 text-right">Amt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dotted divide-slate-300">
                <tr>
                  <td className="py-1">
                    <div className="font-bold">Damask Brocade Silk</div>
                    <div className="text-[9px] text-slate-600">@ {currency}48.00/m • 12% Tax</div>
                  </td>
                  <td className="py-1 text-right font-bold">6.0m</td>
                  <td className="py-1 text-right font-bold">{currency}288.00</td>
                </tr>
                <tr>
                  <td className="py-1">
                    <div className="font-bold">Organic Egyptian Cotton</div>
                    <div className="text-[9px] text-slate-600">@ {currency}16.00/m • 5% Tax</div>
                  </td>
                  <td className="py-1 text-right font-bold">5.0m</td>
                  <td className="py-1 text-right font-bold">{currency}80.00</td>
                </tr>
              </tbody>
            </table>

            {/* Totals */}
            <div className="space-y-1 text-right text-[10px] border-b border-dashed border-slate-400 pb-1.5">
              <div className="flex justify-between">
                <span>Subtotal:</span>
                <span>{currency}368.00</span>
              </div>
              {formSettings.showTaxBreakupOnReceipt && (
                <div className="flex justify-between text-slate-600">
                  <span>Tax Breakdown (5% + 12%):</span>
                  <span>{currency}38.56</span>
                </div>
              )}
              <div className="flex justify-between text-xs font-bold pt-1 border-t border-slate-400">
                <span>GRAND TOTAL:</span>
                <span>{currency}406.56</span>
              </div>
            </div>

            {/* Barcode & Footer */}
            <div className="text-center pt-1 space-y-1">
              <div className="font-mono text-[9px] text-slate-500">
                * {formSettings.invoicePrefix}8412 *
              </div>
              <div className="h-6 w-44 mx-auto bg-slate-900 rounded-xs flex items-center justify-center text-white text-[8px] font-mono tracking-widest">
                ||| | |||| | ||| |||| |
              </div>
              <div className="text-[9px] text-slate-600 italic">
                Thank you for choosing Royal Silk Mills!
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Save Action Footer */}
      <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="text-xs text-slate-500 flex items-center gap-1.5">
          <Database className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          <span>
            * All brand logos and organization assets are committed to Cloud Firestore Database and synchronized across all branches.
          </span>
        </div>
        <div className="flex items-center gap-2 self-end sm:self-auto">
          <button
            type="button"
            onClick={handleSaveAllToCloud}
            disabled={isSavingToCloud}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer disabled:opacity-50"
          >
            {isSavingToCloud ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Database className="w-3.5 h-3.5" />
            )}
            <span>Save & Commit to Cloud Database</span>
          </button>
        </div>
      </div>
    </div>
  );
};
