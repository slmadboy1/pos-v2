import {
  FabricItem,
  GoodsReceivedNote,
  InwardPurchaseOrder,
  Supplier,
  SupplierPaymentReminder,
  SupplierTransaction,
  VendorReturn,
} from '../types';

export interface SupplierFormState {
  name: string;
  companyName: string;
  category: Supplier['category'];
  contactPerson: string;
  phone: string;
  email: string;
  city: string;
  address: string;
  taxNumber: string;
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  ifscOrBranch: string;
  paymentTermsDays: number;
  notes: string;
}

export function createEmptySupplierFormState(): SupplierFormState {
  return {
    name: '',
    companyName: '',
    category: 'Weaving Mill',
    contactPerson: '',
    phone: '',
    email: '',
    city: '',
    address: '',
    taxNumber: '',
    bankName: '',
    accountNumber: '',
    accountHolder: '',
    ifscOrBranch: '',
    paymentTermsDays: 30,
    notes: '',
  };
}

export function supplierToFormState(supplier: Supplier): SupplierFormState {
  return {
    name: supplier.name || '',
    companyName: supplier.companyName || supplier.name || '',
    category: supplier.category || 'Weaving Mill',
    contactPerson: supplier.contactPerson || '',
    phone: supplier.phone || '',
    email: supplier.email || '',
    city: supplier.city || '',
    address: supplier.address || '',
    taxNumber: supplier.taxNumber || '',
    bankName: supplier.bankDetails?.bankName || '',
    accountNumber: supplier.bankDetails?.accountNumber || '',
    accountHolder: supplier.bankDetails?.accountHolder || '',
    ifscOrBranch: supplier.bankDetails?.ifscOrBranch || '',
    paymentTermsDays:
      typeof supplier.paymentTermsDays === 'number' && Number.isFinite(supplier.paymentTermsDays)
        ? supplier.paymentTermsDays
        : 30,
    notes: supplier.notes || '',
  };
}

export function formStateToSupplierUpdates(
  form: SupplierFormState,
  fallbackName = 'Unnamed Vendor'
): Partial<Supplier> {
  const safeName = (form.name.trim() || fallbackName.trim() || 'Unnamed Vendor').slice(0, 150);
  const safeCompany = (form.companyName.trim() || safeName).slice(0, 150);
  const hasBankDetails = Boolean(
    form.bankName.trim() ||
      form.accountNumber.trim() ||
      form.accountHolder.trim() ||
      form.ifscOrBranch.trim()
  );

  const termsNum = Number(form.paymentTermsDays);
  const safeTerms = Number.isFinite(termsNum) && termsNum >= 0 ? Math.round(termsNum) : 0;

  return {
    name: safeName,
    companyName: safeCompany,
    category: form.category,
    contactPerson: form.contactPerson.trim(),
    phone: form.phone.trim(),
    email: form.email.trim(),
    city: form.city.trim(),
    address: form.address.trim(),
    taxNumber: form.taxNumber.trim(),
    bankDetails: hasBankDetails
      ? {
          bankName: form.bankName.trim(),
          accountNumber: form.accountNumber.trim(),
          accountHolder: form.accountHolder.trim() || safeName,
          ifscOrBranch: form.ifscOrBranch.trim(),
        }
      : undefined,
    paymentTermsDays: safeTerms,
    notes: form.notes.trim(),
  };
}

