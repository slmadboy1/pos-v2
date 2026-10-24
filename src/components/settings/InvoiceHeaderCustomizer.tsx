import React, { useState } from 'react';
import { StoreSettings, Location, InvoiceHeaderSettings } from '../../types';
import { getCurrencySymbol } from '../../utils/currencyUtils';
import {
  FileText,
  Sliders,
  Check,
  RotateCcw,
  Printer,
  Eye,
  Type,
  AlignCenter,
  AlignLeft,
  Columns,
  Sparkles,
  Save,
  Building,
  Phone,
  Mail,
  Receipt,
  HelpCircle,
} from 'lucide-react';
import { printTestReceipt } from '../../utils/printReceipt';

interface InvoiceHeaderCustomizerProps {
  settings: StoreSettings;
  location: Location;
  onUpdateHeader: (newHeader: InvoiceHeaderSettings) => void;
  onSave: () => void;
}

const DEFAULT_HEADER: InvoiceHeaderSettings = {
  invoiceTitle: 'TAX INVOICE',
  subTitle: 'Pure Silk Weaves, Fine Textiles & Suiting Fabrics',
  headerLine1: 'REG: 17111-2018-CORP | CORP LIC: 02-009988',
  headerLine2: 'State / Region: Metro Commercial | Reg No: 88201',
  websiteOrSocial: 'www.royalsilkmills.com | IG: @royalsilkmills',
  headerAlignment: 'center',
  headerBorderBottom: 'dashed',
  showLogo: true,
  showBusinessName: true,
  showTagline: true,
  showBranchAddress: true,
  showPhone: true,
  showEmail: true,
  showGstin: true,
  showCashierName: true,
  showTerminalOrCounter: true,
  showCustomerDetails: true,
  showCustomerGstin: true,
  showReturnPolicyNote: true,
  invoiceNumberLabel: 'Bill No',
  dateLabel: 'Date',
  customWelcomeMessage: '*** WELCOME TO ROYAL SILK MILLS ***',
  thankYouMessage: '*** THANK YOU FOR VISITING • VISIT AGAIN ***',
  returnPolicyNote:
    '1. Goods once cut from running fabric rolls cannot be returned or refunded.\n2. In-store fabric exchange permitted within 7 days against original bill.\n3. Defective material claims must be lodged within 48 hours.',
};

