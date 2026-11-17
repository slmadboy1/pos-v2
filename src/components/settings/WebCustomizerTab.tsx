import React, { useState, useRef, useMemo } from 'react';
import { safeImageSrc } from '../../utils/imageUtils';
import {
  Globe,
  Sparkles,
  Megaphone,
  Layout,
  Tag,
  ShieldCheck,
  Phone,
  MessageCircle,
  Eye,
  CheckCircle2,
  Sliders,
  Palette,
  ExternalLink,
  RotateCcw,
  ShoppingBag,
  Info,
  UploadCloud,
  Image as ImageIcon,
  Trash2,
  Plus,
  Edit2,
  Check,
  Database,
  Building2,
  X,
  PhoneCall,
  Mail,
  Clock,
  Share2,
  MapPin,
  Heart,
  Star,
  Upload,
  ArrowUp,
  ArrowDown,
  Camera,
  Smile,
  AlertTriangle,
} from 'lucide-react';
import { StoreSettings, WebCustomizerSettings, BranchPhoneContact, HappyCustomerStory } from '../../types';
import { DEFAULT_WEB_CUSTOMIZER, INITIAL_BRANCH_PHONE_CONTACTS, INITIAL_HAPPY_CUSTOMERS } from '../../data/initialData';
import { useApp } from '../../context/AppContext';
import { optimizeLogoImage } from '../../utils/imageOptimizer';
import { getOrgNameFontCssStyle } from '../../utils/customFontManager';

interface WebCustomizerTabProps {
  formSettings: StoreSettings;
  setFormSettings: React.Dispatch<React.SetStateAction<StoreSettings>>;
  onSave: () => void;
  triggerSuccess: (msg: string) => void;
  onPreviewWebPage?: () => void;
}

