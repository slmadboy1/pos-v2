import React, { useState, useRef } from 'react';
import { Upload, Image as ImageIcon, X, Link, Check, Sparkles } from 'lucide-react';
import { safeImageSrc } from '../../utils/imageUtils';

interface ProductImageUploaderProps {
  value: string;
  onChange: (imageUrl: string) => void;
  label?: string;
}

const FABRIC_SAMPLE_SWATCHES = [
  {
    name: 'Sample Swatch 1',
    url: 'https://images.unsplash.com/photo-1610030469983-98e550d6193c?auto=format&fit=crop&w=600&q=80',
  },
  {
    name: 'Sample Swatch 2',
    url: 'https://images.unsplash.com/photo-1598033129183-c4f50c736f10?auto=format&fit=crop&w=600&q=80',
  },
  {
    name: 'Sample Swatch 3',
    url: 'https://images.unsplash.com/photo-1584917865442-de89df76afd3?auto=format&fit=crop&w=600&q=80',
  },
  {
    name: 'Sample Swatch 4',
    url: 'https://images.unsplash.com/photo-1528458876861-544fd1761a91?auto=format&fit=crop&w=600&q=80',
  },
  {
    name: 'Sample Swatch 5',
    url: 'https://images.unsplash.com/photo-1607083206968-13611e3d76db?auto=format&fit=crop&w=600&q=80',
  },
];

export const ProductImageUploader: React.FC<ProductImageUploaderProps> = ({
  value,
  onChange,
  label = 'Fabric Product Image',
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [customUrl, setCustomUrl] = useState('');
  const [uploadError, setUploadError] = useState<string | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      readFile(file);
    }
  };

  const readFile = (file: File) => {
    setUploadError(null);
    if (!file.type.startsWith('image/')) {
      setUploadError('Please upload a valid image file (PNG, JPG, WEBP, etc.).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onChange(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      readFile(file);
    }
  };

  const handleApplyUrl = (e: React.FormEvent) => {
    e.preventDefault();
    if (customUrl.trim()) {
      onChange(customUrl.trim());
      setCustomUrl('');
      setShowUrlInput(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
          {label}
        </label>
        <button
          type="button"
          onClick={() => setShowUrlInput(!showUrlInput)}
          className="text-[11px] text-indigo-600 hover:text-indigo-800 font-semibold inline-flex items-center gap-1 cursor-pointer"
        >
          <Link className="w-3 h-3" />
          <span>{showUrlInput ? 'Upload File' : 'Paste Image URL'}</span>
        </button>
      </div>

      {uploadError && (
        <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-semibold">
          {uploadError}
        </div>
      )}

      {showUrlInput ? (
        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2 text-xs">
          <div className="text-[11px] text-slate-500 font-medium">Enter web URL of product image:</div>
          <div className="flex gap-2">
            <input
              type="url"
              value={customUrl}
              onChange={(e) => setCustomUrl(e.target.value)}
              placeholder="https://example.com/fabric-photo.jpg"
              className="flex-1 px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-indigo-500 focus:outline-none font-mono"
            />
            <button
              type="button"
              onClick={handleApplyUrl}
              className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs cursor-pointer"
            >
              Apply
            </button>
          </div>
        </div>
      ) : null}

      {/* Main Drag-and-Drop & Preview Box */}
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`relative border-2 border-dashed rounded-xl p-3 sm:p-4 text-center transition-all ${
          isDragging
            ? 'border-indigo-500 bg-indigo-50/50'
            : value
            ? 'border-slate-300 bg-slate-50/60'
            : 'border-slate-300 hover:border-slate-400 bg-slate-50/40 hover:bg-slate-50'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          className="hidden"
        />

        {safeImageSrc(value) ? (
          <div className="flex items-center gap-4 text-left">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-lg overflow-hidden border border-slate-300 bg-white shrink-0 shadow-xs relative group">
              <img
                src={safeImageSrc(value)}
                alt="Product preview"
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
              />
            </div>
            <div className="flex-1 min-w-0 text-xs">
              <div className="font-bold text-slate-900 flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                <span>Image loaded successfully</span>
              </div>
              <p className="text-[11px] text-slate-500 truncate mt-0.5 font-mono">
                {value.startsWith('data:') ? 'Local file uploaded (embedded data)' : value}
              </p>
              <div className="mt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 font-semibold rounded border border-slate-300 text-[11px] cursor-pointer"
                >
                  Change Image
                </button>
                <button
                  type="button"
                  onClick={() => onChange('')}
                  className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold rounded border border-rose-200 text-[11px] flex items-center gap-1 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                  <span>Remove</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="py-3 cursor-pointer" onClick={() => fileInputRef.current?.click()}>
            <div className="w-10 h-10 rounded-full bg-indigo-50 text-indigo-600 border border-indigo-100 flex items-center justify-center mx-auto mb-2">
              <Upload className="w-5 h-5" />
            </div>
            <div className="text-xs font-bold text-slate-800">
              Click to browse or drag & drop product photo
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              PNG, JPG, WEBP or GIF (High resolution fabric swatches)
            </p>
          </div>
        )}
      </div>

      {/* Quick Swatch Presets */}
      <div>
        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1 flex items-center gap-1">
          <Sparkles className="w-3 h-3 text-amber-500" />
          <span>Or Pick Textile Swatch Preset:</span>
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
          {FABRIC_SAMPLE_SWATCHES.map((swatch) => (
            <button
              key={swatch.name}
              type="button"
              onClick={() => onChange(swatch.url)}
              className="flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 bg-white hover:bg-indigo-50 hover:border-indigo-300 text-[11px] text-slate-700 shrink-0 transition-colors cursor-pointer"
              title={`Use ${swatch.name} sample`}
            >
              {safeImageSrc(swatch.url) && (
                <img
                  src={safeImageSrc(swatch.url)}
                  alt=""
                  className="w-3.5 h-3.5 rounded object-cover"
                  referrerPolicy="no-referrer"
                />
              )}
              <span>{swatch.name}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
