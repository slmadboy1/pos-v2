import React, { useState, useRef, useMemo, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { FabricItem, BulkImageSettings } from '../../types';
import {
  X,
  Upload,
  Image as ImageIcon,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  Sparkles,
  Sliders,
  Search,
  Trash2,
  RefreshCw,
  FolderUp,
  FileCheck,
  Check,
  Eye,
  Info,
  Cloud,
} from 'lucide-react';
import {
  findProductMatch,
  compressImageFile,
  normalizeImageFilename,
  ImageMatchResult,
} from '../../utils/imageMatchingEngine';
import { safeImageSrc } from '../../utils/imageUtils';

interface BulkImageManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialFabrics?: FabricItem[];
  onSuccess?: (updatedCount: number) => void;
}

export const BulkImageManagerModal: React.FC<BulkImageManagerModalProps> = ({
  isOpen,
  onClose,
  initialFabrics,
  onSuccess,
}) => {
  const { fabrics, updateFabric, bulkUpdateFabricImages, storeSettings, updateStoreSettings } = useApp();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  // Active bulk image settings
  const activeSettings: BulkImageSettings = useMemo(() => {
    return (
      storeSettings.bulkImageSettings || {
        defaultMatchRule: 'smart_cascade',
        overwriteExistingImages: true,
        normalizeSpecialChars: true,
        caseSensitive: false,
        autoCompressImages: true,
        maxImageDimension: 800,
        compressionQuality: 0.82,
        matchByPartialWords: true,
        allowDragDropFolder: true,
      }
    );
  }, [storeSettings.bulkImageSettings]);

  // Local overrides during upload - default overwrite to true so users can replace demo images seamlessly
  const [matchRule, setMatchRule] = useState<BulkImageSettings['defaultMatchRule']>(
    activeSettings.defaultMatchRule
  );
  const [overwriteExisting, setOverwriteExisting] = useState<boolean>(
    storeSettings.bulkImageSettings?.overwriteExistingImages ?? true
  );
  const [autoCompress, setAutoCompress] = useState<boolean>(activeSettings.autoCompressImages);

  const [items, setItems] = useState<ImageMatchResult[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [filterMode, setFilterMode] = useState<'all' | 'matched' | 'unmatched'>('all');
  const [searchFilter, setSearchFilter] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Processing & progress states
  const [isApplying, setIsApplying] = useState(false);
  const [applyProgress, setApplyProgress] = useState<{ current: number; total: number; currentName: string } | null>(
    null
  );
  const [appliedCount, setAppliedCount] = useState<number | null>(null);

  // Clean up object URLs on unmount
  useEffect(() => {
    return () => {
      items.forEach((item) => {
        try {
          URL.revokeObjectURL(item.previewUrl);
        } catch {}
      });
    };
  }, [items]);

  // Filtering calculations (declared before early return to respect Rules of Hooks)
  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      // Tab filter
      if (filterMode === 'matched' && !item.matchedFabric) return false;
      if (filterMode === 'unmatched' && item.matchedFabric) return false;

      // Text search
      if (searchFilter.trim()) {
        const q = searchFilter.toLowerCase().trim();
        const matchesFile = item.originalFilename.toLowerCase().includes(q);
        const matchesFab = item.matchedFabric && (
          item.matchedFabric.name.toLowerCase().includes(q) ||
          item.matchedFabric.code.toLowerCase().includes(q) ||
          item.matchedFabric.barcode.toLowerCase().includes(q)
        );
        if (!matchesFile && !matchesFab) return false;
      }

      return true;
    });
  }, [items, filterMode, searchFilter]);

  const matchedCount = items.filter((i) => i.matchedFabric).length;
  const unmatchedCount = items.length - matchedCount;
  const existingImageOverlapCount = items.filter((i) => i.matchedFabric && i.hasExistingImage).length;

  if (!isOpen) return null;

  const catalog = initialFabrics || fabrics;

  const isImageFile = (f: File) => {
    if (!f) return false;
    if (f.type && f.type.startsWith('image/')) return true;
    return /\.(jpe?g|png|webp|avif|gif|bmp|svg)$/i.test(f.name);
  };

  // Process incoming files
  const processFiles = (fileList: FileList | File[]) => {
    setErrorMessage(null);
    const rawFiles = Array.from(fileList).filter(isImageFile);
    if (rawFiles.length === 0) {
      setErrorMessage('No valid image files found in selection. Supported formats: JPG, PNG, WEBP, AVIF, GIF, BMP, SVG.');
      return;
    }

    const effectiveSettings: BulkImageSettings = {
      ...activeSettings,
      defaultMatchRule: matchRule,
      overwriteExistingImages: overwriteExisting,
      autoCompressImages: autoCompress,
    };

    const newItems: ImageMatchResult[] = rawFiles.map((file) => {
      const cleanFilename = normalizeImageFilename(file.name, effectiveSettings);
      const matchResult = findProductMatch(file.name, catalog, effectiveSettings);
      const matchedFabric = matchResult.matchedFabric;

      return {
        file,
        previewUrl: URL.createObjectURL(file),
        originalFilename: file.name,
        cleanFilename,
        matchedFabric,
        matchType: matchResult.matchType,
        confidence: matchResult.confidence,
        hasExistingImage: Boolean(matchedFabric?.featuredImage),
        status: matchedFabric ? 'matched' : 'unmatched',
      };
    });

    setItems((prev) => [...prev, ...newItems]);
    setAppliedCount(null);
  };

  // Recursive directory reader for drag-and-drop
  const extractFilesFromDataTransfer = async (dt: DataTransfer): Promise<File[]> => {
    const files: File[] = [];
    const items = dt.items;

    if (items && items.length > 0 && typeof (items[0] as any).webkitGetAsEntry === 'function') {
      const traverseEntry = async (entry: any): Promise<void> => {
        if (!entry) return;
        if (entry.isFile) {
          await new Promise<void>((resolve) => {
            entry.file(
              (file: File) => {
                if (isImageFile(file)) files.push(file);
                resolve();
              },
              () => resolve()
            );
          });
        } else if (entry.isDirectory) {
          const dirReader = entry.createReader();
          const readBatch = async (): Promise<any[]> => {
            return new Promise((resolve) => {
              dirReader.readEntries((entries: any[]) => resolve(entries), () => resolve([]));
            });
          };
          let batch: any[] = [];
          do {
            batch = await readBatch();
            for (const child of batch) {
              await traverseEntry(child);
            }
          } while (batch && batch.length > 0);
        }
      };

      const entries: any[] = [];
      for (let i = 0; i < items.length; i++) {
        const entry = (items[i] as any).webkitGetAsEntry?.();
        if (entry) entries.push(entry);
      }
      for (const entry of entries) {
        await traverseEntry(entry);
      }

      if (files.length > 0) return files;
    }

    return Array.from(dt.files || []).filter(isImageFile);
  };

  // Drag and drop handlers
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer) {
      const extracted = await extractFilesFromDataTransfer(e.dataTransfer);
      if (extracted.length > 0) {
        processFiles(extracted);
      } else {
        setErrorMessage('No valid image files found in dropped folder or files.');
      }
    }
  };

  // Re-run matching with new rule
  const handleRerunMatching = (newRule: BulkImageSettings['defaultMatchRule']) => {
    setMatchRule(newRule);
    const effectiveSettings: BulkImageSettings = {
      ...activeSettings,
      defaultMatchRule: newRule,
      overwriteExistingImages: overwriteExisting,
      autoCompressImages: autoCompress,
    };

    setItems((prev) =>
      prev.map((item) => {
        // If user manually selected a fabric, keep it
        if (item.manualOverrideFabricId) {
          const manualFab = catalog.find((f) => f.id === item.manualOverrideFabricId) || null;
          return {
            ...item,
            matchedFabric: manualFab,
            status: manualFab ? 'matched' : 'unmatched',
          };
        }

        const matchResult = findProductMatch(item.originalFilename, catalog, effectiveSettings);
        const matched = matchResult.matchedFabric;
        return {
          ...item,
          matchedFabric: matched,
          matchType: matchResult.matchType,
          confidence: matchResult.confidence,
          hasExistingImage: Boolean(matched?.featuredImage),
          status: matched ? 'matched' : 'unmatched',
        };
      })
    );
  };

  // Manual fabric assignment
  const handleAssignManualFabric = (itemIndex: number, fabricId: string) => {
    setItems((prev) => {
      const copy = [...prev];
      const targetItem = copy[itemIndex];
      if (!targetItem) return prev;

      if (!fabricId) {
        // Clear assignment
        copy[itemIndex] = {
          ...targetItem,
          matchedFabric: null,
          matchType: 'unmatched',
          confidence: 0,
          manualOverrideFabricId: undefined,
          status: 'unmatched',
        };
      } else {
        const selected = catalog.find((f) => f.id === fabricId) || null;
        copy[itemIndex] = {
          ...targetItem,
          matchedFabric: selected,
          matchType: 'exact_name',
          confidence: 100,
          manualOverrideFabricId: fabricId,
          hasExistingImage: Boolean(selected?.featuredImage),
          status: selected ? 'matched' : 'unmatched',
        };
      }
      return copy;
    });
  };

  // Remove single item from list
  const handleRemoveItem = (index: number) => {
    setItems((prev) => {
      const copy = [...prev];
      const removed = copy.splice(index, 1);
      if (removed[0]) {
        try {
          URL.revokeObjectURL(removed[0].previewUrl);
        } catch {}
      }
      return copy;
    });
  };

  // Clear all items
  const handleClearAll = () => {
    items.forEach((item) => {
      try {
        URL.revokeObjectURL(item.previewUrl);
      } catch {}
    });
    setItems([]);
    setAppliedCount(null);
  };

  // Apply matched images to inventory products
  const handleApplyImages = async (forceOverwrite = false) => {
    setErrorMessage(null);
    const effectiveOverwrite = forceOverwrite || overwriteExisting;
    if (forceOverwrite && !overwriteExisting) {
      setOverwriteExisting(true);
    }

    // Determine which items should be applied
    const eligibleItems = items.filter((item) => {
      if (!item.matchedFabric) return false;
      if (!effectiveOverwrite && item.hasExistingImage) return false;
      return true;
    });

    if (eligibleItems.length === 0) {
      if (items.filter((i) => i.matchedFabric).length > 0) {
        setErrorMessage(
          'All matched products already have photos assigned. Please toggle "Overwrite existing product images" or click below to replace them.'
        );
      } else {
        setErrorMessage('No matched products to update. Please assign products manually or upload images that match SKU, Name, or Barcode.');
      }
      return;
    }

    setIsApplying(true);
    let updatedCount = 0;
    const updatesToApply: { fabricId: string; featuredImage: string }[] = [];

    for (let i = 0; i < eligibleItems.length; i++) {
      const item = eligibleItems[i];
      const fabric = item.matchedFabric!;

      setApplyProgress({
        current: i + 1,
        total: eligibleItems.length,
        currentName: `${fabric.name} (processing & optimizing)`,
      });

      try {
        let finalImageUrl: string;

        if (autoCompress) {
          finalImageUrl = await compressImageFile(
            item.file,
            activeSettings.maxImageDimension || 800,
            activeSettings.compressionQuality || 0.82
          );
        } else {
          // Read raw file as data URL without compression
          finalImageUrl = await new Promise((res, rej) => {
            const reader = new FileReader();
            reader.onload = (e) => res(e.target?.result as string);
            reader.onerror = rej;
            reader.readAsDataURL(item.file);
          });
        }

        updatesToApply.push({
          fabricId: fabric.id,
          featuredImage: finalImageUrl,
        });

        updatedCount++;
      } catch (err) {
        console.error(`Failed to process image for ${fabric.name}:`, err);
      }
    }

    if (updatesToApply.length > 0) {
      setApplyProgress({
        current: eligibleItems.length,
        total: eligibleItems.length,
        currentName: `Writing ${updatesToApply.length} images directly to Cloud Firestore Database...`,
      });
      await bulkUpdateFabricImages(updatesToApply);
    }

    setIsApplying(false);
    setApplyProgress(null);
    setAppliedCount(updatedCount);

    if (onSuccess) {
      onSuccess(updatedCount);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/80 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="relative w-full max-w-5xl bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col max-h-[92vh] overflow-hidden text-slate-900 dark:text-slate-100">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-indigo-600 text-white rounded-xl shadow-xs">
              <ImageIcon className="w-5 h-5 text-indigo-100" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                  Bulk Product Image Uploader & Matcher
                </h2>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 font-bold uppercase">
                  Auto-Sync
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-bold uppercase flex items-center gap-1">
                  <Cloud className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                  Firestore DB
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Upload 10 to 200+ fabric photos. Automatically matched & persisted directly to Cloud Firestore database.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            title="Close Uploader"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Upload Zone & Rule Configuration */}
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 space-y-4 bg-white dark:bg-slate-900">
          {/* Hidden File Inputs */}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              if (e.target.files) processFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <input
            ref={folderInputRef}
            type="file"
            // @ts-ignore
            webkitdirectory="true"
            // @ts-ignore
            directory="true"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files) processFiles(e.target.files);
              e.target.value = '';
            }}
          />

          {/* Drag & Drop Area */}
          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={`border-2 border-dashed rounded-xl p-5 sm:p-6 text-center transition-all cursor-pointer ${
              isDragging
                ? 'border-indigo-500 bg-indigo-50/60 dark:bg-indigo-950/30 scale-[1.005]'
                : 'border-slate-300 dark:border-slate-700 hover:border-indigo-400 bg-slate-50/50 dark:bg-slate-950/30'
            }`}
            onClick={() => fileInputRef.current?.click()}
          >
            <div className="flex flex-col items-center justify-center gap-2">
              <div className="w-12 h-12 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shadow-xs">
                <Upload className="w-6 h-6" />
              </div>
              <div className="text-sm font-bold text-slate-800 dark:text-slate-200">
                Drag & drop product images here, or{' '}
                <span className="text-indigo-600 dark:text-indigo-400 underline">browse files</span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md">
                Images named like <span className="font-mono font-semibold">"Pure Silk Saree.jpg"</span>,{' '}
                <span className="font-mono font-semibold">"SLK-01.png"</span>, or{' '}
                <span className="font-mono font-semibold">"890123456.webp"</span> are automatically mapped.
              </p>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    folderInputRef.current?.click();
                  }}
                  className="px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-100 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <FolderUp className="w-3.5 h-3.5 text-indigo-500" />
                  <span>Select Entire Folder</span>
                </button>
              </div>
            </div>
          </div>

          {/* Quick Rule & Overwrite Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs bg-slate-50 dark:bg-slate-950 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
            {/* Matching Priority Mode */}
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1">
                <Sliders className="w-3.5 h-3.5 text-indigo-500" />
                Match Rule:
              </span>
              <select
                aria-label="Match Rule"
                value={matchRule}
                onChange={(e) => handleRerunMatching(e.target.value as any)}
                className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-semibold px-2.5 py-1.5 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="smart_cascade">Smart Auto-Cascade (Name → SKU → Barcode)</option>
                <option value="exact_name">Exact Product Name Only</option>
                <option value="sku_code">Exact SKU / Code Only</option>
                <option value="barcode">Exact Barcode Only</option>
              </select>
            </div>

            {/* Overwrite & Compress Toggles */}
            <div className="flex items-center gap-4 flex-wrap">
              <label className="flex items-center gap-1.5 cursor-pointer font-medium select-none text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={overwriteExisting}
                  onChange={(e) => setOverwriteExisting(e.target.checked)}
                  className="rounded text-indigo-600 focus:ring-indigo-500"
                />
                <span>Overwrite existing product images</span>
              </label>

              <label className="flex items-center gap-1.5 cursor-pointer font-medium select-none text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={autoCompress}
                  onChange={(e) => setAutoCompress(e.target.checked)}
                  className="rounded text-indigo-600 focus:ring-indigo-500"
                />
                <span>Auto-compress to WebP (max 800px)</span>
              </label>
            </div>
          </div>
        </div>

        {/* Application Success Banner */}
        {appliedCount !== null && (
          <div className="p-3 bg-emerald-50 dark:bg-emerald-950/60 border-b border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-2 px-5 animate-in fade-in">
            <div className="flex items-center gap-2 font-bold">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                Successfully updated and saved {appliedCount} fabric product images directly to Cloud Firestore Database!
              </span>
            </div>
            <button
              type="button"
              onClick={() => setAppliedCount(null)}
              className="text-xs font-semibold underline text-emerald-800 dark:text-emerald-300 hover:opacity-80 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Error Banner */}
        {errorMessage && (
          <div className="p-3 bg-rose-50 dark:bg-rose-950/60 border-b border-rose-200 dark:border-rose-800 text-xs text-rose-900 dark:text-rose-200 flex items-center justify-between gap-3 px-5 animate-in fade-in">
            <div className="flex items-center gap-2 font-medium">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{errorMessage}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {matchedCount > 0 && !overwriteExisting && (
                <button
                  type="button"
                  onClick={() => handleApplyImages(true)}
                  className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg text-xs transition-colors cursor-pointer"
                >
                  Overwrite & Apply Now ({matchedCount})
                </button>
              )}
              <button
                type="button"
                onClick={() => setErrorMessage(null)}
                className="text-xs font-semibold text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Progress Bar (during batch application) */}
        {applyProgress && (
          <div className="p-4 bg-indigo-50 dark:bg-indigo-950/60 border-b border-indigo-200 dark:border-indigo-800 space-y-1.5 px-5">
            <div className="flex items-center justify-between text-xs font-bold text-indigo-950 dark:text-indigo-200">
              <div className="flex items-center gap-2">
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-indigo-600" />
                <span>
                  Processing & Saving Image {applyProgress.current} of {applyProgress.total}...
                </span>
              </div>
              <span className="font-mono">
                {Math.round((applyProgress.current / applyProgress.total) * 100)}%
              </span>
            </div>
            <div className="text-[11px] text-indigo-800 dark:text-indigo-300 truncate font-mono">
              Target Product: {applyProgress.currentName}
            </div>
            <div className="w-full bg-indigo-200 dark:bg-indigo-900 h-2 rounded-full overflow-hidden">
              <div
                className="bg-indigo-600 h-full rounded-full transition-all duration-150"
                style={{
                  width: `${(applyProgress.current / applyProgress.total) * 100}%`,
                }}
              />
            </div>
          </div>
        )}

        {/* Staged Items Matrix Toolbar */}
        {items.length > 0 && (
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-wrap items-center justify-between gap-3 text-xs">
            {/* Filter Tabs */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setFilterMode('all')}
                className={`px-3 py-1.5 rounded-lg font-bold transition-colors cursor-pointer ${
                  filterMode === 'all'
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                All Images ({items.length})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('matched')}
                className={`px-3 py-1.5 rounded-lg font-bold transition-colors cursor-pointer ${
                  filterMode === 'matched'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                Matched ({matchedCount})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('unmatched')}
                className={`px-3 py-1.5 rounded-lg font-bold transition-colors cursor-pointer ${
                  filterMode === 'unmatched'
                    ? 'bg-rose-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                Unmatched ({unmatchedCount})
              </button>
            </div>

            {/* Search within uploaded batch */}
            <div className="flex items-center gap-2 flex-1 max-w-xs">
              <div className="relative w-full">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5 pointer-events-none" />
                <input
                  type="text"
                  value={searchFilter}
                  onChange={(e) => setSearchFilter(e.target.value)}
                  placeholder="Filter uploaded photos..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              </div>
            </div>

            {/* Clear All */}
            <button
              type="button"
              onClick={handleClearAll}
              className="text-xs font-semibold text-rose-600 hover:text-rose-800 dark:text-rose-400 flex items-center gap-1 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear Batch</span>
            </button>
          </div>
        )}

        {/* Scrollable Items Matrix */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3">
          {items.length === 0 ? (
            <div className="py-16 text-center text-slate-400 dark:text-slate-500 space-y-2">
              <ImageIcon className="w-12 h-12 mx-auto text-slate-300 dark:text-slate-600" />
              <div className="font-bold text-sm text-slate-600 dark:text-slate-400">
                No images queued for matching
              </div>
              <p className="text-xs max-w-sm mx-auto">
                Drag and drop your fabric photos into the box above, or choose an entire folder to begin.
              </p>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="py-12 text-center text-slate-400 text-xs">
              No images match the current filter or search criteria.
            </div>
          ) : (
            filteredItems.map((item, idx) => {
              const originalIndex = items.indexOf(item);
              const isMatched = Boolean(item.matchedFabric);

              return (
                <div
                  key={`${item.originalFilename}_${originalIndex}`}
                  className={`p-3.5 rounded-xl border transition-all flex flex-col md:flex-row items-start md:items-center justify-between gap-4 ${
                    isMatched
                      ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-indigo-300'
                      : 'bg-rose-50/40 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/40'
                  }`}
                >
                  {/* Left: Uploaded File Thumbnail & Info */}
                  <div className="flex items-center gap-3 min-w-[260px] max-w-sm">
                    <div className="relative w-14 h-14 rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0 flex items-center justify-center">
                      {safeImageSrc(item.previewUrl) ? (
                        <img
                          src={safeImageSrc(item.previewUrl)}
                          alt={item.originalFilename}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ImageIcon className="w-5 h-5 text-slate-300" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate" title={item.originalFilename}>
                        {item.originalFilename}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                        {(item.file.size / 1024).toFixed(1)} KB • {item.file.type.split('/')[1]?.toUpperCase()}
                      </div>
                      <div className="text-[10px] text-indigo-600 dark:text-indigo-400 truncate">
                        Key: <span className="font-mono font-medium">{item.cleanFilename}</span>
                      </div>
                    </div>
                  </div>

                  {/* Center: Match Badge */}
                  <div className="flex items-center gap-2 shrink-0">
                    <ArrowRight className="w-4 h-4 text-slate-400 hidden md:block" />
                    {isMatched ? (
                      <div className="flex flex-col items-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                            item.matchType === 'exact_name'
                              ? 'bg-emerald-100 text-emerald-800 border border-emerald-300 dark:bg-emerald-950 dark:text-emerald-300'
                              : item.matchType === 'sku_code'
                              ? 'bg-indigo-100 text-indigo-800 border border-indigo-300 dark:bg-indigo-950 dark:text-indigo-300'
                              : item.matchType === 'barcode'
                              ? 'bg-blue-100 text-blue-800 border border-blue-300 dark:bg-blue-950 dark:text-blue-300'
                              : 'bg-amber-100 text-amber-800 border border-amber-300 dark:bg-amber-950 dark:text-amber-300'
                          }`}
                        >
                          {item.matchType === 'exact_name'
                            ? 'Exact Name Match'
                            : item.matchType === 'sku_code'
                            ? 'SKU Code Match'
                            : item.matchType === 'barcode'
                            ? 'Barcode Match'
                            : 'Partial Name Match'}
                        </span>
                        {item.hasExistingImage && (
                          <span className="text-[9px] text-amber-600 dark:text-amber-400 mt-0.5">
                            {overwriteExisting ? 'Will Overwrite Existing' : 'Has Image (Skipped)'}
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-rose-100 text-rose-800 border border-rose-300 dark:bg-rose-950 dark:text-rose-300">
                        No Auto Match
                      </span>
                    )}
                  </div>

                  {/* Right: Matched Product or Manual Selection Dropdown */}
                  <div className="flex items-center gap-3 flex-1 min-w-[280px]">
                    {isMatched && item.matchedFabric ? (
                      <div className="flex items-center gap-3 flex-1 p-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60">
                        {/* Current Image vs New */}
                        <div className="w-10 h-10 rounded-md overflow-hidden bg-slate-200 dark:bg-slate-700 shrink-0 border border-slate-300 dark:border-slate-600">
                          {safeImageSrc(item.matchedFabric.featuredImage) ? (
                            <img
                              src={safeImageSrc(item.matchedFabric.featuredImage)}
                              alt="Current"
                              className="w-full h-full object-cover"
                              title="Current Product Image"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[10px] text-slate-400 font-bold">
                              No Pic
                            </div>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                            {item.matchedFabric.name}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-2">
                            <span className="font-mono">{item.matchedFabric.code}</span>
                            <span>•</span>
                            <span>{item.matchedFabric.category}</span>
                            <span>•</span>
                            <span className="font-mono">{item.matchedFabric.barcode}</span>
                          </div>
                        </div>
                      </div>
                    ) : (
                      /* Manual Assign Dropdown */
                      <div className="flex-1">
                        <select
                          aria-label="Assign to Product"
                          value={item.matchedFabric?.id || ''}
                          onChange={(e) => handleAssignManualFabric(originalIndex, e.target.value)}
                          className="w-full p-2 bg-white dark:bg-slate-800 border border-rose-300 dark:border-rose-800 rounded-lg text-xs font-medium focus:outline-none focus:ring-1 focus:ring-indigo-500"
                        >
                          <option value="">-- Choose Product Manually --</option>
                          {catalog.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.name} ({f.code} • {f.barcode})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {/* Change / Reassign Button if already matched */}
                    {isMatched && (
                      <select
                        aria-label="Reassign Product"
                        value={item.matchedFabric?.id || ''}
                        onChange={(e) => handleAssignManualFabric(originalIndex, e.target.value)}
                        className="text-[11px] p-1.5 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded text-slate-600 dark:text-slate-300 cursor-pointer max-w-[120px]"
                        title="Reassign to another product"
                      >
                        <option value={item.matchedFabric?.id || ''}>Change...</option>
                        {catalog.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name}
                          </option>
                        ))}
                      </select>
                    )}

                    {/* Delete Item */}
                    <button
                      type="button"
                      onClick={() => handleRemoveItem(originalIndex)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                      title="Remove image from batch"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer Summary & Action */}
        <div className="p-4 sm:p-5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-600 dark:text-slate-400 space-y-0.5">
            <div>
              Total: <strong>{items.length}</strong> photos • Matched:{' '}
              <strong className="text-emerald-600 dark:text-emerald-400">{matchedCount}</strong> • Unmatched:{' '}
              <strong className="text-rose-600 dark:text-rose-400">{unmatchedCount}</strong>
            </div>
            {existingImageOverlapCount > 0 && !overwriteExisting && (
              <div className="text-[11px] text-amber-600 dark:text-amber-400">
                Notice: {existingImageOverlapCount} matched products already have images and will be skipped
                (enable overwrite above to update).
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold rounded-xl text-xs transition-colors cursor-pointer"
            >
              Close
            </button>

            {existingImageOverlapCount > 0 && !overwriteExisting && matchedCount === existingImageOverlapCount ? (
              <button
                type="button"
                disabled={isApplying}
                onClick={() => handleApplyImages(true)}
                className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 dark:disabled:bg-slate-800 text-white font-bold rounded-xl text-xs flex items-center gap-2 shadow-md transition-all cursor-pointer disabled:cursor-not-allowed"
              >
                {isApplying ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin text-white" />
                    <span>Applying Images...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-white" />
                    <span>Overwrite & Apply ({matchedCount} Products)</span>
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                disabled={isApplying || matchedCount === 0 || (!overwriteExisting && matchedCount - existingImageOverlapCount <= 0)}
                onClick={() => handleApplyImages(false)}
                className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 dark:disabled:bg-slate-800 text-white font-bold rounded-xl text-xs flex items-center gap-2 shadow-md transition-all cursor-pointer disabled:cursor-not-allowed"
              >
                {isApplying ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin text-white" />
                    <span>Applying Images...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-white" />
                    <span>
                      Apply Images to {overwriteExisting ? matchedCount : Math.max(0, matchedCount - existingImageOverlapCount)}{' '}
                      Products
                    </span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