export const WebCustomizerTab: React.FC<WebCustomizerTabProps> = ({
  formSettings,
  setFormSettings,
  onSave,
  triggerSuccess,
  onPreviewWebPage,
}) => {
  const { locations, updateStoreSettings } = useApp();
  const web = formSettings.webCustomizer || DEFAULT_WEB_CUSTOMIZER;

  const websiteLogoInputRef = useRef<HTMLInputElement | null>(null);
  const faviconInputRef = useRef<HTMLInputElement | null>(null);

  const updateWeb = (updates: Partial<WebCustomizerSettings>) => {
    const nextWeb: WebCustomizerSettings = {
      ...(formSettings.webCustomizer || DEFAULT_WEB_CUSTOMIZER),
      ...updates,
    };
    const nextSettings: StoreSettings = {
      ...formSettings,
      webCustomizer: nextWeb,
      ...(updates.websiteLogoUrl !== undefined ? { websiteLogoUrl: updates.websiteLogoUrl } : {}),
      ...(updates.faviconUrl !== undefined ? { faviconUrl: updates.faviconUrl } : {}),
      ...(updates.branchPhoneContacts !== undefined ? { branchPhoneContacts: updates.branchPhoneContacts } : {}),
    };
    setFormSettings(nextSettings);
    updateStoreSettings(nextSettings);
  };

  const handleResetDefaults = () => {
    const nextSettings: StoreSettings = {
      ...formSettings,
      webCustomizer: { ...DEFAULT_WEB_CUSTOMIZER },
    };
    setFormSettings(nextSettings);
    updateStoreSettings(nextSettings);
    triggerSuccess('Web page customization reset to initial defaults and saved to Cloud DB.');
  };

  const [webError, setWebError] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<
    'announcement' | 'header' | 'branch_phones' | 'hero' | 'badges' | 'offers' | 'happy_customers' | 'catalog' | 'footer'
  >('header');

  // Handle image upload with canvas optimization and Cloud DB persistence
  const handleLogoUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    type: 'websiteLogoUrl' | 'faviconUrl'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setWebError(null);
    if (file.size > 8 * 1024 * 1024) {
      setWebError('Selected file is too large! Please choose an image under 8MB.');
      e.target.value = '';
      return;
    }

    try {
      const optimized = await optimizeLogoImage(file, {
        maxWidth: type === 'faviconUrl' ? 64 : 600,
        maxHeight: type === 'faviconUrl' ? 64 : 600,
        quality: 0.85,
      });

      updateWeb({ [type]: optimized });
      triggerSuccess(
        `✅ ${type === 'websiteLogoUrl' ? 'Website Header Logo' : 'Browser Tab Favicon'} saved directly to Cloud Firestore Database!`
      );
    } catch (err) {
      console.error('Error optimizing image:', err);
      setWebError('Could not process image file. Please use a PNG, JPG, or WebP image.');
    } finally {
      e.target.value = '';
    }
  };

  // Branch Phone Contacts State & Handlers
  const currentContacts: BranchPhoneContact[] = useMemo(() => {
    if (web.branchPhoneContacts && web.branchPhoneContacts.length > 0) {
      return web.branchPhoneContacts;
    }
    if (formSettings.branchPhoneContacts && formSettings.branchPhoneContacts.length > 0) {
      return formSettings.branchPhoneContacts;
    }
    return INITIAL_BRANCH_PHONE_CONTACTS;
  }, [web.branchPhoneContacts, formSettings.branchPhoneContacts]);

  const [editingPhoneContact, setEditingPhoneContact] = useState<BranchPhoneContact | null>(null);
  const [isAddingNewPhone, setIsAddingNewPhone] = useState(false);
  const [phoneFormData, setPhoneFormData] = useState<Omit<BranchPhoneContact, 'id'>>({
    branchId: locations[0]?.id || 'loc_main',
    branchName: locations[0]?.name || 'Main Flagship Showroom',
    phoneNumber: '',
    label: 'Sales Hotline & Retail Inquiries',
    isWhatsApp: true,
    isPrimary: false,
  });

  const handleOpenAddPhone = () => {
    setEditingPhoneContact(null);
    setPhoneFormData({
      branchId: locations[0]?.id || 'loc_main',
      branchName: locations[0]?.name || 'Main Flagship Showroom',
      phoneNumber: '',
      label: 'Sales Hotline & Retail Inquiries',
      isWhatsApp: true,
      isPrimary: currentContacts.length === 0,
    });
    setIsAddingNewPhone(true);
  };

  const handleOpenEditPhone = (contact: BranchPhoneContact) => {
    setEditingPhoneContact(contact);
    setPhoneFormData({
      branchId: contact.branchId || '',
      branchName: contact.branchName,
      phoneNumber: contact.phoneNumber,
      label: contact.label || '',
      isWhatsApp: Boolean(contact.isWhatsApp),
      isPrimary: Boolean(contact.isPrimary),
    });
    setIsAddingNewPhone(true);
  };

  const handleSavePhoneContact = (e: React.FormEvent) => {
    e.preventDefault();
    setWebError(null);
    if (!phoneFormData.phoneNumber.trim()) {
      setWebError('Please enter a phone number.');
      return;
    }
    if (!phoneFormData.branchName.trim()) {
      setWebError('Please enter or select a branch name.');
      return;
    }

    let updatedList: BranchPhoneContact[];
    if (editingPhoneContact) {
      updatedList = currentContacts.map((c) => {
        if (c.id === editingPhoneContact.id) {
          return {
            ...c,
            ...phoneFormData,
          };
        }
        return phoneFormData.isPrimary ? { ...c, isPrimary: false } : c;
      });
      triggerSuccess(`Phone contact for "${phoneFormData.branchName}" updated successfully!`);
    } else {
      const newContact: BranchPhoneContact = {
        id: `bpc_${Date.now()}`,
        ...phoneFormData,
      };
      if (phoneFormData.isPrimary) {
        updatedList = currentContacts.map((c) => ({ ...c, isPrimary: false }));
        updatedList.push(newContact);
      } else {
        updatedList = [...currentContacts, newContact];
      }
      triggerSuccess(`Phone contact for "${phoneFormData.branchName}" added successfully!`);
    }

    updateWeb({ branchPhoneContacts: updatedList });
    setFormSettings((prev) => ({
      ...prev,
      branchPhoneContacts: updatedList,
    }));
    setIsAddingNewPhone(false);
    setEditingPhoneContact(null);
  };

  const handleDeletePhoneContact = (id: string, branchName: string) => {
    setWebError(null);
    if (currentContacts.length <= 1) {
      setWebError('At least one branch phone contact is required for customer inquiries.');
      return;
    }
    const updatedList = currentContacts.filter((c) => c.id !== id);
    if (!updatedList.some((c) => c.isPrimary) && updatedList.length > 0) {
      updatedList[0].isPrimary = true;
    }
    updateWeb({ branchPhoneContacts: updatedList });
    setFormSettings((prev) => ({
      ...prev,
      branchPhoneContacts: updatedList,
    }));
    triggerSuccess(`Phone contact for "${branchName}" removed.`);
  };

  const handleSetPrimaryPhone = (id: string) => {
    const updatedList = currentContacts.map((c) => ({
      ...c,
      isPrimary: c.id === id,
    }));
    updateWeb({ branchPhoneContacts: updatedList });
    setFormSettings((prev) => ({
      ...prev,
      branchPhoneContacts: updatedList,
    }));
    triggerSuccess('Primary contact phone updated.');
  };

  // -------------------------------------------------------------
  // Happy Customers (Patron Stories & Photo Gallery) Handlers
  // -------------------------------------------------------------
  const currentHappyCustomers: HappyCustomerStory[] = useMemo(() => {
    if (Array.isArray(web.happyCustomers)) {
      return web.happyCustomers;
    }
    return INITIAL_HAPPY_CUSTOMERS;
  }, [web.happyCustomers]);

  const [editingCustomerStory, setEditingCustomerStory] = useState<HappyCustomerStory | null>(null);
  const [isAddingNewStory, setIsAddingNewStory] = useState(false);
  const [confirmDeleteStoryId, setConfirmDeleteStoryId] = useState<string | null>(null);
  const [isUploadingStoryPhoto, setIsUploadingStoryPhoto] = useState(false);
  const storyImageInputRef = useRef<HTMLInputElement | null>(null);

  const [storyFormData, setStoryFormData] = useState<Omit<HappyCustomerStory, 'id'>>({
    customerName: '',
    imageUrl: '',
    outfitType: 'Bridal Kanchipuram Silk & Zari Brocade',
    quote: '',
    rating: 5,
    branchOrCity: locations[0]?.name || 'Heritage Flagship Showroom',
    date: 'Wedding Season 2026',
    isFeatured: true,
  });

  const handleOpenAddStory = () => {
    setEditingCustomerStory(null);
    setStoryFormData({
      customerName: '',
      imageUrl: '',
      outfitType: 'Bridal Kanchipuram Silk Saree',
      quote: '',
      rating: 5,
      branchOrCity: locations[0]?.name || 'Heritage Flagship Showroom',
      date: 'Festival Season 2026',
      isFeatured: true,
    });
    setIsAddingNewStory(true);
  };

  const handleOpenEditStory = (story: HappyCustomerStory) => {
    setEditingCustomerStory(story);
    setStoryFormData({
      customerName: story.customerName,
      imageUrl: story.imageUrl,
      outfitType: story.outfitType,
      quote: story.quote,
      rating: story.rating || 5,
      branchOrCity: story.branchOrCity || '',
      date: story.date || '',
      isFeatured: Boolean(story.isFeatured),
    });
    setIsAddingNewStory(true);
  };

  const handleStoryImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setWebError(null);
    if (file.size > 8 * 1024 * 1024) {
      setWebError('Selected photo is too large! Please choose an image under 8MB.');
      e.target.value = '';
      return;
    }

    setIsUploadingStoryPhoto(true);
    try {
      const optimized = await optimizeLogoImage(file, {
        maxWidth: 800,
        maxHeight: 800,
        quality: 0.85,
        outputFormat: 'image/webp',
      });
      setStoryFormData((prev) => ({ ...prev, imageUrl: optimized }));
      triggerSuccess('Customer photo uploaded & compressed for high-speed web display!');
    } catch (err) {
      console.error('Error optimizing photo:', err);
      setWebError('Could not process photo. Please select a valid JPG, PNG, or WebP photo.');
    } finally {
      setIsUploadingStoryPhoto(false);
      e.target.value = '';
    }
  };

  const handleSaveStory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!storyFormData.customerName.trim()) {
      triggerSuccess('Please enter customer name(s).');
      return;
    }
    if (!storyFormData.imageUrl.trim()) {
      triggerSuccess('Please upload or provide an image URL of the happy customer wearing your fabric.');
      return;
    }
    if (!storyFormData.quote.trim()) {
      triggerSuccess('Please enter a brief testimonial quote or customer feedback.');
      return;
    }

    let updatedList: HappyCustomerStory[];
    if (editingCustomerStory) {
      updatedList = currentHappyCustomers.map((s) => {
        if (s.id === editingCustomerStory.id) {
          return {
            ...s,
            ...storyFormData,
          };
        }
        return s;
      });
      triggerSuccess(`Happy customer story for "${storyFormData.customerName}" updated successfully!`);
    } else {
      const newStory: HappyCustomerStory = {
        id: `hc_${Date.now()}`,
        ...storyFormData,
      };
      updatedList = [newStory, ...currentHappyCustomers];
      triggerSuccess(`New customer story for "${storyFormData.customerName}" added to gallery!`);
    }

    updateWeb({ happyCustomers: updatedList });
    setIsAddingNewStory(false);
    setEditingCustomerStory(null);
  };

  const handleDeleteStory = (id: string, name: string) => {
    const updatedList = currentHappyCustomers.filter((s) => s.id !== id);
    updateWeb({ happyCustomers: updatedList });
    setConfirmDeleteStoryId(null);
    triggerSuccess(`Customer story for "${name}" removed.`);
  };

  const handleMoveStory = (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= currentHappyCustomers.length) return;
    const nextList = [...currentHappyCustomers];
    const temp = nextList[index];
    nextList[index] = nextList[targetIndex];
    nextList[targetIndex] = temp;
    updateWeb({ happyCustomers: nextList });
  };

  const handleToggleFeaturedStory = (id: string) => {
    const updatedList = currentHappyCustomers.map((s) =>
      s.id === id ? { ...s, isFeatured: !s.isFeatured } : s
    );
    updateWeb({ happyCustomers: updatedList });
    triggerSuccess('Featured story status updated.');
  };

  return (
    <div className="space-y-5 animate-fadeIn">
      {/* Top Banner */}
      <div className="bg-gradient-to-r from-indigo-900 via-slate-900 to-indigo-950 text-white p-4 sm:p-5 rounded-2xl border border-indigo-800 shadow-md flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-indigo-500/20 text-indigo-300 rounded-xl border border-indigo-400/30">
            <Globe className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base sm:text-lg font-black tracking-tight text-white">
                Web Page & Online Storefront Customizer
              </h2>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-bold">
                Live Dynamic
              </span>
            </div>
            <p className="text-xs text-slate-300 mt-0.5 max-w-xl">
              Customize every single visual element, announcement banner, typography, discount offers, and trust badges on your customer-facing web storefront.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[11px] font-semibold">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            <span>Auto-Saved Live</span>
          </div>

          <button
            type="button"
            onClick={() => {
              updateStoreSettings(formSettings);
              if (onPreviewWebPage) {
                onPreviewWebPage();
              } else {
                try {
                  localStorage.setItem('textile_current_view', 'website');
                  window.location.hash = '#/store';
                  window.dispatchEvent(new Event('hashchange'));
                } catch {}
              }
            }}
            className="px-3 py-2 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-bold border border-white/20 flex items-center gap-1.5 transition-all cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5 text-indigo-300" />
            <span>Preview Storefront</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSave();
              triggerSuccess('Web storefront customization successfully published and saved!');
            }}
            className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold shadow-md flex items-center gap-1.5 transition-all cursor-pointer"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Save & Publish</span>
          </button>

          <button
            type="button"
            onClick={handleResetDefaults}
            className="p-2 bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white rounded-xl text-xs font-semibold border border-white/10 transition-colors cursor-pointer"
            title="Reset Web Elements to Defaults"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {webError && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-center justify-between text-xs text-rose-800 animate-fadeIn">
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{webError}</span>
          </div>
          <button
            type="button"
            onClick={() => setWebError(null)}
            className="text-rose-700 hover:text-rose-900 font-bold ml-2 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Live Preview Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
            <Eye className="w-4 h-4 text-indigo-600" />
            <span>Interactive Storefront Live Preview</span>
          </div>
          <span className="text-[10px] text-slate-400 font-mono">Updates in Real-Time</span>
        </div>

        {/* Mini Storefront Rendering */}
        <div className="border-b border-slate-100 font-sans text-xs bg-slate-50">
          {/* Announcement Bar Preview */}
          {web.announcementBarEnabled && (
            <div
              className="py-1.5 px-3 text-center font-semibold text-[11px] flex items-center justify-center gap-2 transition-colors"
              style={{ backgroundColor: web.announcementBgColor, color: web.announcementTextColor }}
            >
              <span>{web.announcementText}</span>
              {web.announcementLinkText && (
                <span className="underline cursor-pointer opacity-90">{web.announcementLinkText} &rarr;</span>
              )}
            </div>
          )}

          {/* Header Preview */}
          <div className="p-3 bg-white border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-indigo-600 text-white flex items-center justify-center font-bold text-xs">
                <Sparkles className="w-3.5 h-3.5" />
              </div>
              <div>
                <div
                  className="font-bold text-slate-900 text-xs"
                  style={getOrgNameFontCssStyle(formSettings, { includeSize: false })}
                >
                  {web.headerTitle}
                </div>
                <div className="text-[10px] text-slate-500">{web.headerTagline}</div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {web.showContactPhone && (
                <span className="text-[10px] font-semibold text-slate-600 hidden sm:flex items-center gap-1">
                  <Phone className="w-3 h-3 text-emerald-600" />
                  {formSettings.phone || '+1 (555) 234-8901'}
                </span>
              )}
              {web.showStaffLoginButton && (
                <span className="px-2 py-1 bg-slate-900 text-white text-[10px] font-bold rounded">
                  Staff Login
                </span>
              )}
            </div>
          </div>

          {/* Hero Preview */}
          {web.heroEnabled && (
            <div
              className="p-4 text-white text-center space-y-1.5 transition-colors"
              style={{
                background: `linear-gradient(135deg, ${web.heroBgGradientStart}, ${web.heroBgGradientEnd})`,
              }}
            >
              <div className="inline-block px-2 py-0.5 rounded-full bg-white/10 text-[10px] font-bold text-indigo-200">
                {web.heroBadgeText}
              </div>
              <h3 className="font-black text-sm text-white">{web.heroHeadline}</h3>
              <p className="text-[11px] text-slate-300 max-w-md mx-auto line-clamp-2">
                {web.heroSubheadline}
              </p>
              <div className="pt-1">
                <span className="px-3 py-1 bg-indigo-600 text-white rounded text-[10px] font-bold inline-block shadow-xs">
                  {web.heroCtaButtonText} &rarr;
                </span>
              </div>
            </div>
          )}

          {/* Trust Badges Preview */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-2 bg-slate-100 text-center text-[10px] font-bold text-slate-700">
            <div className="p-1 bg-white rounded border border-slate-200">{web.badge1Text}</div>
            <div className="p-1 bg-white rounded border border-slate-200">{web.badge2Text}</div>
            <div className="p-1 bg-white rounded border border-slate-200">{web.badge3Text}</div>
            <div className="p-1 bg-white rounded border border-slate-200">{web.badge4Text}</div>
          </div>

          {/* Flash Offers Preview */}
          {web.offersBannerEnabled && (
            <div
              className="p-2.5 text-white flex items-center justify-between"
              style={{ backgroundColor: web.offersBgColor }}
            >
              <div>
                <div className="font-bold text-xs">{web.offersBannerTitle}</div>
                <div className="text-[10px] opacity-90">{web.offersBannerSubtitle}</div>
              </div>
              <span className="px-2 py-0.5 bg-white text-rose-800 rounded font-black text-[10px]">
                {web.offersDiscountTag}
              </span>
            </div>
          )}

          {/* Mini Footer Preview */}
          <div
            className="p-2.5 border-t border-slate-200 text-[10px] space-y-1 transition-colors"
            style={{
              backgroundColor: web.footerBgColor || '#ffffff',
              color: web.footerTextColor || '#475569',
            }}
          >
            <div className="flex items-center justify-between font-bold">
              <span style={getOrgNameFontCssStyle(formSettings, { includeSize: false })}>
                {web.footerBrandTitle || web.headerTitle || formSettings.businessName}
              </span>
              <span className="text-[9px] opacity-75">{web.footerCopyrightText || '© All rights reserved'}</span>
            </div>
            <p className="line-clamp-1 opacity-80 text-[9px]">{web.footerAboutText}</p>
          </div>
        </div>
      </div>

      {/* Sections Selector Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-slate-200 scrollbar-thin">
        {[
          { id: 'announcement', label: 'Top Announcement', icon: Megaphone },
          { id: 'header', label: 'Header & Logo', icon: Layout },
          { id: 'branch_phones', label: `Branch Phones (${currentContacts.length})`, icon: Phone },
          { id: 'hero', label: 'Hero Showcase', icon: Sparkles },
          { id: 'badges', label: 'Trust Badges (4)', icon: ShieldCheck },
          { id: 'offers', label: 'Flash Offers & Deals', icon: Tag },
          { id: 'happy_customers', label: `Happy Customers (${currentHappyCustomers.length})`, icon: Heart },
          { id: 'catalog', label: 'Catalog Presentation', icon: ShoppingBag },
          { id: 'footer', label: 'Footer & Staff Access', icon: MessageCircle },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeSection === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSection(tab.id as any)}
              className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shrink-0 cursor-pointer ${
                isActive
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* SECTION 1: TOP ANNOUNCEMENT BAR */}
      {activeSection === 'announcement' && (
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Megaphone className="w-4 h-4 text-indigo-600" />
                <span>Top Marquee Announcement Banner</span>
              </h3>
              <p className="text-xs text-slate-500">
                Display emergency news, festival sale alerts, or operating hours at the very top of your website.
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={web.announcementBarEnabled}
                onChange={(e) => updateWeb({ announcementBarEnabled: e.target.checked })}
                className="sr-only peer"
              />
              <div className="w-9 h-5 bg-slate-200 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-indigo-600"></div>
              <span className="ml-2 text-xs font-semibold text-slate-700">
                {web.announcementBarEnabled ? 'Active' : 'Disabled'}
              </span>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Announcement Message Text *
              </label>
              <textarea
                rows={2}
                value={web.announcementText}
                onChange={(e) => updateWeb({ announcementText: e.target.value })}
                placeholder="e.g. Grand Festive Silk Exhibition — 20% Off on Selected Bolts!"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-medium text-slate-900 focus:bg-white focus:outline-hidden focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1.5">
                <Palette className="w-3.5 h-3.5 text-indigo-500" />
                <span>Banner Background Color</span>
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={web.announcementBgColor}
                  onChange={(e) => updateWeb({ announcementBgColor: e.target.value })}
                  className="w-9 h-9 rounded-lg border border-slate-300 cursor-pointer p-0.5"
                />
                <input
                  type="text"
                  value={web.announcementBgColor}
                  onChange={(e) => updateWeb({ announcementBgColor: e.target.value })}
                  className="flex-1 px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-xs"
                />
                <div className="flex items-center gap-1">
                  {['#4338ca', '#e11d48', '#059669', '#d97706', '#0f172a'].map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => updateWeb({ announcementBgColor: c })}
                      className="w-5 h-5 rounded-full border border-slate-300"
                      style={{ backgroundColor: c }}
                      title={c}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Banner Text Color
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={web.announcementTextColor}
                  onChange={(e) => updateWeb({ announcementTextColor: e.target.value })}
                  className="w-9 h-9 rounded-lg border border-slate-300 cursor-pointer p-0.5"
                />
                <input
                  type="text"
                  value={web.announcementTextColor}
                  onChange={(e) => updateWeb({ announcementTextColor: e.target.value })}
                  className="flex-1 px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Optional Call-To-Action Link Text
              </label>
              <input
                type="text"
                value={web.announcementLinkText || ''}
                onChange={(e) => updateWeb({ announcementLinkText: e.target.value })}
                placeholder="e.g. View Offers, Shop Now"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Link Target Anchor / URL
              </label>
              <input
                type="text"
                value={web.announcementLinkUrl || ''}
                onChange={(e) => updateWeb({ announcementLinkUrl: e.target.value })}
                placeholder="e.g. #offers, #catalog"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-mono"
              />
            </div>
          </div>
        </div>
      )}

      {/* SECTION 2: HEADER & BRAND PRESENTATION */}
      {activeSection === 'header' && (
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-6">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <Layout className="w-4 h-4 text-indigo-600" />
              <span>Header Branding, Logos & Browser Tab Icon</span>
            </h3>
            <p className="text-xs text-slate-500">
              Upload custom logo for your public website header, browser tab favicon, and configure navigation elements.
            </p>
          </div>

          {/* LOGO UPLOAD CARDS */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* 1. Website Header Logo */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-indigo-100 text-indigo-700">
                    <ImageIcon className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="font-bold text-xs text-slate-900 uppercase tracking-wide">
                      Website Header Logo
                    </h4>
                    <p className="text-[10px] text-slate-500">
                      Displayed on the top navbar of your customer website
                    </p>
                  </div>
                </div>
                {(web.websiteLogoUrl || formSettings.websiteLogoUrl) && (
                  <button
                    type="button"
                    onClick={() => {
                      updateWeb({ websiteLogoUrl: '' });
                      triggerSuccess('Website logo removed and saved.');
                    }}
                    className="text-[11px] text-rose-600 hover:text-rose-700 font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Remove</span>
                  </button>
                )}
              </div>

              {/* Logo Preview Frame */}
              <div className="h-20 bg-white border border-dashed border-slate-300 rounded-xl flex items-center justify-center p-3 shadow-2xs">
                {safeImageSrc(web.websiteLogoUrl || formSettings.websiteLogoUrl) ? (
                  <img
                    src={safeImageSrc(web.websiteLogoUrl || formSettings.websiteLogoUrl)}
                    alt="Website Logo Preview"
                    className="max-h-16 max-w-full object-contain"
                  />
                ) : (
                  <div className="flex items-center gap-2 text-slate-400 text-xs">
                    <Sparkles className="w-4 h-4 text-indigo-400" />
                    <span className="font-medium">Using Default Brand Title Badge</span>
                  </div>
                )}
              </div>

              <input
                ref={websiteLogoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/svg+xml,image/webp"
                className="hidden"
                onChange={(e) => handleLogoUpload(e, 'websiteLogoUrl')}
              />

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => websiteLogoInputRef.current?.click()}
                  className="flex-1 px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <UploadCloud className="w-4 h-4" />
                  <span>Upload Website Logo</span>
                </button>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">
                  Or Direct Image URL:
                </label>
                <input
                  type="url"
                  value={web.websiteLogoUrl || formSettings.websiteLogoUrl || ''}
                  onChange={(e) => {
                    updateWeb({ websiteLogoUrl: e.target.value });
                    setFormSettings((prev) => ({ ...prev, websiteLogoUrl: e.target.value }));
                  }}
                  placeholder="https://example.com/logo.png"
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono"
                />
              </div>
              <p className="text-[10px] text-slate-400">
                Recommended: Transparent PNG or SVG, ~200x50px, under 3MB.
              </p>
            </div>

            {/* 2. Browser Tab Favicon */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-emerald-100 text-emerald-700">
                    <Globe className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="font-bold text-xs text-slate-900 uppercase tracking-wide">
                      Browser Tab Favicon (Icon)
                    </h4>
                    <p className="text-[10px] text-slate-500">
                      Appears in browser tabs and bookmark bars
                    </p>
                  </div>
                </div>
                {(web.faviconUrl || formSettings.faviconUrl) && (
                  <button
                    type="button"
                    onClick={() => {
                      updateWeb({ faviconUrl: '' });
                      triggerSuccess('Favicon removed and saved.');
                    }}
                    className="text-[11px] text-rose-600 hover:text-rose-700 font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Remove</span>
                  </button>
                )}
              </div>

              {/* Simulated Browser Tab Preview */}
              <div className="h-20 bg-slate-200/70 border border-slate-300 rounded-xl flex items-center justify-center p-3">
                <div className="bg-white border border-slate-300 rounded-t-lg px-3 py-1.5 flex items-center gap-2 shadow-xs max-w-xs w-full">
                  {safeImageSrc(web.faviconUrl || formSettings.faviconUrl) ? (
                    <img
                      src={safeImageSrc(web.faviconUrl || formSettings.faviconUrl)}
                      alt="Favicon"
                      className="w-4 h-4 object-contain rounded"
                    />
                  ) : (
                    <div className="w-4 h-4 rounded bg-indigo-600 flex items-center justify-center text-[9px] text-white font-bold">
                      T
                    </div>
                  )}
                  <span className="text-xs font-semibold text-slate-700 truncate flex-1">
                    {web.headerTitle || 'Textile POS & Store'}
                  </span>
                  <X className="w-3 h-3 text-slate-400" />
                </div>
              </div>

              <input
                ref={faviconInputRef}
                type="file"
                accept="image/png,image/x-icon,image/svg+xml,image/webp,image/jpeg"
                className="hidden"
                onChange={(e) => handleLogoUpload(e, 'faviconUrl')}
              />

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => faviconInputRef.current?.click()}
                  className="flex-1 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <UploadCloud className="w-4 h-4" />
                  <span>Upload Browser Favicon</span>
                </button>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">
                  Or Direct Favicon URL:
                </label>
                <input
                  type="url"
                  value={web.faviconUrl || formSettings.faviconUrl || ''}
                  onChange={(e) => {
                    updateWeb({ faviconUrl: e.target.value });
                    setFormSettings((prev) => ({ ...prev, faviconUrl: e.target.value }));
                  }}
                  placeholder="https://example.com/favicon.png"
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono"
                />
              </div>
              <p className="text-[10px] text-slate-400">
                Recommended: Square PNG, ICO, or SVG (32x32px or 64x64px).
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Storefront Brand Title
              </label>
              <input
                type="text"
                value={web.headerTitle}
                onChange={(e) => updateWeb({ headerTitle: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-900"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Storefront Subtitle / Tagline
              </label>
              <input
                type="text"
                value={web.headerTagline}
                onChange={(e) => updateWeb({ headerTagline: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-700"
              />
            </div>

            <div className="md:col-span-2 space-y-3 pt-2">
              <label className="block text-xs font-bold text-slate-700">Header Display Controls</label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="p-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-start gap-2.5 cursor-pointer transition-all">
                  <input
                    type="checkbox"
                    checked={web.showStaffLoginButton}
                    onChange={(e) => updateWeb({ showStaffLoginButton: e.target.checked })}
                    className="w-4 h-4 text-indigo-600 rounded mt-0.5"
                  />
                  <div>
                    <span className="text-xs text-slate-800 font-bold block">
                      Show Staff Login Button
                    </span>
                    <span className="text-[10px] text-slate-500">
                      Uncheck to hide employee login button from customer website header
                    </span>
                  </div>
                </label>

                <label className="p-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-start gap-2.5 cursor-pointer transition-all">
                  <input
                    type="checkbox"
                    checked={web.showContactPhone}
                    onChange={(e) => updateWeb({ showContactPhone: e.target.checked })}
                    className="w-4 h-4 text-indigo-600 rounded mt-0.5"
                  />
                  <div>
                    <span className="text-xs text-slate-800 font-bold block">
                      Show Branch Click-To-Call
                    </span>
                    <span className="text-[10px] text-slate-500">
                      Displays phone number and multi-branch popup in website header
                    </span>
                  </div>
                </label>

                <label className="p-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-start gap-2.5 cursor-pointer transition-all">
                  <input
                    type="checkbox"
                    checked={web.showLocationShowrooms}
                    onChange={(e) => updateWeb({ showLocationShowrooms: e.target.checked })}
                    className="w-4 h-4 text-indigo-600 rounded mt-0.5"
                  />
                  <div>
                    <span className="text-xs text-slate-800 font-bold block">
                      Showroom Branch Count
                    </span>
                    <span className="text-[10px] text-slate-500">
                      Displays number of physical showrooms and boutiques
                    </span>
                  </div>
                </label>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SECTION: MULTI-BRANCH PHONE NUMBERS DIRECTORY */}
      {activeSection === 'branch_phones' && (
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-5 animate-fadeIn">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <Phone className="w-4 h-4 text-indigo-600" />
                  <span>Showroom & Branch Phone Numbers Directory</span>
                </h3>
                <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 font-bold text-[10px]">
                  {currentContacts.length} Active Numbers
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Manage which branch has which phone number. Add, edit, or delete branch helplines. The primary number is featured in the website header.
              </p>
            </div>

            <button
              type="button"
              onClick={handleOpenAddPhone}
              className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs shadow-xs flex items-center gap-1.5 transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Branch Phone Number</span>
            </button>
          </div>

          {/* ADD / EDIT MODAL OR INLINE FORM */}
          {isAddingNewPhone && (
            <form
              onSubmit={handleSavePhoneContact}
              className="p-4 rounded-xl border border-indigo-200 bg-indigo-50/40 space-y-3.5 animate-fadeIn"
            >
              <div className="flex items-center justify-between border-b border-indigo-100 pb-2">
                <h4 className="text-xs font-bold text-indigo-900 flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-indigo-600" />
                  <span>
                    {editingPhoneContact ? 'Edit Branch Phone Contact' : 'Register New Branch Phone Contact'}
                  </span>
                </h4>
                <button
                  type="button"
                  onClick={() => {
                    setIsAddingNewPhone(false);
                    setEditingPhoneContact(null);
                  }}
                  className="text-slate-400 hover:text-slate-600 p-1"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Select Branch Location
                  </label>
                  <select
                    value={phoneFormData.branchId || ''}
                    onChange={(e) => {
                      const selectedLoc = locations.find((l) => l.id === e.target.value);
                      if (selectedLoc) {
                        setPhoneFormData({
                          ...phoneFormData,
                          branchId: selectedLoc.id,
                          branchName: selectedLoc.name,
                          phoneNumber: phoneFormData.phoneNumber || selectedLoc.phone || '',
                        });
                      } else {
                        setPhoneFormData({
                          ...phoneFormData,
                          branchId: '',
                        });
                      }
                    }}
                    className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                  >
                    <option value="">-- Custom Branch / Hotline --</option>
                    {locations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name} ({loc.code})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Branch Display Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={phoneFormData.branchName}
                    onChange={(e) => setPhoneFormData({ ...phoneFormData, branchName: e.target.value })}
                    placeholder="e.g. Main Flagship Showroom"
                    className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Phone Number / Mobile *
                  </label>
                  <input
                    type="text"
                    required
                    value={phoneFormData.phoneNumber}
                    onChange={(e) => setPhoneFormData({ ...phoneFormData, phoneNumber: e.target.value })}
                    placeholder="e.g. +1 (555) 234-8901"
                    className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono font-bold"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Department / Purpose Label
                  </label>
                  <input
                    type="text"
                    value={phoneFormData.label}
                    onChange={(e) => setPhoneFormData({ ...phoneFormData, label: e.target.value })}
                    placeholder="e.g. Sales Hotline, Customer Care, Wholesale Orders"
                    className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                  />
                </div>

                <div className="flex items-center gap-4 pt-4 sm:col-span-1">
                  <label className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={phoneFormData.isWhatsApp}
                      onChange={(e) => setPhoneFormData({ ...phoneFormData, isWhatsApp: e.target.checked })}
                      className="w-4 h-4 text-emerald-600 rounded"
                    />
                    <span className="font-medium">WhatsApp Enabled</span>
                  </label>

                  <label className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={phoneFormData.isPrimary}
                      onChange={(e) => setPhoneFormData({ ...phoneFormData, isPrimary: e.target.checked })}
                      className="w-4 h-4 text-indigo-600 rounded"
                    />
                    <span className="font-bold text-indigo-700">Primary Header Phone</span>
                  </label>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsAddingNewPhone(false);
                    setEditingPhoneContact(null);
                  }}
                  className="px-3 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-lg text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-xs"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{editingPhoneContact ? 'Update Contact' : 'Save Contact Number'}</span>
                </button>
              </div>
            </form>
          )}

          {/* CONTACT LIST TABLE / CARDS */}
          <div className="space-y-2.5">
            {currentContacts.map((contact) => (
              <div
                key={contact.id}
                className={`p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-3 transition-all ${
                  contact.isPrimary
                    ? 'border-indigo-300 bg-indigo-50/40 shadow-xs'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      contact.isPrimary
                        ? 'bg-indigo-600 text-white font-bold'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <Phone className="w-4 h-4" />
                  </div>

                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-slate-900">
                        {contact.branchName}
                      </span>
                      {contact.isPrimary && (
                        <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-indigo-600 text-white">
                          Header Primary
                        </span>
                      )}
                      {contact.isWhatsApp && (
                        <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                          WhatsApp Active
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-xs text-slate-500 mt-0.5">
                      <span className="font-mono font-bold text-slate-800">
                        {contact.phoneNumber}
                      </span>
                      {contact.label && (
                        <>
                          <span className="text-slate-300">•</span>
                          <span>{contact.label}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {!contact.isPrimary && (
                    <button
                      type="button"
                      onClick={() => handleSetPrimaryPhone(contact.id)}
                      className="px-2.5 py-1 text-[11px] font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition-colors border border-indigo-200 cursor-pointer"
                      title="Set as the default number displayed on website header"
                    >
                      Set Primary
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleOpenEditPhone(contact)}
                    className="p-1.5 text-slate-600 hover:text-indigo-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                    title="Edit contact number"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDeletePhoneContact(contact.id, contact.branchName)}
                    className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                    title="Delete contact number"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION 3: HERO SHOWCASE */}
      {activeSection === 'hero' && (
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-indigo-600" />
                <span>Hero Showcase Section</span>
              </h3>
              <p className="text-xs text-slate-500">
                The primary eye-catching visual banner that welcomes prospective buyers and wholesale clients.
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={web.heroEnabled}
                onChange={(e) => updateWeb({ heroEnabled: e.target.checked })}
                className="sr-only peer"
              />
              <div className="w-9 h-5 bg-slate-200 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-indigo-600"></div>
              <span className="ml-2 text-xs font-semibold text-slate-700">
                {web.heroEnabled ? 'Enabled' : 'Hidden'}
              </span>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Badge / Pill Label
              </label>
              <input
                type="text"
                value={web.heroBadgeText}
                onChange={(e) => updateWeb({ heroBadgeText: e.target.value })}
                placeholder="e.g. Direct Mill Weaves • Wholesale & Retail"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Call-To-Action Button Label
              </label>
              <input
                type="text"
                value={web.heroCtaButtonText}
                onChange={(e) => updateWeb({ heroCtaButtonText: e.target.value })}
                placeholder="e.g. Explore Fabric Catalog"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Main Headline *
              </label>
              <input
                type="text"
                value={web.heroHeadline}
                onChange={(e) => updateWeb({ heroHeadline: e.target.value })}
                placeholder="e.g. Curated Master Fabrics, Silk Weaves & Fine Cottons"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm font-bold text-slate-900"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Sub-Headline / Description
              </label>
              <textarea
                rows={2}
                value={web.heroSubheadline}
                onChange={(e) => updateWeb({ heroSubheadline: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-700"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Gradient Start Color
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={web.heroBgGradientStart}
                  onChange={(e) => updateWeb({ heroBgGradientStart: e.target.value })}
                  className="w-9 h-9 rounded-lg border border-slate-300 cursor-pointer p-0.5"
                />
                <input
                  type="text"
                  value={web.heroBgGradientStart}
                  onChange={(e) => updateWeb({ heroBgGradientStart: e.target.value })}
                  className="flex-1 px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Gradient End Color
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={web.heroBgGradientEnd}
                  onChange={(e) => updateWeb({ heroBgGradientEnd: e.target.value })}
                  className="w-9 h-9 rounded-lg border border-slate-300 cursor-pointer p-0.5"
                />
                <input
                  type="text"
                  value={web.heroBgGradientEnd}
                  onChange={(e) => updateWeb({ heroBgGradientEnd: e.target.value })}
                  className="flex-1 px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-xs"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 4: TRUST BADGES */}
      {activeSection === 'badges' && (
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-indigo-600" />
              <span>Trust Indicators & Feature Highlights</span>
            </h3>
            <p className="text-xs text-slate-500">
              The 4 value proposition badges shown directly below the hero section.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Badge 1 (Quality / Standard)
              </label>
              <input
                type="text"
                value={web.badge1Text}
                onChange={(e) => updateWeb({ badge1Text: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Badge 2 (Presence / Outlets)
              </label>
              <input
                type="text"
                value={web.badge2Text}
                onChange={(e) => updateWeb({ badge2Text: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Badge 3 (Craft / Tailoring)
              </label>
              <input
                type="text"
                value={web.badge3Text}
                onChange={(e) => updateWeb({ badge3Text: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Badge 4 (Communication / Quotes)
              </label>
              <input
                type="text"
                value={web.badge4Text}
                onChange={(e) => updateWeb({ badge4Text: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold"
              />
            </div>
          </div>
        </div>
      )}

      {/* SECTION 5: OFFERS & FLASH DEALS */}
      {activeSection === 'offers' && (
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Tag className="w-4 h-4 text-rose-600" />
                <span>Web Offers & Flash Deals Banner</span>
              </h3>
              <p className="text-xs text-slate-500">
                Display a vibrant promotional banner highlighting seasonal discounts, remnant clearances, or festival specials.
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={web.offersBannerEnabled}
                onChange={(e) => updateWeb({ offersBannerEnabled: e.target.checked })}
                className="sr-only peer"
              />
              <div className="w-9 h-5 bg-slate-200 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-rose-600"></div>
              <span className="ml-2 text-xs font-semibold text-slate-700">
                {web.offersBannerEnabled ? 'Active' : 'Disabled'}
              </span>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Offer Title *
              </label>
              <input
                type="text"
                value={web.offersBannerTitle}
                onChange={(e) => updateWeb({ offersBannerTitle: e.target.value })}
                placeholder="e.g. Exclusive Flash Deals & Remnant Clearance"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-900"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Discount Tag Label
              </label>
              <input
                type="text"
                value={web.offersDiscountTag}
                onChange={(e) => updateWeb({ offersDiscountTag: e.target.value })}
                placeholder="e.g. Up to 40% OFF"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-black text-rose-700 font-mono"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Offer Subtitle / Description
              </label>
              <input
                type="text"
                value={web.offersBannerSubtitle}
                onChange={(e) => updateWeb({ offersBannerSubtitle: e.target.value })}
                placeholder="e.g. Save extra on promotional bolts, end-of-roll cuts and festival collections."
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-700"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Expiry / Validity Note
              </label>
              <input
                type="text"
                value={web.offersExpiryNote}
                onChange={(e) => updateWeb({ offersExpiryNote: e.target.value })}
                placeholder="e.g. Limited Time Promotional Rates"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Banner Background Color
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={web.offersBgColor}
                  onChange={(e) => updateWeb({ offersBgColor: e.target.value })}
                  className="w-9 h-9 rounded-lg border border-slate-300 cursor-pointer p-0.5"
                />
                <input
                  type="text"
                  value={web.offersBgColor}
                  onChange={(e) => updateWeb({ offersBgColor: e.target.value })}
                  className="flex-1 px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-xs"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 6: HAPPY CUSTOMERS SHOWCASE */}
      {activeSection === 'happy_customers' && (
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-6">
          <input
            ref={storyImageInputRef}
            type="file"
            accept="image/*"
            onChange={handleStoryImageUpload}
            className="hidden"
          />

          {/* Section Header & Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Heart className="w-4 h-4 text-rose-500 fill-rose-500" />
                <span>Happy Customers & Real Patron Showcase</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Display genuine photos, reviews, and wedding/festive looks of customers wearing your fabrics to build powerful social proof.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={web.happyCustomersEnabled !== false}
                  onChange={(e) => updateWeb({ happyCustomersEnabled: e.target.checked })}
                  className="sr-only peer"
                />
                <div className="w-9 h-5 bg-slate-200 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-rose-600"></div>
                <span className="ml-2 text-xs font-semibold text-slate-700">
                  {web.happyCustomersEnabled !== false ? 'Showcase Active' : 'Hidden'}
                </span>
              </label>

              <button
                type="button"
                onClick={handleOpenAddStory}
                className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Customer Photo</span>
              </button>
            </div>
          </div>

          {/* Global Section Copy & Toggles */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-200">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Section Heading Title *
              </label>
              <input
                type="text"
                value={web.happyCustomersTitle ?? 'Our Happy Patrons & Real Stories'}
                onChange={(e) => updateWeb({ happyCustomersTitle: e.target.value })}
                placeholder="e.g. Our Happy Patrons & Real Stories"
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-900 focus:outline-hidden focus:border-rose-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Top Badge Tag
              </label>
              <input
                type="text"
                value={web.happyCustomersBadgeText ?? 'Real Customers • Real Elegance'}
                onChange={(e) => updateWeb({ happyCustomersBadgeText: e.target.value })}
                placeholder="e.g. Real Customers • Real Elegance"
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-900 focus:outline-hidden focus:border-rose-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Display Options
              </label>
              <div className="space-y-1.5 text-xs text-slate-700 pt-0.5">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={web.happyCustomersShowRating !== false}
                    onChange={(e) => updateWeb({ happyCustomersShowRating: e.target.checked })}
                    className="w-3.5 h-3.5 text-rose-600 rounded border-slate-300"
                  />
                  <span>Show 5-Star Ratings</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={web.happyCustomersShowBranch !== false}
                    onChange={(e) => updateWeb({ happyCustomersShowBranch: e.target.checked })}
                    className="w-3.5 h-3.5 text-rose-600 rounded border-slate-300"
                  />
                  <span>Show Branch / Showroom Badges</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={web.happyCustomersEnableWhatsAppShare !== false}
                    onChange={(e) => updateWeb({ happyCustomersEnableWhatsAppShare: e.target.checked })}
                    className="w-3.5 h-3.5 text-rose-600 rounded border-slate-300"
                  />
                  <span>Enable &quot;Share Your Look on WhatsApp&quot; CTA</span>
                </label>
              </div>
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Section Subtitle / Description
              </label>
              <input
                type="text"
                value={web.happyCustomersSubtitle ?? 'Cherished moments in handcrafted silks, festive weaves, and bespoke tailored fits.'}
                onChange={(e) => updateWeb({ happyCustomersSubtitle: e.target.value })}
                placeholder="e.g. Cherished moments in handcrafted silks, festive weaves, and bespoke tailored fits."
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-900 focus:outline-hidden focus:border-rose-500"
              />
            </div>
          </div>

          {/* Add / Edit Customer Story Form Modal / Box */}
          {isAddingNewStory && (
            <div className="bg-rose-50/50 p-4 sm:p-5 rounded-2xl border-2 border-rose-300 space-y-4 animate-fadeIn">
              <div className="flex items-center justify-between border-b border-rose-200 pb-3">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-rose-600 text-white flex items-center justify-center font-bold">
                    <Heart className="w-4 h-4 fill-white" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">
                      {editingCustomerStory ? 'Edit Customer Story' : 'Add New Happy Customer Story'}
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      Upload customer photo and write their outfit testimonial
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAddingNewStory(false)}
                  className="p-1 text-slate-400 hover:text-slate-600 rounded-lg"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveStory} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {/* Photo Upload & Preview Container */}
                  <div className="space-y-2">
                    <label className="block text-xs font-bold text-slate-700">
                      Customer Photo *
                    </label>

                    {safeImageSrc(storyFormData.imageUrl) ? (
                      <div className="relative rounded-xl overflow-hidden border border-rose-300 bg-slate-900 aspect-3/4 group max-h-56">
                        <img
                          src={safeImageSrc(storyFormData.imageUrl)}
                          alt={storyFormData.customerName || 'Happy Customer'}
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-slate-950/60 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-2 p-2">
                          <button
                            type="button"
                            onClick={() => storyImageInputRef.current?.click()}
                            disabled={isUploadingStoryPhoto}
                            className="px-2.5 py-1 bg-white text-slate-900 rounded-lg text-xs font-bold shadow-xs flex items-center gap-1 cursor-pointer"
                          >
                            <Camera className="w-3.5 h-3.5 text-rose-600" />
                            <span>Change Photo</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setStoryFormData((prev) => ({ ...prev, imageUrl: '' }))}
                            className="px-2 py-1 bg-rose-600 text-white rounded-lg text-[10px] font-bold"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div
                        onClick={() => storyImageInputRef.current?.click()}
                        className="rounded-xl border-2 border-dashed border-rose-300 bg-white hover:bg-rose-50/50 p-6 flex flex-col items-center justify-center gap-2 text-center cursor-pointer transition-colors"
                      >
                        <div className="w-10 h-10 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center">
                          <Upload className="w-5 h-5" />
                        </div>
                        <div>
                          <p className="text-xs font-bold text-slate-800">
                            {isUploadingStoryPhoto ? 'Compressing & uploading...' : 'Click to Upload Customer Photo'}
                          </p>
                          <p className="text-[10px] text-slate-400 mt-0.5">
                            JPG, PNG, or WebP (auto-optimized)
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Direct Image URL input fallback */}
                    <div>
                      <input
                        type="text"
                        value={storyFormData.imageUrl}
                        onChange={(e) => setStoryFormData({ ...storyFormData, imageUrl: e.target.value })}
                        placeholder="Or paste direct image URL (https://...)"
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-[11px] font-mono text-slate-700"
                      />
                    </div>
                  </div>

                  {/* Customer Details & Fields */}
                  <div className="md:col-span-2 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Customer Name(s) *
                        </label>
                        <input
                          type="text"
                          required
                          value={storyFormData.customerName}
                          onChange={(e) => setStoryFormData({ ...storyFormData, customerName: e.target.value })}
                          placeholder="e.g. Priya & Anand Sharma"
                          className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-900 focus:outline-hidden focus:border-rose-500"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Outfit / Fabric Purchased *
                        </label>
                        <input
                          type="text"
                          required
                          value={storyFormData.outfitType}
                          onChange={(e) => setStoryFormData({ ...storyFormData, outfitType: e.target.value })}
                          placeholder="e.g. Bridal Kanchipuram Silk Saree"
                          className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-900 focus:outline-hidden focus:border-rose-500"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Customer Star Rating
                        </label>
                        <div className="flex items-center gap-1 py-1.5 px-2 bg-white rounded-xl border border-slate-300">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <button
                              key={star}
                              type="button"
                              onClick={() => setStoryFormData({ ...storyFormData, rating: star })}
                              className="cursor-pointer text-amber-400 hover:scale-110 transition-transform"
                            >
                              <Star
                                className={`w-4 h-4 ${
                                  star <= storyFormData.rating
                                    ? 'fill-amber-400 text-amber-400'
                                    : 'text-slate-300'
                                }`}
                              />
                            </button>
                          ))}
                          <span className="text-[11px] font-bold text-slate-700 ml-1">
                            {storyFormData.rating} Stars
                          </span>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Showroom / City Tag
                        </label>
                        <input
                          type="text"
                          value={storyFormData.branchOrCity || ''}
                          onChange={(e) => setStoryFormData({ ...storyFormData, branchOrCity: e.target.value })}
                          placeholder="e.g. Main Flagship Showroom"
                          className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-900 focus:outline-hidden focus:border-rose-500"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Occasion / Season
                        </label>
                        <input
                          type="text"
                          value={storyFormData.date || ''}
                          onChange={(e) => setStoryFormData({ ...storyFormData, date: e.target.value })}
                          placeholder="e.g. Wedding Season 2026"
                          className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-900 focus:outline-hidden focus:border-rose-500"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Customer Testimonial Quote *
                      </label>
                      <textarea
                        rows={3}
                        required
                        value={storyFormData.quote}
                        onChange={(e) => setStoryFormData({ ...storyFormData, quote: e.target.value })}
                        placeholder="e.g. &quot;The drape of the pure mulberry silk was divine! We received compliments from every wedding guest. Master tailor fitted it within 48 hours.&quot;"
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-900 focus:outline-hidden focus:border-rose-500 leading-relaxed"
                      />
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-700">
                        <input
                          type="checkbox"
                          checked={Boolean(storyFormData.isFeatured)}
                          onChange={(e) => setStoryFormData({ ...storyFormData, isFeatured: e.target.checked })}
                          className="w-4 h-4 text-rose-600 rounded border-slate-300"
                        />
                        <span>Feature this story on Homepage hero row</span>
                      </label>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setIsAddingNewStory(false)}
                          className="px-3.5 py-1.5 border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shadow-xs flex items-center gap-1.5 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>{editingCustomerStory ? 'Update Story' : 'Save & Publish Story'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </form>
            </div>
          )}

          {/* List of Existing Customer Stories */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <span>Published Customer Stories</span>
                <span className="px-1.5 py-0.2 rounded-full bg-slate-200 text-slate-700 font-mono text-[10px]">
                  {currentHappyCustomers.length}
                </span>
              </h4>
              <span className="text-[11px] text-slate-400">
                Drag or use arrows to reorder how stories appear on your live storefront
              </span>
            </div>

            {currentHappyCustomers.length === 0 ? (
              <div className="p-8 text-center bg-slate-50 rounded-2xl border-2 border-dashed border-slate-200 space-y-3">
                <Smile className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-xs text-slate-600 font-semibold">No customer stories published yet.</p>
                <div className="flex justify-center gap-2">
                  <button
                    type="button"
                    onClick={handleOpenAddStory}
                    className="px-3.5 py-1.5 bg-rose-600 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer"
                  >
                    Add Your First Customer Photo
                  </button>
                  <button
                    type="button"
                    onClick={() => updateWeb({ happyCustomers: INITIAL_HAPPY_CUSTOMERS })}
                    className="px-3 py-1.5 bg-white border border-slate-300 text-slate-700 rounded-xl text-xs font-bold hover:bg-slate-100 cursor-pointer"
                  >
                    Load Sample Patron Stories
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {currentHappyCustomers.map((story, idx) => (
                  <div
                    key={story.id}
                    className="bg-white rounded-xl border border-slate-200 shadow-xs hover:border-rose-200 hover:shadow-md transition-all p-3 flex flex-col justify-between space-y-3 group"
                  >
                    <div className="flex gap-3">
                      <div className="w-20 h-24 rounded-lg bg-slate-900 overflow-hidden shrink-0 relative flex items-center justify-center">
                        {safeImageSrc(story.imageUrl) ? (
                          <img
                            src={safeImageSrc(story.imageUrl)}
                            alt={story.customerName}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                        ) : (
                          <ImageIcon className="w-5 h-5 text-slate-600" />
                        )}
                        {story.isFeatured && (
                          <div className="absolute top-1 left-1 bg-amber-500 text-white text-[9px] font-bold px-1 rounded shadow-xs">
                            ★ Top
                          </div>
                        )}
                      </div>

                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-start justify-between gap-1">
                          <h5 className="font-bold text-xs text-slate-900 truncate">
                            {story.customerName}
                          </h5>
                          <div className="flex text-amber-400 shrink-0">
                            {Array.from({ length: story.rating || 5 }).map((_, i) => (
                              <Star key={i} className="w-2.5 h-2.5 fill-amber-400" />
                            ))}
                          </div>
                        </div>

                        <div className="text-[10px] text-rose-700 font-semibold truncate bg-rose-50 px-1.5 py-0.5 rounded w-fit">
                          {story.outfitType}
                        </div>

                        <p className="text-[11px] text-slate-600 line-clamp-2 italic leading-snug">
                          &quot;{story.quote}&quot;
                        </p>

                        <div className="flex items-center gap-1.5 text-[9px] text-slate-400 pt-0.5">
                          {story.branchOrCity && (
                            <span className="truncate flex items-center gap-0.5">
                              <MapPin className="w-2.5 h-2.5 text-slate-400" />
                              {story.branchOrCity}
                            </span>
                          )}
                          {story.date && <span>• {story.date}</span>}
                        </div>
                      </div>
                    </div>

                    {/* Card Actions Toolbar */}
                    <div className="flex items-center justify-between border-t border-slate-100 pt-2 text-[11px]">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleMoveStory(idx, 'up')}
                          disabled={idx === 0}
                          className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                          title="Move Left / Earlier"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveStory(idx, 'down')}
                          disabled={idx === currentHappyCustomers.length - 1}
                          className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                          title="Move Right / Later"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleFeaturedStory(story.id)}
                          className={`p-1 rounded cursor-pointer ${
                            story.isFeatured ? 'text-amber-500 font-bold' : 'text-slate-400 hover:text-amber-500'
                          }`}
                          title={story.isFeatured ? 'Unpin Featured' : 'Pin to Featured'}
                        >
                          <Star className={`w-3.5 h-3.5 ${story.isFeatured ? 'fill-amber-400' : ''}`} />
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenEditStory(story)}
                          className="px-2 py-0.5 rounded text-indigo-600 hover:bg-indigo-50 font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Edit2 className="w-3 h-3" />
                          <span>Edit</span>
                        </button>
                        {confirmDeleteStoryId === story.id ? (
                          <div className="flex items-center gap-1 animate-fadeIn">
                            <button
                              type="button"
                              onClick={() => handleDeleteStory(story.id, story.customerName)}
                              className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white font-bold text-[10px] cursor-pointer shadow-xs"
                            >
                              Confirm?
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteStoryId(null)}
                              className="px-1.5 py-0.5 rounded text-slate-500 hover:bg-slate-100 text-[10px] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteStoryId(story.id)}
                            className="px-2 py-0.5 rounded text-rose-600 hover:bg-rose-50 font-bold flex items-center gap-1 cursor-pointer transition-colors"
                            title="Delete this customer story"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Remove</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 7: CATALOG PRESENTATION */}
      {activeSection === 'catalog' && (
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <ShoppingBag className="w-4 h-4 text-indigo-600" />
              <span>Catalog Presentation & Product Cards</span>
            </h3>
            <p className="text-xs text-slate-500">
              Configure product details, stock transparency, and WhatsApp order inquiry triggers.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Catalog Section Title
              </label>
              <input
                type="text"
                value={web.catalogTitle}
                onChange={(e) => updateWeb({ catalogTitle: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Catalog Subtitle
              </label>
              <input
                type="text"
                value={web.catalogSubtitle}
                onChange={(e) => updateWeb({ catalogSubtitle: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs"
              />
            </div>

            <div className="space-y-3 pt-2">
              <label className="block text-xs font-bold text-slate-700">Display Options</label>
              <div className="space-y-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={web.showStockBadges}
                    onChange={(e) => updateWeb({ showStockBadges: e.target.checked })}
                    className="w-4 h-4 text-indigo-600 rounded"
                  />
                  <span className="text-xs text-slate-700 font-medium">
                    Show Live Stock Availability Badges (In-Stock / Low-Stock)
                  </span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={web.showDiscountBadges}
                    onChange={(e) => updateWeb({ showDiscountBadges: e.target.checked })}
                    className="w-4 h-4 text-indigo-600 rounded"
                  />
                  <span className="text-xs text-slate-700 font-medium">
                    Show Discount Badges on Offer Items
                  </span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={web.showPricePerMeter}
                    onChange={(e) => updateWeb({ showPricePerMeter: e.target.checked })}
                    className="w-4 h-4 text-indigo-600 rounded"
                  />
                  <span className="text-xs text-slate-700 font-medium">
                    Display Retail Price per Meter ({formSettings.currencySymbol || 'Rs'})
                  </span>
                </label>
              </div>
            </div>

            <div className="space-y-3 pt-2">
              <label className="block text-xs font-bold text-slate-700">Inquiry Actions</label>
              <div className="space-y-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={web.enableWhatsAppInquiries}
                    onChange={(e) => updateWeb({ enableWhatsAppInquiries: e.target.checked })}
                    className="w-4 h-4 text-indigo-600 rounded"
                  />
                  <span className="text-xs text-slate-700 font-medium">
                    Enable One-Click WhatsApp Quote Button
                  </span>
                </label>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    WhatsApp Button Label
                  </label>
                  <input
                    type="text"
                    value={web.whatsAppButtonText}
                    onChange={(e) => updateWeb({ whatsAppButtonText: e.target.value })}
                    className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 7: FOOTER & SOCIAL */}
      {activeSection === 'footer' && (
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-6">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <MessageCircle className="w-4 h-4 text-indigo-600" />
                <span>Storefront Footer, Contact & Working Hours Customizer</span>
              </h3>
              <p className="text-xs text-slate-500">
                Configure every element of your customer website footer: brand description, address, contacts, branches, working hours, copyright, and social links.
              </p>
            </div>
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-semibold border border-emerald-200">
              <Database className="w-3.5 h-3.5" />
              <span>Saves to Cloud DB</span>
            </div>
          </div>

          {/* 1. Brand & Description */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-indigo-600" />
              <span>Column 1: Brand Info & About</span>
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Footer Brand Heading
                </label>
                <input
                  type="text"
                  value={web.footerBrandTitle ?? ''}
                  onChange={(e) => updateWeb({ footerBrandTitle: e.target.value })}
                  placeholder={web.headerTitle || formSettings.businessName || 'Store Name'}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-900"
                />
                <span className="text-[10px] text-slate-400 mt-0.5 block">
                  Leave blank to inherit header brand name.
                </span>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Tax ID / Business Registration Note
                </label>
                <input
                  type="text"
                  value={web.footerTaxRegistrationNote ?? ''}
                  onChange={(e) => updateWeb({ footerTaxRegistrationNote: e.target.value })}
                  placeholder={`Tax ID / Business Reg: ${formSettings.taxNumber || formSettings.gstinTaxId || 'Available upon request'}`}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Storefront About / Mission Statement
                </label>
                <textarea
                  rows={2}
                  value={web.footerAboutText}
                  onChange={(e) => updateWeb({ footerAboutText: e.target.value })}
                  placeholder="Wholesale & retail textiles, pure weaves, silks, linens and bespoke tailoring."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-700 leading-relaxed"
                />
              </div>
            </div>
          </div>

          {/* 2. Direct Contact Information */}
          <div className="space-y-3 pt-3 border-t border-slate-100">
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
              <PhoneCall className="w-3.5 h-3.5 text-emerald-600" />
              <span>Headquarters & Contact Details</span>
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
                  <MapPin className="w-3 h-3 text-indigo-500" />
                  <span>Main Physical Address</span>
                </label>
                <input
                  type="text"
                  value={web.footerAddress ?? ''}
                  onChange={(e) => updateWeb({ footerAddress: e.target.value })}
                  placeholder={formSettings.address || '42 Heritage Weaver Lane, Design District'}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
                  <Phone className="w-3 h-3 text-emerald-500" />
                  <span>Central Contact / Phone</span>
                </label>
                <input
                  type="text"
                  value={web.footerPhone ?? ''}
                  onChange={(e) => updateWeb({ footerPhone: e.target.value })}
                  placeholder={formSettings.phone || '+1 (555) 234-5678'}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-mono font-bold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
                  <Mail className="w-3 h-3 text-indigo-500" />
                  <span>Customer Support Email</span>
                </label>
                <input
                  type="email"
                  value={web.footerEmail ?? ''}
                  onChange={(e) => updateWeb({ footerEmail: e.target.value })}
                  placeholder={formSettings.email || 'contact@royalsilkmills.com'}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-mono"
                />
              </div>
            </div>
          </div>

          {/* 3. Column 2: Showroom Branches */}
          <div className="space-y-3 pt-3 border-t border-slate-100">
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-indigo-600" />
              <span>Column 2: Showroom Branches & Outlets</span>
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Section Heading
                </label>
                <input
                  type="text"
                  value={web.footerBranchesTitle ?? ''}
                  onChange={(e) => updateWeb({ footerBranchesTitle: e.target.value })}
                  placeholder="Showroom Branches & Helplines"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-900"
                />
              </div>

              <div className="flex items-center">
                <label className="p-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-start gap-2.5 cursor-pointer w-full transition-all">
                  <input
                    type="checkbox"
                    checked={web.footerShowBranches !== false}
                    onChange={(e) => updateWeb({ footerShowBranches: e.target.checked })}
                    className="w-4 h-4 text-indigo-600 rounded mt-0.5"
                  />
                  <div>
                    <span className="text-xs text-slate-800 font-bold block">
                      Display Physical Showroom Cards
                    </span>
                    <span className="text-[10px] text-slate-500">
                      Shows branch addresses and direct phone numbers in the footer
                    </span>
                  </div>
                </label>
              </div>
            </div>
          </div>

          {/* 4. Column 3: Hours & Staff Login */}
          <div className="space-y-3 pt-3 border-t border-slate-100">
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-indigo-600" />
              <span>Column 3: Working Hours & Staff System Access</span>
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Working Hours Section Heading
                </label>
                <input
                  type="text"
                  value={web.footerWorkingHoursTitle ?? ''}
                  onChange={(e) => updateWeb({ footerWorkingHoursTitle: e.target.value })}
                  placeholder="Customer Desk & Working Hours"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Working Hours Schedule
                </label>
                <textarea
                  rows={2}
                  value={web.footerWorkingHours ?? ''}
                  onChange={(e) => updateWeb({ footerWorkingHours: e.target.value })}
                  placeholder="Monday – Saturday: 9:30 AM – 8:30 PM&#10;Sunday: 10:00 AM – 7:00 PM"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Highlights / Services Bullet Note
                </label>
                <input
                  type="text"
                  value={web.footerServicesNote ?? ''}
                  onChange={(e) => updateWeb({ footerServicesNote: e.target.value })}
                  placeholder="Wholesale bulk cutting & custom tailoring available on site."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Staff Login Column Heading
                </label>
                <input
                  type="text"
                  value={web.footerStaffLoginTitle ?? ''}
                  onChange={(e) => updateWeb({ footerStaffLoginTitle: e.target.value })}
                  placeholder="Employee & System Access"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs"
                />
              </div>

              <div className="md:col-span-2">
                <label className="p-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-start gap-2.5 cursor-pointer transition-all">
                  <input
                    type="checkbox"
                    checked={web.showFooterStaffLogin !== false}
                    onChange={(e) => updateWeb({ showFooterStaffLogin: e.target.checked })}
                    className="w-4 h-4 text-indigo-600 rounded mt-0.5"
                  />
                  <div>
                    <span className="text-xs text-slate-800 font-bold block">
                      Show Staff Login & POS Access Shortcut in Footer
                    </span>
                    <span className="text-[10px] text-slate-500">
                      When unchecked or when staff login is disabled in header, working hours are displayed instead.
                    </span>
                  </div>
                </label>
              </div>
            </div>
          </div>

          {/* 5. Social Media & Chat Links */}
          <div className="space-y-3 pt-3 border-t border-slate-100">
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
              <Share2 className="w-3.5 h-3.5 text-indigo-600" />
              <span>Social Networks & Direct Chat Channels</span>
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  WhatsApp Direct Inquiry Number
                </label>
                <input
                  type="text"
                  value={web.socialWhatsAppNumber || ''}
                  onChange={(e) => updateWeb({ socialWhatsAppNumber: e.target.value })}
                  placeholder="+1 (555) 234-8901"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-mono font-bold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Instagram Profile Link
                </label>
                <input
                  type="url"
                  value={web.socialInstagramUrl || ''}
                  onChange={(e) => updateWeb({ socialInstagramUrl: e.target.value })}
                  placeholder="https://instagram.com/mytextilestore"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Facebook Page Link
                </label>
                <input
                  type="url"
                  value={web.socialFacebookUrl || ''}
                  onChange={(e) => updateWeb({ socialFacebookUrl: e.target.value })}
                  placeholder="https://facebook.com/mytextilestore"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  X / Twitter Profile Link
                </label>
                <input
                  type="url"
                  value={web.socialTwitterUrl || ''}
                  onChange={(e) => updateWeb({ socialTwitterUrl: e.target.value })}
                  placeholder="https://twitter.com/mytextilestore"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  YouTube Channel Link
                </label>
                <input
                  type="url"
                  value={web.socialYoutubeUrl || ''}
                  onChange={(e) => updateWeb({ socialYoutubeUrl: e.target.value })}
                  placeholder="https://youtube.com/@mytextilestore"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-mono"
                />
              </div>
            </div>
          </div>

          {/* 6. Copyright, Slogan & Footer Color Theme */}
          <div className="space-y-3 pt-3 border-t border-slate-100">
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5 text-indigo-600" />
              <span>Bottom Bar Copyright, Note & Color Palette</span>
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Copyright Notice Line
                </label>
                <input
                  type="text"
                  value={web.footerCopyrightText}
                  onChange={(e) => updateWeb({ footerCopyrightText: e.target.value })}
                  placeholder={`© ${new Date().getFullYear()} ${web.headerTitle || formSettings.businessName || 'Store'}. All rights reserved.`}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Bottom Note / Tagline Slogan
                </label>
                <input
                  type="text"
                  value={web.footerBottomNote ?? ''}
                  onChange={(e) => updateWeb({ footerBottomNote: e.target.value })}
                  placeholder="Direct Mill Weaves • Wholesale & Retail"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Footer Background Color
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={web.footerBgColor || '#ffffff'}
                    onChange={(e) => updateWeb({ footerBgColor: e.target.value })}
                    className="w-9 h-9 rounded-lg border border-slate-300 cursor-pointer p-0.5"
                  />
                  <input
                    type="text"
                    value={web.footerBgColor || '#ffffff'}
                    onChange={(e) => updateWeb({ footerBgColor: e.target.value })}
                    className="flex-1 px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-xs"
                  />
                  <div className="flex items-center gap-1">
                    {['#ffffff', '#f8fafc', '#0f172a', '#1e1b4b', '#18181b'].map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => updateWeb({ footerBgColor: c })}
                        className="w-5 h-5 rounded-full border border-slate-300 shadow-2xs"
                        style={{ backgroundColor: c }}
                        title={c}
                      />
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Footer Text Color
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={web.footerTextColor || '#475569'}
                    onChange={(e) => updateWeb({ footerTextColor: e.target.value })}
                    className="w-9 h-9 rounded-lg border border-slate-300 cursor-pointer p-0.5"
                  />
                  <input
                    type="text"
                    value={web.footerTextColor || '#475569'}
                    onChange={(e) => updateWeb({ footerTextColor: e.target.value })}
                    className="flex-1 px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-xs"
                  />
                  <div className="flex items-center gap-1">
                    {['#475569', '#1e293b', '#64748b', '#cbd5e1', '#ffffff'].map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => updateWeb({ footerTextColor: c })}
                        className="w-5 h-5 rounded-full border border-slate-300 shadow-2xs"
                        style={{ backgroundColor: c }}
                        title={c}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Save Button Bar */}
      <div className="pt-2 flex justify-end">
        <button
          type="button"
          onClick={() => {
            onSave();
            triggerSuccess('Web storefront customization successfully saved!');
          }}
          className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs shadow-md transition-all flex items-center gap-1.5 cursor-pointer"
        >
          <CheckCircle2 className="w-4 h-4" />
          <span>Save Web Customization</span>
        </button>
      </div>
    </div>
  );
};