export const InvoiceHeaderCustomizer: React.FC<InvoiceHeaderCustomizerProps> = ({
  settings,
  location,
  onUpdateHeader,
  onSave,
}) => {
  const currentHeader: InvoiceHeaderSettings = {
    ...DEFAULT_HEADER,
    ...(settings.invoiceHeader || {}),
  };

  const [headerState, setHeaderState] = useState<InvoiceHeaderSettings>(currentHeader);
  const [previewPaperSize, setPreviewPaperSize] = useState<'80mm' | '58mm' | 'a4'>('80mm');
  const [isPrinting, setIsPrinting] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  const updateField = <K extends keyof InvoiceHeaderSettings>(key: K, value: InvoiceHeaderSettings[K]) => {
    const updated = { ...headerState, [key]: value };
    setHeaderState(updated);
    onUpdateHeader(updated);
  };

  const applyPreset = (preset: 'standard_tax' | 'retail_memo' | 'proforma_estimate' | 'boutique_minimal') => {
    let presetValues: Partial<InvoiceHeaderSettings> = {};
    if (preset === 'standard_tax') {
      presetValues = {
        invoiceTitle: 'TAX INVOICE',
        subTitle: 'Pure Silk Weaves, Fine Textiles & Suiting Fabrics',
        invoiceNumberLabel: 'Tax Invoice No',
        dateLabel: 'Invoice Date',
        headerAlignment: 'center',
        headerBorderBottom: 'dashed',
        showGstin: true,
        showCustomerGstin: true,
        customWelcomeMessage: '*** WELCOME TO ROYAL SILK MILLS ***',
        thankYouMessage: '*** THANK YOU FOR VISITING • VISIT AGAIN ***',
      };
    } else if (preset === 'retail_memo') {
      presetValues = {
        invoiceTitle: 'RETAIL CASH MEMO',
        subTitle: 'Fashion Fabrics & Dress Materials',
        invoiceNumberLabel: 'Memo #',
        dateLabel: 'Date',
        headerAlignment: 'center',
        headerBorderBottom: 'solid',
        showGstin: true,
        showCustomerGstin: false,
        customWelcomeMessage: '*** RETAIL CASH MEMO ***',
        thankYouMessage: 'Goods once cut cannot be refunded.',
      };
    } else if (preset === 'proforma_estimate') {
      presetValues = {
        invoiceTitle: 'PROFORMA / ESTIMATE QUOTATION',
        subTitle: 'Non-Fiscal Estimation Document (Subject to Stock)',
        invoiceNumberLabel: 'Estimate #',
        dateLabel: 'Quotation Date',
        headerAlignment: 'split',
        headerBorderBottom: 'double',
        showGstin: false,
        showCustomerGstin: true,
        customWelcomeMessage: '--- ESTIMATE ONLY (NOT A TAX BILL) ---',
        thankYouMessage: 'Prices valid for 7 days from quote date.',
      };
    } else if (preset === 'boutique_minimal') {
      presetValues = {
        invoiceTitle: 'EXCLUSIVE TEXTILE BOUTIQUE',
        subTitle: 'Artisanal Handlooms & Brocades',
        invoiceNumberLabel: 'Receipt #',
        dateLabel: 'Date',
        headerAlignment: 'center',
        headerBorderBottom: 'dashed',
        showGstin: true,
        showCustomerGstin: false,
        customWelcomeMessage: '✨ ROYAL TEXTILE ATELIER ✨',
        thankYouMessage: 'Thank you for supporting handloom weavers.',
      };
    }

    const updated = { ...headerState, ...presetValues };
    setHeaderState(updated);
    onUpdateHeader(updated);
    showNotice(`Applied "${preset.replace('_', ' ').toUpperCase()}" preset!`);
  };

  const showNotice = (msg: string) => {
    setFeedbackMsg(msg);
    setTimeout(() => setFeedbackMsg(null), 3000);
  };

  const handleTestPrint = async () => {
    setIsPrinting(true);
    try {
      const mergedSettings: StoreSettings = {
        ...settings,
        invoiceHeader: headerState,
      };
      await printTestReceipt(mergedSettings, location);
      showNotice('Test print dispatched with custom header!');
    } catch (err) {
      console.error(err);
      showNotice('Could not launch printer window. Check browser popups.');
    } finally {
      setIsPrinting(false);
    }
  };

  const resetDefaults = () => {
    setHeaderState(DEFAULT_HEADER);
    onUpdateHeader(DEFAULT_HEADER);
    showNotice('Invoice header reset to defaults');
  };

  const currency = getCurrencySymbol(settings);

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-indigo-50 via-white to-blue-50 p-4 rounded-xl border border-indigo-100">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
            <Sliders className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h4 className="text-sm font-black text-slate-900 uppercase tracking-wide">
                Invoice Header & Template Customizer
              </h4>
              <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 text-[10px] font-bold">
                Live Editable
              </span>
            </div>
            <p className="text-xs text-slate-600">
              Customize title branding, statutory lines, alignment, and toggles across Thermal POS and A4 receipts.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={resetDefaults}
            className="px-2.5 py-1.5 bg-white hover:bg-slate-100 text-slate-600 border border-slate-300 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Defaults</span>
          </button>
          <button
            type="button"
            onClick={handleTestPrint}
            disabled={isPrinting}
            className="px-3 py-1.5 bg-slate-800 hover:bg-slate-900 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer disabled:opacity-50"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{isPrinting ? 'Printing...' : 'Test Print Preview'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onSave();
              showNotice('Invoice header configuration saved successfully!');
            }}
            className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save Header</span>
          </button>
        </div>
      </div>

      {feedbackMsg && (
        <div className="p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold rounded-lg flex items-center gap-2 animate-in fade-in">
          <Check className="w-4 h-4 text-emerald-600" />
          <span>{feedbackMsg}</span>
        </div>
      )}

      {/* Quick Template Presets */}
      <div className="p-3.5 bg-white border border-slate-200 rounded-xl">
        <div className="text-xs font-bold text-slate-700 mb-2 flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-amber-500" />
          <span>Quick Header Presets (Click to Apply)</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {[
            { id: 'standard_tax', name: 'Tax Invoice (GST)', desc: 'Full legal tax invoice format' },
            { id: 'retail_memo', name: 'Retail Cash Memo', desc: 'Fast counter cash memo' },
            { id: 'proforma_estimate', name: 'Estimate / Quotation', desc: 'Non-fiscal proforma rate quote' },
            { id: 'boutique_minimal', name: 'Boutique Atelier', desc: 'Clean luxury aesthetic layout' },
          ].map((pr) => (
            <button
              key={pr.id}
              type="button"
              onClick={() => applyPreset(pr.id as any)}
              className="p-2 text-left rounded-lg border border-slate-200 hover:border-indigo-400 hover:bg-indigo-50/40 transition-all cursor-pointer group"
            >
              <div className="text-xs font-bold text-slate-900 group-hover:text-indigo-700">{pr.name}</div>
              <div className="text-[10px] text-slate-500 mt-0.5">{pr.desc}</div>
            </button>
          ))}
        </div>
      </div>

      {/* Main 2-Column Grid: Form Controls vs Real-Time Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left Column: Form Controls (7 cols) */}
        <div className="lg:col-span-7 space-y-4">
          {/* Section 1: Titles & Badging */}
          <div className="p-4 bg-white border border-slate-200 rounded-xl space-y-3">
            <div className="text-xs font-bold text-slate-900 uppercase tracking-wide flex items-center gap-1.5 border-b border-slate-100 pb-2">
              <Type className="w-4 h-4 text-indigo-600" />
              <span>1. Header Titles & Document Classification</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="font-semibold text-slate-700 block mb-1">
                  Primary Invoice Title <span className="text-rose-500">*</span>
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={headerState.invoiceTitle}
                    onChange={(e) => updateField('invoiceTitle', e.target.value)}
                    placeholder="TAX INVOICE"
                    className="flex-1 px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-bold uppercase focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                  />
                  <select
                    onChange={(e) => {
                      if (e.target.value) updateField('invoiceTitle', e.target.value);
                    }}
                    className="px-2.5 py-2 border border-slate-300 rounded-lg bg-slate-50 text-slate-700 font-semibold text-xs"
                    defaultValue=""
                  >
                    <option value="" disabled>
                      Quick Title...
                    </option>
                    <option value="TAX INVOICE">TAX INVOICE</option>
                    <option value="ORIGINAL TAX INVOICE - RECIPIENT COPY">ORIGINAL RECIPIENT COPY</option>
                    <option value="RETAIL CASH MEMO">RETAIL CASH MEMO</option>
                    <option value="BILL OF SUPPLY">BILL OF SUPPLY</option>
                    <option value="ESTIMATE / PROFORMA">ESTIMATE / PROFORMA</option>
                    <option value="DELIVERY NOTE">DELIVERY NOTE</option>
                    <option value="DUPLICATE COPY">DUPLICATE COPY</option>
                  </select>
                </div>
                <span className="text-[10px] text-slate-400 mt-0.5 block">
                  Displayed inside a bold regulatory banner at the top of the receipt.
                </span>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Subtitle / Trade Tagline</label>
                <input
                  type="text"
                  value={headerState.subTitle || ''}
                  onChange={(e) => updateField('subTitle', e.target.value)}
                  placeholder="Luxury Silks, Fine Worsteds & Designer Textiles"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Custom Welcome / Salutation Line</label>
                <input
                  type="text"
                  value={headerState.customWelcomeMessage || ''}
                  onChange={(e) => updateField('customWelcomeMessage', e.target.value)}
                  placeholder="*** WELCOME TO ROYAL SILK MILLS ***"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-mono text-[11px] focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Section 2: Statutory Lines & Brand Credential Texts */}
          <div className="p-4 bg-white border border-slate-200 rounded-xl space-y-3">
            <div className="text-xs font-bold text-slate-900 uppercase tracking-wide flex items-center gap-1.5 border-b border-slate-100 pb-2">
              <Building className="w-4 h-4 text-indigo-600" />
              <span>2. Statutory Details, Trade Licences & Social Links</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Secondary Statutory Line 1 (CIN / MSME)</label>
                <input
                  type="text"
                  value={headerState.headerLine1 || ''}
                  onChange={(e) => updateField('headerLine1', e.target.value)}
                  placeholder="REG: 17111-2018-CORP | CORP LIC: 02-009988"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-mono text-[11px] focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Secondary Statutory Line 2 (State / License)</label>
                <input
                  type="text"
                  value={headerState.headerLine2 || ''}
                  onChange={(e) => updateField('headerLine2', e.target.value)}
                  placeholder="State / Region: Metro Commercial | Reg No: 88201"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-mono text-[11px] focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="font-semibold text-slate-700 block mb-1">Website URL / Instagram / Social Media</label>
                <input
                  type="text"
                  value={headerState.websiteOrSocial || ''}
                  onChange={(e) => updateField('websiteOrSocial', e.target.value)}
                  placeholder="www.royalsilkmills.com | IG: @royalsilkmills"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-mono text-[11px] focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Section 3: Alignment, Borders & Labels */}
          <div className="p-4 bg-white border border-slate-200 rounded-xl space-y-3">
            <div className="text-xs font-bold text-slate-900 uppercase tracking-wide flex items-center gap-1.5 border-b border-slate-100 pb-2">
              <AlignCenter className="w-4 h-4 text-indigo-600" />
              <span>3. Layout Geometry, Dividers & Meta Labels</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Header Text Alignment</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { id: 'center', label: 'Centered', icon: AlignCenter },
                    { id: 'left', label: 'Left Aligned', icon: AlignLeft },
                    { id: 'split', label: 'Split Columns', icon: Columns },
                  ].map((al) => {
                    const Icon = al.icon;
                    return (
                      <button
                        key={al.id}
                        type="button"
                        onClick={() => updateField('headerAlignment', al.id as any)}
                        className={`p-2 rounded-lg border text-center font-bold flex flex-col items-center gap-1 cursor-pointer transition-all ${
                          headerState.headerAlignment === al.id
                            ? 'bg-indigo-50 border-indigo-600 text-indigo-700 ring-2 ring-indigo-200'
                            : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span className="text-[10px]">{al.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Header Bottom Divider Line</label>
                <select
                  value={headerState.headerBorderBottom}
                  onChange={(e) => updateField('headerBorderBottom', e.target.value as any)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-semibold focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                >
                  <option value="dashed">Dashed Line (- - - - -)</option>
                  <option value="solid">Single Solid Line (─────)</option>
                  <option value="double">Double Border Line (═════)</option>
                  <option value="none">None (Clean Minimalist)</option>
                </select>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Bill / Invoice Number Label</label>
                <input
                  type="text"
                  value={headerState.invoiceNumberLabel}
                  onChange={(e) => updateField('invoiceNumberLabel', e.target.value)}
                  placeholder="Bill No"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-semibold focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Invoice Date Label</label>
                <input
                  type="text"
                  value={headerState.dateLabel}
                  onChange={(e) => updateField('dateLabel', e.target.value)}
                  placeholder="Date"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-semibold focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Section 4: Granular Field Visibility Toggles */}
          <div className="p-4 bg-white border border-slate-200 rounded-xl space-y-3">
            <div className="text-xs font-bold text-slate-900 uppercase tracking-wide flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="flex items-center gap-1.5">
                <Receipt className="w-4 h-4 text-indigo-600" />
                <span>4. Header Fields Visibility Matrix</span>
              </span>
              <span className="text-[10px] text-slate-400 font-normal">Toggle elements on or off</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              {[
                { key: 'showLogo', label: 'Store Brand Logo', desc: 'Prints logo if uploaded' },
                { key: 'showBusinessName', label: 'Business Name', desc: 'Royal Silk Mills' },
                { key: 'showTagline', label: 'Tagline / Subtitle', desc: 'Textile specialty description' },
                { key: 'showBranchAddress', label: 'Branch / Showroom Address', desc: 'Current store location' },
                { key: 'showPhone', label: 'Phone Numbers', desc: 'Showroom customer care' },
                { key: 'showEmail', label: 'Official Email', desc: 'Billing support email' },
                { key: 'showGstin', label: 'Tax ID / Business Reg Number', desc: 'Legal tax registration' },
                { key: 'showTerminalOrCounter', label: 'Terminal / Counter ID', desc: 'POS register identifier' },
                { key: 'showCashierName', label: 'Cashier / Staff Name', desc: 'Logged-in cashier operator' },
                { key: 'showCustomerDetails', label: 'Customer Name & Contact', desc: 'Walk-in or buyer name' },
                { key: 'showCustomerGstin', label: 'Customer Tax ID (B2B)', desc: 'For commercial accounts' },
                { key: 'showReturnPolicyNote', label: 'Return Policy Notice', desc: 'Cut goods conditions' },
              ].map((tog) => (
                <label
                  key={tog.key}
                  className="flex items-center justify-between p-2 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer transition-colors"
                >
                  <div className="pr-2">
                    <span className="font-bold text-slate-800 block text-[11px]">{tog.label}</span>
                    <span className="text-[9px] text-slate-500">{tog.desc}</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={!!(headerState as any)[tog.key]}
                    onChange={(e) => updateField(tog.key as any, e.target.checked)}
                    className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500 shrink-0"
                  />
                </label>
              ))}
            </div>
          </div>

          {/* Section 5: Return Policy & Thank-You Footer */}
          <div className="p-4 bg-white border border-slate-200 rounded-xl space-y-3">
            <div className="text-xs font-bold text-slate-900 uppercase tracking-wide flex items-center gap-1.5 border-b border-slate-100 pb-2">
              <FileText className="w-4 h-4 text-indigo-600" />
              <span>5. Return Policy & Footer Notes</span>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Return & Exchange Policy Text on Receipt
                </label>
                <textarea
                  rows={3}
                  value={headerState.returnPolicyNote || ''}
                  onChange={(e) => updateField('returnPolicyNote', e.target.value)}
                  placeholder="1. Goods once cut cannot be exchanged or returned..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-mono text-[11px] focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Tear-Off / Footer Message</label>
                <input
                  type="text"
                  value={headerState.thankYouMessage || ''}
                  onChange={(e) => updateField('thankYouMessage', e.target.value)}
                  placeholder="*** THANK YOU FOR VISITING • VISIT AGAIN ***"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-mono text-center font-bold text-xs focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Live Real-Time Interactive Preview (5 cols) */}
        <div className="lg:col-span-5">
          <div className="sticky top-4 bg-slate-900 rounded-2xl p-4 text-white shadow-xl space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-indigo-400" />
                <span className="text-xs font-bold tracking-wide uppercase">Live Receipt Header Preview</span>
              </div>
              <div className="flex items-center gap-1 bg-slate-800 p-0.5 rounded-lg border border-slate-700">
                {(['80mm', '58mm', 'a4'] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setPreviewPaperSize(sz)}
                    className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase transition-all cursor-pointer ${
                      previewPaperSize === sz ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
            </div>

            {/* Simulated Paper Canvas */}
            <div className="overflow-y-auto max-h-[620px] p-2 flex justify-center bg-slate-950/60 rounded-xl border border-slate-800">
              <div
                className="bg-white text-black font-mono shadow-2xl p-4 transition-all duration-200"
                style={{
                  width: previewPaperSize === '58mm' ? '240px' : previewPaperSize === 'a4' ? '340px' : '290px',
                  fontSize: previewPaperSize === '58mm' ? '10px' : '11px',
                  lineHeight: 1.35,
                }}
              >
                {/* Logo Preview */}
                {headerState.showLogo && settings.printerLogoUrl && (
                  <div
                    className="mb-2"
                    style={{ textAlign: headerState.headerAlignment as any }}
                  >
                    <img
                      src={settings.printerLogoUrl}
                      alt="Store Logo"
                      className="inline-block max-h-12 max-w-[130px] object-contain filter grayscale contrast-150"
                    />
                  </div>
                )}

                {/* Header Block */}
                <div style={{ textAlign: headerState.headerAlignment as any }}>
                  {headerState.invoiceTitle && (
                    <div className="mb-1">
                      <span className="inline-block border border-black px-2 py-0.5 font-extrabold text-[11px] tracking-wider uppercase">
                        {headerState.invoiceTitle}
                      </span>
                    </div>
                  )}

                  {headerState.customWelcomeMessage && (
                    <div className="text-[10px] font-bold mb-1 tracking-wide">
                      {headerState.customWelcomeMessage}
                    </div>
                  )}

                  {headerState.showBusinessName && (
                    <div className="text-xs font-black uppercase tracking-wide">
                      {settings.businessName || "ROYAL SILK MILLS"}
                    </div>
                  )}

                  {headerState.showTagline && headerState.subTitle && (
                    <div className="text-[10px] italic text-slate-700 mt-0.5">
                      {headerState.subTitle}
                    </div>
                  )}

                  {headerState.showBranchAddress && (
                    <div className="text-[10px] mt-1 text-slate-800">
                      {(location?.branchSettings?.useCustomReceiptProfile && location.branchSettings.branchAddress) || settings.address || location.address || '48 Silk Weaver Street, Design District'}
                    </div>
                  )}

                  <div className="text-[10px] text-slate-800">
                    {headerState.showGstin && (
                      <span>
                        Tax ID: <strong>{(location?.branchSettings?.useCustomReceiptProfile && location.branchSettings.branchTaxNumber) || settings.gstinTaxId || location.taxNumber || 'TAX-99120-A'}</strong>
                      </span>
                    )}
                    {headerState.showPhone && (
                      <span className="ml-1.5">Ph: {(location?.branchSettings?.useCustomReceiptProfile && location.branchSettings.branchPhone) || settings.phone || location.phone || '+1 (555) 234-8905'}</span>
                    )}
                  </div>

                  {headerState.showEmail && settings.email && (
                    <div className="text-[9px] text-slate-700">Email: {settings.email}</div>
                  )}

                  {headerState.headerLine1 && (
                    <div className="text-[9px] text-slate-700">{headerState.headerLine1}</div>
                  )}
                  {headerState.headerLine2 && (
                    <div className="text-[9px] text-slate-700">{headerState.headerLine2}</div>
                  )}
                  {headerState.websiteOrSocial && (
                    <div className="text-[9px] text-slate-600">{headerState.websiteOrSocial}</div>
                  )}
                </div>

                {/* Border Bottom Divider */}
                <div
                  className="my-2"
                  style={{
                    borderBottom:
                      headerState.headerBorderBottom === 'double'
                        ? '3px double #000'
                        : headerState.headerBorderBottom === 'solid'
                        ? '1px solid #000'
                        : headerState.headerBorderBottom === 'none'
                        ? 'none'
                        : '1px dashed #000',
                  }}
                />

                {/* Invoice Meta */}
                <div className="flex justify-between text-[10px] font-bold">
                  <span>
                    {headerState.invoiceNumberLabel}: {settings.invoicePrefix || 'INV-'}2026-8812
                  </span>
                  <span>{headerState.dateLabel}: 10-Sep-2026</span>
                </div>

                <div className="flex justify-between text-[10px]">
                  {headerState.showTerminalOrCounter ? (
                    <span>Counter: {location.name}</span>
                  ) : (
                    <span></span>
                  )}
                  <span className="font-bold">Pay: CASH</span>
                </div>

                {headerState.showCashierName && (
                  <div className="text-[10px] text-slate-700">
                    Cashier: <strong>Sarah M. (Staff #04)</strong>
                  </div>
                )}

                {headerState.showCustomerDetails && (
                  <div className="text-[10px] mt-1">
                    Customer: <strong>Eleanor Vance (+1 555 432-1090)</strong>
                    {headerState.showCustomerGstin && (
                      <div className="text-[9px] text-slate-700">Buyer Tax ID: TAX-77821-B</div>
                    )}
                  </div>
                )}

                <div className="border-b border-dashed border-black my-2" />

                {/* Sample items */}
                <table className="w-full text-left text-[10px]">
                  <thead>
                    <tr className="border-b border-black font-bold">
                      <th className="pb-1">ITEM</th>
                      <th className="text-right pb-1">AMT</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-b border-dotted border-slate-300">
                      <td className="py-1">
                        <div className="font-bold">Pure Mulberry Silk</div>
                        <div className="text-[9px] text-slate-600">[FAB-001] • 6.0m @ {currency}45.00/m</div>
                      </td>
                      <td className="text-right font-bold py-1">{currency}270.00</td>
                    </tr>
                    <tr>
                      <td className="py-1">
                        <div className="font-bold">Silk Floral Damask</div>
                        <div className="text-[9px] text-slate-600">[FAB-009] • 3.5m @ {currency}22.00/m</div>
                      </td>
                      <td className="text-right font-bold py-1">{currency}77.00</td>
                    </tr>
                  </tbody>
                </table>

                <div className="border-b border-dashed border-black my-2" />

                {/* Totals */}
                <div className="space-y-0.5 text-[10px]">
                  <div className="flex justify-between">
                    <span>Subtotal:</span>
                    <span>{currency}347.00</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Tax (5%):</span>
                    <span>{currency}17.35</span>
                  </div>
                  <div className="border-b-2 border-black my-1" />
                  <div className="flex justify-between font-black text-xs">
                    <span>TOTAL:</span>
                    <span>{currency}364.35</span>
                  </div>
                </div>

                {/* Barcode */}
                <div className="text-center my-2 pt-2 border-t border-dashed border-slate-400">
                  <div className="tracking-widest text-[11px] font-bold">||| | |||| || ||||| | |||</div>
                  <div className="text-[8px] text-slate-600">* INV-2026-8812 *</div>
                </div>

                {/* Return Policy Footer */}
                {headerState.showReturnPolicyNote && headerState.returnPolicyNote && (
                  <div className="text-[8px] text-slate-600 border-t border-dotted border-slate-300 pt-1 mt-2 whitespace-pre-line leading-tight">
                    {headerState.returnPolicyNote}
                  </div>
                )}

                {/* Thank You Footer */}
                {headerState.thankYouMessage && (
                  <div className="text-center text-[9px] font-bold text-slate-700 border-t border-dashed border-slate-400 pt-1 mt-2">
                    {headerState.thankYouMessage}
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1">
              <span className="flex items-center gap-1">
                <HelpCircle className="w-3.5 h-3.5 text-slate-500" />
                Edits apply live to POS bills and laser receipts.
              </span>
              <button
                type="button"
                onClick={handleTestPrint}
                className="text-indigo-400 hover:text-indigo-300 font-bold underline cursor-pointer"
              >
                Send Test Print
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
