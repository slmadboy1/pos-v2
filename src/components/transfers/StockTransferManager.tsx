import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { StockTransferNote, StockTransferItem, StockTransferStatus, StockTransferDiscrepancy } from '../../types';
import { getCurrencySymbol } from '../../utils/currencyUtils';
import { requestPrintPreview } from '../../utils/printReceipt';
import { generateGatePassHtml } from '../../utils/printDocumentGenerators';
import {
  Truck,
  Plus,
  Search,
  CheckCircle2,
  AlertTriangle,
  Printer,
  Calendar,
  Layers,
  Building2,
  ArrowRight,
  ShieldCheck,
  FileText,
  Clock,
  Package,
  Navigation,
  UserCheck,
  Phone,
  Car,
  ChevronRight,
  Info,
  History,
  X,
  Check,
  Barcode,
  Lock,
} from 'lucide-react';

const STAGES: { key: StockTransferStatus; label: string; shortLabel: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { key: 'packed', label: '1. Packed & Labeled', shortLabel: 'Packed', icon: Package },
  { key: 'loaded_to_vehicle', label: '2. Loaded to Vehicle', shortLabel: 'Loaded', icon: Car },
  { key: 'on_the_way', label: '3. On the Way (Transit)', shortLabel: 'On the Way', icon: Navigation },
  { key: 'handing_over', label: '4. Handing Over at Branch', shortLabel: 'Handing Over', icon: Truck },
  { key: 'confirmed_received', label: '5. Destination Manager Confirmed', shortLabel: 'Manager Confirmed', icon: UserCheck },
];

function getStageIndex(status: StockTransferStatus): number {
  switch (status) {
    case 'packed':
      return 0;
    case 'loaded_to_vehicle':
      return 1;
    case 'on_the_way':
    case 'in_transit':
    case 'dispatched':
      return 2;
    case 'handing_over':
      return 3;
    case 'confirmed_received':
    case 'received':
      return 4;
    default:
      return 0;
  }
}