export function sanitizeUpdatedSupplier(
  existing: Supplier,
  updates: Partial<Supplier>
): Supplier {
  const merged: Supplier = {
    ...existing,
    ...updates,
  };

  const rawName = updates.name !== undefined ? String(updates.name) : String(existing.name || '');
  const cleanName = (rawName.trim() || existing.name || 'Vendor').slice(0, 150);

  const cleanCompany =
    updates.companyName !== undefined
      ? (String(updates.companyName).trim() || cleanName).slice(0, 150)
      : (merged.companyName || cleanName).slice(0, 150);

  const termsVal = Number(merged.paymentTermsDays);

  return {
    ...merged,
    id: existing.id,
    name: cleanName,
    companyName: cleanCompany,
    contactPerson: String(merged.contactPerson || '').trim(),
    phone: String(merged.phone || '').trim(),
    email: String(merged.email || '').trim(),
    city: String(merged.city || '').trim(),
    address: String(merged.address || '').trim(),
    taxNumber: merged.taxNumber ? String(merged.taxNumber).trim() : '',
    paymentTermsDays: Number.isFinite(termsVal) && termsVal >= 0 ? Math.round(termsVal) : 0,
    notes: merged.notes ? String(merged.notes).trim() : '',
    totalPurchases: Number.isFinite(Number(merged.totalPurchases)) ? Number(merged.totalPurchases) : 0,
    paidAmount: Number.isFinite(Number(merged.paidAmount)) ? Number(merged.paidAmount) : 0,
    outstandingPayable: Number.isFinite(Number(merged.outstandingPayable))
      ? Number(merged.outstandingPayable)
      : 0,
  };
}

export function propagateSupplierRename(params: {
  supplierId: string;
  oldName: string;
  newName: string;
  supplierTransactions: SupplierTransaction[];
  fabrics: FabricItem[];
  vendorReturns: VendorReturn[];
  inwardPurchaseOrders: InwardPurchaseOrder[];
  goodsReceivedNotes: GoodsReceivedNote[];
  supplierPaymentReminders: SupplierPaymentReminder[];
}): {
  supplierTransactions: SupplierTransaction[];
  changedTransactions: SupplierTransaction[];
  fabrics: FabricItem[];
  changedFabrics: FabricItem[];
  vendorReturns: VendorReturn[];
  inwardPurchaseOrders: InwardPurchaseOrder[];
  changedInwardPOs: InwardPurchaseOrder[];
  goodsReceivedNotes: GoodsReceivedNote[];
  changedGrns: GoodsReceivedNote[];
  supplierPaymentReminders: SupplierPaymentReminder[];
} {
  const { supplierId, newName } = params;
  const cleanNewName = newName.trim().slice(0, 150);

  const changedTransactions: SupplierTransaction[] = [];
  const nextTransactions = params.supplierTransactions.map((tx) => {
    if (tx.supplierId === supplierId && tx.supplierName !== cleanNewName) {
      const updated = { ...tx, supplierName: cleanNewName };
      changedTransactions.push(updated);
      return updated;
    }
    return tx;
  });

  const changedFabrics: FabricItem[] = [];
  const nextFabrics = params.fabrics.map((f) => {
    if (f.supplierId === supplierId && f.supplierName !== cleanNewName) {
      const updated = { ...f, supplierName: cleanNewName };
      changedFabrics.push(updated);
      return updated;
    }
    return f;
  });

  const nextVendorReturns = params.vendorReturns.map((r) =>
    r.supplierId === supplierId && r.supplierName !== cleanNewName
      ? { ...r, supplierName: cleanNewName }
      : r
  );

  const changedInwardPOs: InwardPurchaseOrder[] = [];
  const nextInwardPOs = params.inwardPurchaseOrders.map((po) => {
    if (po.supplierId === supplierId && po.supplierName !== cleanNewName) {
      const updated = { ...po, supplierName: cleanNewName };
      changedInwardPOs.push(updated);
      return updated;
    }
    return po;
  });

  const changedGrns: GoodsReceivedNote[] = [];
  const nextGrns = params.goodsReceivedNotes.map((g) => {
    if (g.supplierId === supplierId && g.supplierName !== cleanNewName) {
      const updated = { ...g, supplierName: cleanNewName };
      changedGrns.push(updated);
      return updated;
    }
    return g;
  });

  const nextReminders = params.supplierPaymentReminders.map((rem) =>
    rem.supplierId === supplierId && rem.supplierName !== cleanNewName
      ? { ...rem, supplierName: cleanNewName }
      : rem
  );

  return {
    supplierTransactions: nextTransactions,
    changedTransactions,
    fabrics: nextFabrics,
    changedFabrics,
    vendorReturns: nextVendorReturns,
    inwardPurchaseOrders: nextInwardPOs,
    changedInwardPOs,
    goodsReceivedNotes: nextGrns,
    changedGrns,
    supplierPaymentReminders: nextReminders,
  };
}