export const StockTransferManager: React.FC = () => {
  const {
    stockTransferNotes,
    addStockTransferNote,
    updateStockTransferStage,
    confirmDestinationBranchTransfer,
    stockBalances,
    locations,
    currentLocation,
    fabrics,
    storeSettings,
    currentUser,
    checkModuleFeature,
  } = useApp();

  const canCreateStn = checkModuleFeature('transfers', 'create_stn');
  const canPrintGatepass = checkModuleFeature('transfers', 'print_gatepass');
  const currency = getCurrencySymbol(storeSettings);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [isNewTransferOpen, setIsNewTransferOpen] = useState(false);
  const [selectedStnForPrint, setSelectedStnForPrint] = useState<StockTransferNote | null>(null);
  const [selectedStnForTimeline, setSelectedStnForTimeline] = useState<StockTransferNote | null>(null);
  const [managerConfirmStn, setManagerConfirmStn] = useState<StockTransferNote | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [transferFormError, setTransferFormError] = useState<string | null>(null);

  // Stage Advance Modal state
  const [stageAdvanceStn, setStageAdvanceStn] = useState<{
    stn: StockTransferNote;
    targetStage: StockTransferStatus;
  } | null>(null);
  const [stageNotes, setStageNotes] = useState('');
  const [advanceDriverName, setAdvanceDriverName] = useState('');
  const [advanceDriverPhone, setAdvanceDriverPhone] = useState('');
  const [advanceVehicleNumber, setAdvanceVehicleNumber] = useState('');

  // Manager Confirmation Form State
  const [managerName, setManagerName] = useState(currentUser.name || '');
  const [managerNotes, setManagerNotes] = useState('');
  const [managerPin, setManagerPin] = useState('');
  const [barcodeScanQuery, setBarcodeScanQuery] = useState('');
  const [itemConditions, setItemConditions] = useState<Record<string, 'good' | 'damaged' | 'shortage' | 'excess'>>({});
  const [itemReceivedMeters, setItemReceivedMeters] = useState<Record<string, number>>({});

  // New Transfer State
  const [sourceLocationId, setSourceLocationId] = useState(currentLocation.id);
  const [destinationLocationId, setDestinationLocationId] = useState(
    locations.find((l) => l.id !== currentLocation.id)?.id || locations[0]?.id || ''
  );
  const [driverName, setDriverName] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [initialStage, setInitialStage] = useState<StockTransferStatus>('packed');
  const [items, setItems] = useState<StockTransferItem[]>([]);

  const sourceLoc = locations.find((l) => l.id === sourceLocationId) || currentLocation;
  const destLoc = locations.find((l) => l.id === destinationLocationId) || locations[0];

  const filteredTransfers = stockTransferNotes.filter((stn) => {
    const sQuery = searchQuery.toLowerCase();
    const stnNum = (stn.stnNumber || stn.transferNumber || '').toLowerCase();
    const sLoc = (stn.sourceLocationName || stn.fromLocationName || '').toLowerCase();
    const dLoc = (stn.destinationLocationName || stn.toLocationName || '').toLowerCase();
    const driver = (stn.driverOrCourierName || '').toLowerCase();
    const veh = (stn.vehicleNumber || '').toLowerCase();

    const matchesQuery =
      stnNum.includes(sQuery) ||
      sLoc.includes(sQuery) ||
      dLoc.includes(sQuery) ||
      driver.includes(sQuery) ||
      veh.includes(sQuery);

    if (filterStatus === 'all') return matchesQuery;
    if (filterStatus === 'active') {
      return matchesQuery && stn.status !== 'confirmed_received' && stn.status !== 'received' && stn.status !== 'cancelled';
    }
    if (filterStatus === 'completed') {
      return matchesQuery && (stn.status === 'confirmed_received' || stn.status === 'received');
    }
    return matchesQuery && stn.status === filterStatus;
  });

  const handleAddItem = () => {
    const fab = fabrics[0];
    setItems((prev) => [
      ...prev,
      {
        id: `st_item_${Date.now()}`,
        fabricId: fab?.id || '',
        fabricName: fab?.name || '',
        fabricCode: fab?.code || '',
        metersTransferred: 10,
        rollsTransferredCount: 1,
        unitCostPrice: fab?.costPrice || 10,
      },
    ]);
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setTransferFormError(null);
    if (sourceLocationId === destinationLocationId) {
      setTransferFormError('Source and destination branches must be different.');
      return;
    }
    if (items.length === 0) {
      setTransferFormError('Please add at least one fabric line item to transfer.');
      return;
    }
    const hasInvalidQty = items.some((it) => (it.metersTransferred || it.metersToTransfer || 0) <= 0);
    if (hasInvalidQty) {
      setTransferFormError('All transfer items must have meters greater than zero.');
      return;
    }

    const totalM = items.reduce((s, i) => s + (i.metersTransferred || i.metersToTransfer || 0), 0);
    const totalR = items.reduce((s, i) => s + (i.rollsTransferredCount || 1), 0);

    const created = addStockTransferNote({
      sourceLocationId,
      sourceLocationName: sourceLoc.name,
      fromLocationId: sourceLocationId,
      fromLocationName: sourceLoc.name,
      destinationLocationId,
      destinationLocationName: destLoc.name,
      toLocationId: destinationLocationId,
      toLocationName: destLoc.name,
      status: initialStage,
      items: items.map((it) => ({
        ...it,
        metersToTransfer: it.metersTransferred || it.metersToTransfer || 0,
      })),
      totalMeters: totalM,
      totalRolls: totalR,
      dispatchedByStaffName: currentUser.name,
      driverOrCourierName: driverName,
      driverPhone,
      vehicleNumber,
      notes,
    });

    setIsNewTransferOpen(false);
    setActionSuccess(`Transfer Note ${created.stnNumber || created.transferNumber} created in "${initialStage.replace(/_/g, ' ').toUpperCase()}" status! Stock remains untouched until destination manager confirms.`);
    setTimeout(() => setActionSuccess(null), 6000);
  };

  const openAdvanceStageModal = (stn: StockTransferNote, targetStage: StockTransferStatus) => {
    setStageAdvanceStn({ stn, targetStage });
    setAdvanceDriverName(stn.driverOrCourierName || '');
    setAdvanceDriverPhone(stn.driverPhone || '');
    setAdvanceVehicleNumber(stn.vehicleNumber || '');
    setStageNotes('');
  };

  const handleConfirmAdvanceStage = async () => {
    if (!stageAdvanceStn) return;
    const { stn, targetStage } = stageAdvanceStn;
    setActionError(null);

    const res = await updateStockTransferStage(stn.id, targetStage, {
      notes: stageNotes,
      driverOrCourierName: advanceDriverName,
      driverPhone: advanceDriverPhone,
      vehicleNumber: advanceVehicleNumber,
      operatorName: currentUser.name,
    });

    if (!res.success) {
      setActionError(res.error || 'Unable to advance transfer stage.');
      setTimeout(() => setActionError(null), 6000);
      return;
    }

    setStageAdvanceStn(null);
    setActionSuccess(`Transfer ${stn.stnNumber || stn.transferNumber} moved to "${targetStage.replace(/_/g, ' ').toUpperCase()}"!`);
    setTimeout(() => setActionSuccess(null), 4000);
  };

  const openManagerConfirmModal = (stn: StockTransferNote) => {
    setManagerConfirmStn(stn);
    setManagerName(currentUser.name || 'Destination Branch Manager');
    setManagerNotes('Physical consignment verified at receiving dock. Bolting intact.');
    setManagerPin('');
    setBarcodeScanQuery('');
    const initialCond: Record<string, 'good' | 'damaged' | 'shortage' | 'excess'> = {};
    const initialRec: Record<string, number> = {};
    stn.items.forEach((it) => {
      initialCond[it.fabricId] = it.condition || 'good';
      initialRec[it.fabricId] = it.metersReceived ?? it.metersTransferred ?? it.metersToTransfer ?? 0;
    });
    setItemConditions(initialCond);
    setItemReceivedMeters(initialRec);
  };

  const handleExecuteManagerConfirmation = async () => {
    if (!managerConfirmStn) return;
    setActionError(null);
    const trimmedManagerName = managerName.trim() || currentUser.name || 'Branch Manager';

    let totalShortage = 0;
    let totalExcess = 0;
    const discrepancies: StockTransferDiscrepancy[] = [];

    const verifiedItems = managerConfirmStn.items.map((it) => {
      const dispatched = it.metersTransferred ?? it.metersToTransfer ?? 0;
      const rec = itemReceivedMeters[it.fabricId] !== undefined ? itemReceivedMeters[it.fabricId] : dispatched;
      const variance = Number((rec - dispatched).toFixed(2));
      const cond = itemConditions[it.fabricId] || (variance < 0 ? 'shortage' : variance > 0 ? 'excess' : 'good');

      if (variance < 0) totalShortage += Math.abs(variance);
      if (variance > 0) totalExcess += variance;

      if (variance !== 0 || cond !== 'good') {
        const fab = fabrics.find((f) => f.id === it.fabricId);
        discrepancies.push({
          itemId: it.id,
          fabricId: it.fabricId,
          fabricName: it.fabricName,
          fabricCode: it.fabricCode,
          dispatchedMeters: dispatched,
          receivedMeters: rec,
          varianceMeters: variance,
          condition: cond,
          varianceCost: Math.abs(variance) * (fab?.costPrice || it.unitCostPrice || 0),
          notes: cond === 'damaged' ? 'Fabric bolt damaged in transit' : variance < 0 ? `${Math.abs(variance)}m missing from bolt` : 'Excess meterage received',
        });
      }

      return {
        fabricId: it.fabricId,
        metersReceived: rec,
        discrepancyMeters: Math.abs(variance),
        condition: cond,
      };
    });

    const res = await confirmDestinationBranchTransfer(
      managerConfirmStn.id,
      trimmedManagerName,
      managerNotes.trim() + (discrepancies.length > 0 ? ` [DISCREPANCY AUDIT: Shortage -${totalShortage}m, Excess +${totalExcess}m recorded]` : ''),
      verifiedItems,
      discrepancies,
      managerPin.trim()
    );

    if (!res.success) {
      setActionError(res.error || 'Transfer receipt confirmation failed.');
      setTimeout(() => setActionError(null), 7000);
      return;
    }

    const stnNum = managerConfirmStn.stnNumber || managerConfirmStn.transferNumber;
    const destName = managerConfirmStn.destinationLocationName || managerConfirmStn.toLocationName;
    setManagerConfirmStn(null);
    setActionSuccess(
      discrepancies.length > 0
        ? `⚠️ Destination Manager Sign-Off Complete with Discrepancy! Variance logged (${totalShortage > 0 ? `-${totalShortage}m shortage` : ''} ${totalExcess > 0 ? `+${totalExcess}m excess` : ''}) for STN ${stnNum}. Stocks updated in ${destName}.`
        : `✅ Destination Manager Sign-Off Complete! All ${managerConfirmStn.totalMeters}m verified. Stock transferred to ${destName} for STN ${stnNum}.`
    );
    setTimeout(() => setActionSuccess(null), 7000);
  };

  // Summary Metrics
  const totalTransfers = stockTransferNotes.length;
  const activeTransfers = stockTransferNotes.filter(
    (s) => s.status !== 'confirmed_received' && s.status !== 'received' && s.status !== 'cancelled'
  );
  const inTransitMeters = activeTransfers.reduce((s, t) => s + (t.totalMeters || 0), 0);
  const awaitingManagerConfirmation = stockTransferNotes.filter(
    (s) => s.status === 'handing_over' || s.status === 'on_the_way'
  ).length;

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-xs">
        <div>
          <div className="flex items-center gap-2 text-indigo-600 font-bold text-xs tracking-wider uppercase">
            <Truck className="w-4 h-4" />
            <span>Multi-Branch Logistics & Stock Tracking</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 mt-1">
            Inter-Branch Stock Transfers (STN)
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Full lifecycle tracking: Packed → Loaded → On the Way → Handing Over → <strong>Destination Branch Manager Confirmation</strong> (Stocks only transfer upon manager sign-off).
          </p>
        </div>

        {canCreateStn && (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              onClick={() => setIsNewTransferOpen(true)}
              className="flex items-center justify-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold text-sm transition-all shadow-sm w-full sm:w-auto min-h-[44px]"
            >
              <Plus className="w-4 h-4" />
              <span>Create Transfer Dispatch</span>
            </button>
          </div>
        )}
      </div>

      {actionSuccess && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-3 text-emerald-800 text-sm animate-fade-in shadow-xs">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          <span className="font-medium">{actionSuccess}</span>
        </div>
      )}

      {actionError && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-3 text-rose-800 text-sm animate-fade-in shadow-xs">
          <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
          <span className="font-medium">{actionError}</span>
        </div>
      )}

      {/* Logistics Overview Metrics Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Active Logistics</div>
          <div className="text-2xl font-black text-indigo-600 mt-1">{activeTransfers.length}</div>
          <div className="text-[11px] text-slate-400 mt-1">Consignments in motion</div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">In-Transit Ledger Stock</div>
          <div className="text-2xl font-black text-amber-600 mt-1 font-mono">
            {Math.max(
              inTransitMeters || 0,
              (stockBalances || []).reduce((s, b) => s + Number(b.inTransitQty || 0), 0)
            ).toFixed(1)} m
          </div>
          <div className="text-[11px] text-slate-400 mt-1">Held in In-Transit Warehouse (not sellable)</div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Awaiting Manager Sign-off</div>
          <div className="text-2xl font-black text-rose-600 mt-1">{awaitingManagerConfirmation}</div>
          <div className="text-[11px] text-slate-400 mt-1">At destination dock</div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Completed Transfers</div>
          <div className="text-2xl font-black text-emerald-600 mt-1">
            {stockTransferNotes.filter((s) => s.status === 'confirmed_received' || s.status === 'received').length}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">Stocks officially transferred</div>
        </div>
      </div>

      {/* Search and Filters */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col md:flex-row gap-3 justify-between items-stretch md:items-center">
        <div className="relative w-full md:w-96">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search by STN #, branch, vehicle, or driver..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-hidden focus:ring-2 focus:ring-indigo-500 bg-white"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0 scrollbar-none">
          {[
            { id: 'all', label: 'All Transfers' },
            { id: 'active', label: 'Active Pipeline' },
            { id: 'packed', label: '1. Packed' },
            { id: 'loaded_to_vehicle', label: '2. Loaded' },
            { id: 'on_the_way', label: '3. On the Way' },
            { id: 'handing_over', label: '4. Handing Over' },
            { id: 'completed', label: '5. Confirmed' },
          ].map((f) => (
            <button
              key={f.id}
              onClick={() => setFilterStatus(f.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all shrink-0 min-h-[36px] ${
                filterStatus === f.id
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Transfers Cards (Mobile & Tablet) + Table (Desktop) */}
      <div className="space-y-4">
        {filteredTransfers.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-400">
            <Truck className="w-12 h-12 mx-auto mb-3 text-slate-300 stroke-[1.5]" />
            <h3 className="text-base font-bold text-slate-700">No stock transfers found</h3>
            <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
              Create a stock transfer dispatch to move fabric bolts between branches with multi-stage logistics tracking.
            </p>
          </div>
        ) : (
          filteredTransfers.map((stn) => {
            const currentStageIdx = getStageIndex(stn.status);
            const isConfirmed = stn.status === 'confirmed_received' || stn.status === 'received';
            const fromName = stn.sourceLocationName || stn.fromLocationName || 'Origin Branch';
            const toName = stn.destinationLocationName || stn.toLocationName || 'Destination Branch';
            const stnCode = stn.stnNumber || stn.transferNumber || stn.id;

            return (
              <div
                key={stn.id}
                className="bg-white rounded-2xl border border-slate-200 shadow-xs hover:border-indigo-300 transition-all overflow-hidden"
              >
                {/* Top Card Header */}
                <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/60">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-center shrink-0">
                      <Truck className="w-5 h-5 text-indigo-600" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-sm text-indigo-700">{stnCode}</span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider ${
                            isConfirmed
                              ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                              : stn.status === 'handing_over'
                              ? 'bg-purple-100 text-purple-800 border border-purple-200'
                              : 'bg-amber-100 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {isConfirmed
                            ? 'Stock Transferred'
                            : stn.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                        <Calendar className="w-3.5 h-3.5 text-slate-400" />
                        <span>Dispatch: {stn.dispatchDate || stn.date || 'N/A'}</span>
                        {stn.driverOrCourierName && (
                          <>
                            <span className="text-slate-300">•</span>
                            <span className="text-slate-600 font-medium">Driver: {stn.driverOrCourierName}</span>
                          </>
                        )}
                        {stn.vehicleNumber && (
                          <>
                            <span className="text-slate-300">•</span>
                            <span className="font-mono text-slate-600 bg-slate-200/70 px-1 rounded text-[10px]">
                              {stn.vehicleNumber}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Route Pill */}
                  <div className="flex items-center gap-2 text-xs bg-white px-3 py-1.5 rounded-xl border border-slate-200 self-start sm:self-center">
                    <span className="font-medium text-slate-700">{fromName}</span>
                    <ArrowRight className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                    <span className="font-bold text-indigo-700">{toName}</span>
                  </div>
                </div>

                {/* 5-Stage Logistics Progress Tracker */}
                <div className="p-4 sm:p-5 border-b border-slate-100 bg-white">
                  <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-2.5 flex items-center justify-between">
                    <span>Logistics Pipeline Progression</span>
                    <span className="text-slate-400 font-normal">
                      {isConfirmed ? 'All 5 Stages Complete' : `Stage ${currentStageIdx + 1} of 5 Active`}
                    </span>
                  </div>

                  {/* Progress Line */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {STAGES.map((stg, sIdx) => {
                      const Icon = stg.icon;
                      const isPast = currentStageIdx > sIdx;
                      const isCurrent = currentStageIdx === sIdx;
                      const isFuture = currentStageIdx < sIdx;

                      return (
                        <div
                          key={stg.key}
                          className={`p-2.5 rounded-xl border text-xs flex items-center gap-2 transition-all ${
                            isPast
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              : isCurrent
                              ? 'bg-indigo-50 border-indigo-300 text-indigo-900 shadow-xs ring-1 ring-indigo-200'
                              : 'bg-slate-50 border-slate-200 text-slate-400 opacity-60'
                          }`}
                        >
                          <div
                            className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 text-xs font-bold ${
                              isPast
                                ? 'bg-emerald-600 text-white'
                                : isCurrent
                                ? 'bg-indigo-600 text-white'
                                : 'bg-slate-200 text-slate-500'
                            }`}
                          >
                            {isPast ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : sIdx + 1}
                          </div>
                          <div className="truncate">
                            <div className="font-bold truncate text-[11px]">{stg.shortLabel}</div>
                            <div className="text-[10px] text-slate-400 truncate">
                              {isPast ? 'Completed' : isCurrent ? 'Active Now' : 'Pending'}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Manager Confirmation Status Banner */}
                  {isConfirmed ? (
                    <div className="mt-3 p-3 bg-emerald-50/80 border border-emerald-200 rounded-xl flex items-start gap-2.5 text-xs text-emerald-900">
                      <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <div className="flex-1">
                        <div className="flex items-center justify-between flex-wrap gap-2">
                          <div>
                            <span className="font-bold">Destination Manager Sign-off Confirmed:</span>{' '}
                            <span>Signed by <strong>{stn.destinationManagerName || stn.receivedBy || 'Branch Manager'}</strong> on {stn.destinationConfirmedDate || stn.receivedDate}.</span>
                          </div>
                          {stn.hasDiscrepancy && (
                            <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-bold border border-rose-200">
                              ⚠️ Variance Logged: {stn.totalVarianceMeters && stn.totalVarianceMeters < 0 ? `${stn.totalVarianceMeters.toFixed(1)}m Shortage` : `${stn.totalVarianceMeters?.toFixed(1)}m Variance`}
                            </span>
                          )}
                        </div>
                        {stn.destinationInspectionNotes && (
                          <div className="italic text-[11px] text-emerald-700 mt-0.5">
                            "{stn.destinationInspectionNotes}"
                          </div>
                        )}
                        {stn.discrepancies && stn.discrepancies.length > 0 && (
                          <div className="mt-2 pt-2 border-t border-emerald-200/60 text-[11px] space-y-1">
                            <span className="font-bold text-slate-800 block">Variance Audit Log:</span>
                            {stn.discrepancies.map((d, dIdx) => (
                              <div key={dIdx} className="flex items-center gap-2 text-slate-700">
                                <span className="font-semibold">{d.fabricName}:</span>
                                <span>Dispatched {d.dispatchedMeters}m ➔ Received {d.receivedMeters}m</span>
                                <span className={`font-bold px-1 rounded text-[10px] ${d.varianceMeters < 0 ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'}`}>
                                  {d.varianceMeters < 0 ? `${d.varianceMeters}m (${d.condition})` : `+${d.varianceMeters}m (${d.condition})`}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                        <div className="text-[10px] font-semibold text-emerald-700 mt-1.5">
                          ✓ Inventory transferred: Source branch stock was deducted and Destination branch stock was credited.
                        </div>
                      </div>
                    </div>
                  ) : stn.inTransitDispatched || stn.status === 'on_the_way' || stn.status === 'loaded_to_vehicle' || stn.status === 'handing_over' ? (
                    <div className="mt-3 p-2.5 bg-amber-50/80 border border-amber-300 rounded-xl flex items-center justify-between gap-2 text-xs text-amber-900">
                      <div className="flex items-center gap-2">
                        <Truck className="w-4 h-4 text-amber-700 shrink-0" />
                        <span>
                          <strong>In-Transit Ledger Active:</strong> Dispatched stock has been deducted from {fromName} Available stock and isolated in the In-Transit warehouse until {toName} Manager sign-off.
                        </span>
                      </div>
                      <span className="px-2 py-0.5 rounded bg-amber-200/80 text-amber-950 font-mono font-bold text-[10px] shrink-0">
                        IN TRANSIT
                      </span>
                    </div>
                  ) : (
                    <div className="mt-3 p-2.5 bg-slate-50 border border-slate-200 rounded-xl flex items-center gap-2 text-xs text-slate-700">
                      <Info className="w-4 h-4 text-slate-500 shrink-0" />
                      <span>
                        <strong>Packed Staging:</strong> Ready for dispatch. Advancing to Loaded / On the Way transfers quantities out of origin Available stock into In Transit.
                      </span>
                    </div>
                  )}
                </div>

                {/* Items Summary & Action Bar */}
                <div className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  {/* Fabric Item Pills */}
                  <div className="flex-1">
                    <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">
                      Consignment Contents ({stn.items.length} Lines, {stn.totalRolls || stn.items.length} Rolls, {(stn.totalMeters || 0).toFixed(1)} Meters)
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {stn.items.map((it, i) => (
                        <div
                          key={i}
                          className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 flex items-center gap-2 font-mono"
                        >
                          <span className="font-bold text-slate-900 font-sans">{it.fabricName}</span>
                          <span className="text-slate-400">({it.fabricCode})</span>
                          <span className="bg-indigo-50 text-indigo-700 font-bold px-1.5 py-0.2 rounded text-[11px]">
                            {it.metersTransferred ?? it.metersToTransfer}m
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Actions Area */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0 pt-2 lg:pt-0 border-t lg:border-t-0 border-slate-100">
                    {/* View Timeline / Audit */}
                    <button
                      onClick={() => setSelectedStnForTimeline(stn)}
                      className="px-3 py-2 border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-semibold flex items-center gap-1.5 min-h-[40px]"
                    >
                      <History className="w-3.5 h-3.5 text-slate-500" />
                      <span>Audit Trail</span>
                    </button>

                    {/* Print Gate Pass */}
                    {canPrintGatepass && (
                      <button
                        onClick={() => setSelectedStnForPrint(stn)}
                        className="px-3 py-2 border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-semibold flex items-center gap-1.5 min-h-[40px]"
                      >
                        <Printer className="w-3.5 h-3.5 text-slate-500" />
                        <span>Delivery Gate Pass</span>
                      </button>
                    )}

                    {/* Progressive Stage Actions */}
                    {!isConfirmed && (
                      <>
                        {stn.status === 'packed' && (
                          <button
                            onClick={() => openAdvanceStageModal(stn, 'loaded_to_vehicle')}
                            className="px-3 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-bold flex items-center gap-1.5 min-h-[40px]"
                          >
                            <Car className="w-3.5 h-3.5" />
                            <span>Mark Loaded to Vehicle</span>
                          </button>
                        )}

                        {stn.status === 'loaded_to_vehicle' && (
                          <button
                            onClick={() => openAdvanceStageModal(stn, 'on_the_way')}
                            className="px-3 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-bold flex items-center gap-1.5 min-h-[40px]"
                          >
                            <Navigation className="w-3.5 h-3.5" />
                            <span>Mark On the Way to Branch</span>
                          </button>
                        )}

                        {stn.status === 'on_the_way' && (
                          <button
                            onClick={() => openAdvanceStageModal(stn, 'handing_over')}
                            className="px-3 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-bold flex items-center gap-1.5 min-h-[40px]"
                          >
                            <Truck className="w-3.5 h-3.5" />
                            <span>Mark Handing Over at Branch</span>
                          </button>
                        )}

                        {/* Crucial Action: Destination Branch Manager Sign-off */}
                        <button
                          onClick={() => openManagerConfirmModal(stn)}
                          className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all min-h-[40px]"
                        >
                          <UserCheck className="w-4 h-4" />
                          <span>Destination Manager Sign-off</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* CREATE NEW TRANSFER MODAL */}
      {isNewTransferOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full p-5 sm:p-6 shadow-2xl border border-slate-100 space-y-4 max-h-[92vh] flex flex-col">
            <div className="flex items-center justify-between border-b pb-3 shrink-0">
              <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
                <Truck className="w-5 h-5 text-indigo-600" />
                <span>Create Stock Transfer Dispatch</span>
              </h3>
              <button
                onClick={() => setIsNewTransferOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="space-y-4 overflow-y-auto flex-1 pr-1">
              {transferFormError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-xs font-semibold text-rose-700 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{transferFormError}</span>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    From Origin Branch
                  </label>
                  <select
                    value={sourceLocationId}
                    onChange={(e) => setSourceLocationId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                    required
                  >
                    {locations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    To Destination Branch
                  </label>
                  <select
                    value={destinationLocationId}
                    onChange={(e) => setDestinationLocationId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                    required
                  >
                    {locations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Initial Stage Selector */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Initial Logistics Stage
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { key: 'packed', label: '1. Packed' },
                    { key: 'loaded_to_vehicle', label: '2. Loaded' },
                    { key: 'on_the_way', label: '3. On the Way' },
                    { key: 'handing_over', label: '4. Handing Over' },
                  ].map((stg) => (
                    <button
                      type="button"
                      key={stg.key}
                      onClick={() => setInitialStage(stg.key as StockTransferStatus)}
                      className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-all text-center ${
                        initialStage === stg.key
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {stg.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Logistics & Driver Details */}
              <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                <div className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Transport & Driver Details
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-500 uppercase mb-1">Driver Name</label>
                    <input
                      type="text"
                      value={driverName}
                      onChange={(e) => setDriverName(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
                      placeholder="e.g. Ramesh Kumar"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-500 uppercase mb-1">Driver Phone</label>
                    <input
                      type="text"
                      value={driverPhone}
                      onChange={(e) => setDriverPhone(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
                      placeholder="e.g. +91 9841023990"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-500 uppercase mb-1">Vehicle / Van #</label>
                    <input
                      type="text"
                      value={vehicleNumber}
                      onChange={(e) => setVehicleNumber(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white font-mono"
                      placeholder="e.g. KA-01-AB-1234"
                    />
                  </div>
                </div>
              </div>

              {/* Items List */}
              <div className="space-y-3 pt-1">
                <div className="flex justify-between items-center">
                  <label className="text-xs font-semibold text-slate-700 uppercase">Fabrics to Dispatch</label>
                  <button
                    type="button"
                    onClick={handleAddItem}
                    className="text-xs text-indigo-600 hover:text-indigo-800 font-bold"
                  >
                    + Add Fabric Line
                  </button>
                </div>

                {items.map((it, idx) => (
                  <div
                    key={idx}
                    className="p-3 bg-slate-50 rounded-xl border border-slate-200 grid grid-cols-12 gap-2 items-center"
                  >
                    <div className="col-span-6 sm:col-span-7">
                      <label className="block text-[10px] text-slate-500 uppercase">Fabric</label>
                      <select
                        value={it.fabricId}
                        onChange={(e) => {
                          const fab = fabrics.find((f) => f.id === e.target.value);
                          if (fab) {
                            setItems((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? {
                                      ...item,
                                      fabricId: fab.id,
                                      fabricName: fab.name,
                                      fabricCode: fab.code,
                                      unitCostPrice: fab.costPrice,
                                    }
                                  : item
                              )
                            );
                          }
                        }}
                        className="w-full px-2 py-1.5 border border-slate-300 rounded text-xs bg-white"
                      >
                        {fabrics.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name} ({f.code}) — Avail: {f.stockByLocation?.[sourceLocationId] || 0}m
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="col-span-3 sm:col-span-3">
                      <label className="block text-[10px] text-slate-500 uppercase">Meters</label>
                      <input
                        type="number"
                        step="0.5"
                        min="0.5"
                        value={it.metersTransferred}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value) || 0;
                          setItems((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, metersTransferred: val } : item))
                          );
                        }}
                        className="w-full px-2 py-1.5 border border-slate-300 rounded text-xs font-bold text-slate-900"
                      />
                    </div>

                    <div className="col-span-3 sm:col-span-2">
                      <label className="block text-[10px] text-slate-500 uppercase">Rolls</label>
                      <input
                        type="number"
                        min="1"
                        value={it.rollsTransferredCount || 1}
                        onChange={(e) => {
                          const val = parseInt(e.target.value, 10) || 1;
                          setItems((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, rollsTransferredCount: val } : item))
                          );
                        }}
                        className="w-full px-2 py-1.5 border border-slate-300 rounded text-xs"
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Dispatch Remarks</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  placeholder="e.g. Festival demand stock priority"
                />
              </div>

              <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl text-xs text-indigo-900">
                <span className="font-bold">Important Operational Rule:</span> Creating this dispatch registers the consignment into multi-stage tracking. Stock balances at the branches will <strong>only transfer</strong> once the destination branch manager inspects and signs off.
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t shrink-0">
                <button
                  type="button"
                  onClick={() => setIsNewTransferOpen(false)}
                  className="px-4 py-2.5 border rounded-xl text-sm text-slate-600 hover:bg-slate-50 min-h-[44px]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-bold shadow-xs min-h-[44px]"
                >
                  Generate STN & Begin Tracking
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* STAGE ADVANCE MODAL */}
      {stageAdvanceStn && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-100 space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-bold text-slate-900 text-base">
                Advance Logistics Stage: {stageAdvanceStn.targetStage.replace(/_/g, ' ').toUpperCase()}
              </h3>
              <button onClick={() => setStageAdvanceStn(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="text-xs text-slate-600">
              Transfer: <strong className="font-mono text-indigo-700">{stageAdvanceStn.stn.stnNumber || stageAdvanceStn.stn.transferNumber}</strong>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Driver Name</label>
                <input
                  type="text"
                  value={advanceDriverName}
                  onChange={(e) => setAdvanceDriverName(e.target.value)}
                  className="w-full px-3 py-2 border rounded-lg text-xs"
                  placeholder="Driver / Courier name"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Driver Contact Phone</label>
                <input
                  type="text"
                  value={advanceDriverPhone}
                  onChange={(e) => setAdvanceDriverPhone(e.target.value)}
                  className="w-full px-3 py-2 border rounded-lg text-xs"
                  placeholder="Phone number"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Vehicle / Reg #</label>
                <input
                  type="text"
                  value={advanceVehicleNumber}
                  onChange={(e) => setAdvanceVehicleNumber(e.target.value)}
                  className="w-full px-3 py-2 border rounded-lg text-xs font-mono"
                  placeholder="Vehicle registration number"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Stage Transition Notes</label>
                <textarea
                  rows={2}
                  value={stageNotes}
                  onChange={(e) => setStageNotes(e.target.value)}
                  className="w-full px-3 py-2 border rounded-lg text-xs"
                  placeholder="e.g. Loaded onto delivery van, departing showroom bay"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t">
              <button
                onClick={() => setStageAdvanceStn(null)}
                className="px-4 py-2 border rounded-lg text-xs text-slate-600 hover:bg-slate-50 min-h-[40px]"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmAdvanceStage}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold shadow-xs min-h-[40px]"
              >
                Confirm Stage Transition
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DESTINATION BRANCH MANAGER CONFIRMATION MODAL */}
      {managerConfirmStn && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full p-5 sm:p-6 shadow-2xl border border-slate-100 space-y-4 max-h-[92vh] flex flex-col">
            <div className="flex items-center justify-between border-b pb-3 shrink-0">
              <div className="flex items-center gap-2 text-emerald-700">
                <ShieldCheck className="w-5 h-5 text-emerald-600" />
                <h3 className="font-black text-slate-900 text-base sm:text-lg">
                  Destination Branch Manager Confirmation
                </h3>
              </div>
              <button onClick={() => setManagerConfirmStn(null)} className="text-slate-400 hover:text-slate-600 p-1">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto flex-1 space-y-4 pr-1">
              <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl space-y-2 text-xs text-emerald-950">
                <div className="font-bold flex items-center gap-1.5 text-emerald-900">
                  <UserCheck className="w-4 h-4 text-emerald-600" />
                  <span>Mandatory Stock Transfer Authorization</span>
                </div>
                <p>
                  As the Destination Branch Manager, your physical verification confirms that the dispatched rolls have arrived in good order. <strong>Upon clicking confirm, the stock will officially transfer</strong>: deducting from origin branch inventory and adding to this destination branch.
                </p>
                <div className="flex justify-between border-t border-emerald-200/60 pt-2 font-mono text-[11px]">
                  <span>STN: <strong>{managerConfirmStn.stnNumber || managerConfirmStn.transferNumber}</strong></span>
                  <span>From: <strong>{managerConfirmStn.sourceLocationName || managerConfirmStn.fromLocationName}</strong></span>
                  <span>To: <strong>{managerConfirmStn.destinationLocationName || managerConfirmStn.toLocationName}</strong></span>
                </div>
              </div>

              {/* Destination Manager Signature / Name & PIN Input */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-1">
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Manager Name *
                  </label>
                  <input
                    type="text"
                    value={managerName}
                    onChange={(e) => setManagerName(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white font-medium"
                    placeholder="e.g. Branch Manager"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1 flex items-center gap-1">
                    <Lock className="w-3 h-3 text-emerald-600" />
                    <span>Manager PIN *</span>
                  </label>
                  <input
                    type="password"
                    maxLength={6}
                    value={managerPin}
                    onChange={(e) => setManagerPin(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-mono tracking-widest bg-white"
                    placeholder="••••"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Receipt Date
                  </label>
                  <input
                    type="text"
                    value={new Date().toISOString().replace('T', ' ').slice(0, 19)}
                    readOnly
                    className="w-full px-3 py-2 border border-slate-200 bg-slate-50 rounded-lg text-xs font-mono text-slate-500"
                  />
                </div>
              </div>

              {/* Quick Barcode Scanner Search */}
              <div className="relative">
                <Barcode className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Scan Roll Barcode / Type SKU to auto-verify bolt..."
                  value={barcodeScanQuery}
                  onChange={(e) => {
                    const query = e.target.value;
                    setBarcodeScanQuery(query);
                    if (!query.trim()) return;
                    const matched = managerConfirmStn.items.find(
                      (it) =>
                        it.fabricCode.toLowerCase() === query.trim().toLowerCase() ||
                        it.fabricId === query.trim() ||
                        it.rollId === query.trim()
                    );
                    if (matched) {
                      const disp = matched.metersTransferred ?? matched.metersToTransfer ?? 0;
                      setItemReceivedMeters((prev) => ({ ...prev, [matched.fabricId]: disp }));
                      setItemConditions((prev) => ({ ...prev, [matched.fabricId]: 'good' }));
                    }
                  }}
                  className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-xs font-mono focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
                />
              </div>

              {/* Physical Fabric Inspection Checklist */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1.5 flex items-center justify-between">
                  <span>Physical Goods Inspection Checklist ({managerConfirmStn.items.length} Lines, {(managerConfirmStn.totalMeters || 0).toFixed(1)}m)</span>
                  <span className="text-[10px] text-slate-400 font-normal">Check meters received & condition</span>
                </label>
                <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden text-xs">
                  {managerConfirmStn.items.map((it) => {
                    const dispatched = it.metersTransferred ?? it.metersToTransfer ?? 0;
                    const received = itemReceivedMeters[it.fabricId] !== undefined ? itemReceivedMeters[it.fabricId] : dispatched;
                    const diff = Number((received - dispatched).toFixed(2));

                    return (
                      <div key={it.fabricId} className="p-3 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/50">
                        <div>
                          <div className="font-bold text-slate-900">{it.fabricName}</div>
                          <div className="text-[11px] text-slate-400 font-mono">
                            Code: {it.fabricCode} | Dispatched: <strong className="text-slate-700">{dispatched}m</strong>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 self-end sm:self-auto flex-wrap">
                          <div className="flex items-center gap-1">
                            <span className="text-[10px] text-slate-500 font-semibold uppercase">Received:</span>
                            <input
                              type="number"
                              step="any"
                              min="0"
                              value={received}
                              onChange={(e) => {
                                const val = parseFloat(e.target.value) || 0;
                                setItemReceivedMeters((prev) => ({ ...prev, [it.fabricId]: val }));
                                if (val < dispatched) {
                                  setItemConditions((prev) => ({ ...prev, [it.fabricId]: 'shortage' }));
                                } else if (val > dispatched) {
                                  setItemConditions((prev) => ({ ...prev, [it.fabricId]: 'excess' }));
                                } else {
                                  setItemConditions((prev) => ({ ...prev, [it.fabricId]: 'good' }));
                                }
                              }}
                              className="w-20 px-2 py-1 border border-slate-300 rounded font-mono font-bold text-xs text-indigo-700 focus:outline-hidden focus:ring-1 focus:ring-indigo-500"
                            />
                            <span className="text-xs text-slate-500 font-mono">m</span>
                          </div>

                          {diff < 0 && (
                            <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-rose-100 text-rose-800">
                              {diff}m Shortage
                            </span>
                          )}
                          {diff > 0 && (
                            <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                              +{diff}m Excess
                            </span>
                          )}

                          <select
                            value={itemConditions[it.fabricId] || (diff < 0 ? 'shortage' : diff > 0 ? 'excess' : 'good')}
                            onChange={(e) =>
                              setItemConditions((prev) => ({
                                ...prev,
                                [it.fabricId]: e.target.value as 'good' | 'damaged' | 'shortage' | 'excess',
                              }))
                            }
                            className={`px-2 py-1 border border-slate-300 rounded text-xs font-bold ${
                              itemConditions[it.fabricId] === 'shortage'
                                ? 'bg-amber-50 text-amber-800 border-amber-300'
                                : itemConditions[it.fabricId] === 'damaged'
                                ? 'bg-rose-50 text-rose-800 border-rose-300'
                                : itemConditions[it.fabricId] === 'excess'
                                ? 'bg-indigo-50 text-indigo-800 border-indigo-300'
                                : 'bg-emerald-50 text-emerald-800 border-emerald-300'
                            }`}
                          >
                            <option value="good">✓ Verified Good</option>
                            <option value="shortage">⚠️ In-Transit Shortage</option>
                            <option value="damaged">❌ Damaged Bolt</option>
                            <option value="excess">➕ Excess Received</option>
                          </select>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Discrepancy & Variance Live Calculation Box */}
              {(() => {
                let netShortage = 0;
                let netExcess = 0;
                managerConfirmStn.items.forEach((it) => {
                  const disp = it.metersTransferred ?? it.metersToTransfer ?? 0;
                  const rec = itemReceivedMeters[it.fabricId] !== undefined ? itemReceivedMeters[it.fabricId] : disp;
                  const diff = rec - disp;
                  if (diff < 0) netShortage += Math.abs(diff);
                  if (diff > 0) netExcess += diff;
                });

                if (netShortage === 0 && netExcess === 0) {
                  return (
                    <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span><strong>100% Stock Match:</strong> Dispatched and received meterages match perfectly.</span>
                    </div>
                  );
                }

                return (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 space-y-1">
                    <div className="font-bold flex items-center gap-1.5 text-amber-800">
                      <AlertTriangle className="w-4 h-4 text-amber-600" />
                      <span>Discrepancy Audit Flagged</span>
                    </div>
                    <div className="text-[11px] text-amber-800">
                      {netShortage > 0 && <span>Total Transit Shortage: <strong>-{netShortage.toFixed(2)}m</strong>. </span>}
                      {netExcess > 0 && <span>Total Excess: <strong>+{netExcess.toFixed(2)}m</strong>. </span>}
                      <span>A formal variance adjustment will be added to the audit trail upon sign-off.</span>
                    </div>
                  </div>
                );
              })()}

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Manager Inspection Notes / Observations
                </label>
                <textarea
                  rows={2}
                  value={managerNotes}
                  onChange={(e) => setManagerNotes(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs"
                  placeholder="e.g. All bolts measured on inspection table, pristine condition, tags applied."
                />
              </div>
            </div>

            {actionError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 font-semibold">
                {actionError}
              </div>
            )}

            <div className="flex flex-col sm:flex-row justify-end gap-2 pt-3 border-t shrink-0">
              <button
                type="button"
                onClick={() => setManagerConfirmStn(null)}
                className="px-4 py-2.5 border rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-50 min-h-[44px]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleExecuteManagerConfirmation}
                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-md flex items-center justify-center gap-2 min-h-[44px]"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Confirm Receipt & Transfer Stock</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* AUDIT TRAIL & LOGISTICS TIMELINE MODAL */}
      {selectedStnForTimeline && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 sm:p-6 shadow-2xl border border-slate-100 space-y-4 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between border-b pb-3 shrink-0">
              <div className="flex items-center gap-2">
                <History className="w-5 h-5 text-indigo-600" />
                <h3 className="font-bold text-slate-900 text-base">
                  Logistics Audit Trail ({selectedStnForTimeline.stnNumber || selectedStnForTimeline.transferNumber})
                </h3>
              </div>
              <button onClick={() => setSelectedStnForTimeline(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto flex-1 space-y-3 pr-1 text-xs">
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                <div className="flex justify-between font-bold text-slate-800">
                  <span>{selectedStnForTimeline.sourceLocationName || selectedStnForTimeline.fromLocationName}</span>
                  <ArrowRight className="w-4 h-4 text-indigo-500" />
                  <span>{selectedStnForTimeline.destinationLocationName || selectedStnForTimeline.toLocationName}</span>
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Total Volume: <strong>{(selectedStnForTimeline.totalMeters || 0).toFixed(2)} m</strong> across {selectedStnForTimeline.items.length} fabric line items.
                </div>
              </div>

              {/* Timeline Events */}
              <div className="relative pl-6 space-y-4 before:absolute before:left-2 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200">
                {(selectedStnForTimeline.timeline && selectedStnForTimeline.timeline.length > 0
                  ? selectedStnForTimeline.timeline
                  : [
                      {
                        id: 'def_1',
                        stage: selectedStnForTimeline.status,
                        timestamp: selectedStnForTimeline.dispatchDate || selectedStnForTimeline.date || 'N/A',
                        performedBy: selectedStnForTimeline.dispatchedByStaffName || 'Logistics Team',
                        notes: selectedStnForTimeline.notes || 'Consignment logged',
                      },
                    ]
                ).map((evt, idx) => (
                  <div key={evt.id || idx} className="relative">
                    <div className="absolute -left-6 top-0.5 w-4 h-4 rounded-full bg-indigo-600 border-2 border-white ring-2 ring-indigo-100 flex items-center justify-center text-[8px] text-white font-bold">
                      {idx + 1}
                    </div>
                    <div className="bg-slate-50 border border-slate-200 p-3 rounded-xl">
                      <div className="flex justify-between font-bold text-slate-900 text-xs">
                        <span className="capitalize">{evt.stage.replace(/_/g, ' ')}</span>
                        <span className="font-mono text-[10px] text-slate-400 font-normal">{evt.timestamp}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Action by: <strong>{evt.performedBy}</strong>
                        {evt.vehicleNumber && ` • Vehicle: ${evt.vehicleNumber}`}
                        {evt.driverName && ` • Driver: ${evt.driverName}`}
                      </div>
                      {evt.notes && (
                        <div className="text-[11px] text-slate-600 italic mt-1 bg-white p-2 rounded border border-slate-200/60">
                          "{evt.notes}"
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t">
              <button
                onClick={() => setSelectedStnForTimeline(null)}
                className="px-4 py-2 border rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-50 min-h-[40px]"
              >
                Close Audit
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PRINTABLE STN DELIVERY GATE PASS */}
      {selectedStnForPrint && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 sm:p-6 shadow-2xl border border-slate-100 space-y-4 max-h-[92vh] flex flex-col">
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="font-bold text-slate-900 text-sm">Delivery Note Gate Pass</h3>
              <button onClick={() => setSelectedStnForPrint(null)} className="text-slate-400 hover:text-slate-600 p-1">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 border-2 border-slate-800 rounded-xl bg-slate-50 space-y-2.5 text-xs overflow-y-auto flex-1 font-sans">
              <div className="text-center font-extrabold text-base text-slate-900">{storeSettings.businessName || storeSettings.posHeading || 'Store'}</div>
              <div className="text-center font-bold text-indigo-700 uppercase tracking-widest text-[11px]">
                INTER-BRANCH STOCK TRANSFER DELIVERY NOTE
              </div>
              <div className="text-center font-mono text-xs text-slate-600">
                {selectedStnForPrint.stnNumber || selectedStnForPrint.transferNumber}
              </div>

              <div className="flex justify-between border-t border-slate-300 pt-2 text-[11px]">
                <span>Origin: <strong>{selectedStnForPrint.sourceLocationName || selectedStnForPrint.fromLocationName}</strong></span>
                <span>Destination: <strong>{selectedStnForPrint.destinationLocationName || selectedStnForPrint.toLocationName}</strong></span>
              </div>
              <div className="flex justify-between text-[11px]">
                <span>Dispatch Date: <strong>{selectedStnForPrint.dispatchDate || selectedStnForPrint.date}</strong></span>
                <span>Vehicle #: <strong>{selectedStnForPrint.vehicleNumber || 'N/A'}</strong></span>
              </div>
              <div className="flex justify-between text-[11px]">
                <span>Driver: <strong>{selectedStnForPrint.driverOrCourierName || 'Direct Delivery'}</strong></span>
                <span>Contact: <strong>{selectedStnForPrint.driverPhone || 'N/A'}</strong></span>
              </div>

              {/* Items Table */}
              <div className="pt-2 border-t border-slate-300 space-y-1">
                <div className="font-bold text-[11px] text-slate-700 uppercase mb-1">Dispatched Inventory Items</div>
                {selectedStnForPrint.items.map((it, i) => (
                  <div key={i} className="flex justify-between py-1 border-b border-slate-200">
                    <div>
                      <div className="font-semibold text-slate-800">{it.fabricName}</div>
                      <div className="text-[10px] text-slate-500 font-mono">Code: {it.fabricCode}</div>
                    </div>
                    <div className="text-right font-mono">
                      <div className="font-bold text-slate-900">
                        {it.metersTransferred ?? it.metersToTransfer} m
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {it.rollsTransferredCount || 1} roll(s)
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex justify-between border-t border-slate-300 pt-2 font-bold text-sm">
                <span>Total Dispatched Length:</span>
                <span className="text-indigo-700">{(selectedStnForPrint.totalMeters || 0).toFixed(2)} Meters</span>
              </div>

              {/* Sign-off Boxes */}
              <div className="pt-6 grid grid-cols-2 gap-4 text-[10px] text-slate-600 border-t border-slate-300">
                <div className="space-y-4">
                  <div>Dispatched by: <strong>{selectedStnForPrint.dispatchedByStaffName || 'Dispatch Desk'}</strong></div>
                  <div>Dispatcher Signature: __________________</div>
                </div>
                <div className="space-y-4 border-l border-slate-200 pl-3">
                  <div>Destination Manager: <strong>{selectedStnForPrint.destinationManagerName || 'Pending Sign-off'}</strong></div>
                  <div>Receiver Signature: __________________</div>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t">
              <button
                onClick={() => setSelectedStnForPrint(null)}
                className="px-3.5 py-2 border rounded-xl text-xs text-slate-600 min-h-[40px]"
              >
                Close
              </button>
              <button
                onClick={() => {
                  const html = generateGatePassHtml(selectedStnForPrint, storeSettings, currentLocation);
                  requestPrintPreview({
                    html,
                    title: `GatePass_${selectedStnForPrint.stnNumber || 'STN'}`,
                    documentType: 'Inter-Branch Gate Pass',
                    paperSize: 'a4',
                  });
                }}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs min-h-[40px] cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Gate Pass</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
