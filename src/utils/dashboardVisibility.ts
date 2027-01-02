import { DashboardVisibilitySettings } from '../types';

export type DashboardSettingGroupId =
  | 'executive'
  | 'operations'
  | 'kpis'
  | 'cheques';

export interface DashboardToggleDef {
  key: keyof Omit<DashboardVisibilitySettings, 'defaultViewMode'>;
  group: DashboardSettingGroupId;
  label: string;
  description: string;
  dependsOn?: keyof Omit<DashboardVisibilitySettings, 'defaultViewMode'>;
}

export const DEFAULT_DASHBOARD_VISIBILITY_SETTINGS: Required<DashboardVisibilitySettings> = {
  // Default landing view & switcher
  defaultViewMode: 'executive',
  showViewModeSwitcher: true,

  // Executive Intelligence View
  showExecutiveIntelligence: true,
  showIntelOverviewTab: true,
  showIntelProfitTab: true,
  showIntelTextileTab: true,
  showIntelBranchesTab: true,
  showIntelCashTab: true,
  showChequeWidgetOnExecutive: true,

  // Operations & Alerts View
  showWelcomeBanner: true,
  showQuickActions: true,
  showKpiCardsRow: true,
  showSalesKpi: true,
  showInventoryKpi: true,
  showOpsKpi: true,
  showTransfersKpi: true,
  showChequeWidgetOnOperations: true,
  showSecurityAlerts: true,
  showFloatAlerts: true,
  showOperationalAlertCenter: true,
  showRoleWorkspace: true,
  showWebsiteAnalytics: true,
  showModuleDirectory: true,

  // Cheque Manager Overview Widget Sub-Controls
  chequeShowDueToday: true,
  chequeShowNeedAttention: true,
  chequeShowActiveReminders: true,
  chequeShowInHand: true,
  chequeShowWithParties: true,
  chequeShowExpiringSoon: true,
  chequeShowQuickSummaryStrip: true,
  chequeShowQuickNavLinks: true,
};

export const DASHBOARD_SETTINGS_GROUPS: Array<{
  id: DashboardSettingGroupId;
  title: string;
  description: string;
}> = [
  {
    id: 'executive',
    title: 'Executive Intelligence View',
    description: 'Controls the switcher, analytical BI tabs, and cheque overview shown on the Executive dashboard.',
  },
  {
    id: 'operations',
    title: 'Operations & Alerts View',
    description: 'Controls banners, alert centers, role workspaces, storefront traffic, and the module directory.',
  },
  {
    id: 'kpis',
    title: 'Operations KPI Cards',
    description: 'Show or hide the top KPI cards row and each individual metric card.',
  },
  {
    id: 'cheques',
    title: 'Cheque Manager Overview Widget',
    description: 'Choose which live cheque cards, summary counters, and quick links appear inside the widget.',
  },
];

export const DASHBOARD_TOGGLE_DEFINITIONS: DashboardToggleDef[] = [
  // Executive Intelligence
  {
    key: 'showViewModeSwitcher',
    group: 'executive',
    label: 'Executive / Operations Switcher',
    description: 'Show the toggle bar at the top to switch between Executive Intelligence and Operations & Alerts.',
  },
  {
    key: 'showExecutiveIntelligence',
    group: 'executive',
    label: 'Executive Intelligence Analytics',
    description: 'Enable the Executive Intelligence BI view for eligible roles (admins, managers, accountants, auditors).',
  },
  {
    key: 'showIntelOverviewTab',
    group: 'executive',
    label: 'BI Tab: Overview',
    description: 'Retail vs Wholesale breakdown and sales trend charts.',
    dependsOn: 'showExecutiveIntelligence',
  },
  {
    key: 'showIntelProfitTab',
    group: 'executive',
    label: 'BI Tab: Profit & Products',
    description: 'Gross margin, COGS, and top product performance.',
    dependsOn: 'showExecutiveIntelligence',
  },
  {
    key: 'showIntelTextileTab',
    group: 'executive',
    label: 'BI Tab: Textile & Inventory',
    description: 'Roll velocity, bolt valuation, and weave/fabric analytics.',
    dependsOn: 'showExecutiveIntelligence',
  },
  {
    key: 'showIntelBranchesTab',
    group: 'executive',
    label: 'BI Tab: Branches & People',
    description: 'Cross-branch benchmarking and staff productivity.',
    dependsOn: 'showExecutiveIntelligence',
  },
  {
    key: 'showIntelCashTab',
    group: 'executive',
    label: 'BI Tab: Cash & Accounting',
    description: 'Cash flow, payment tenders, and GL accounting snapshot.',
    dependsOn: 'showExecutiveIntelligence',
  },
  {
    key: 'showChequeWidgetOnExecutive',
    group: 'executive',
    label: 'Cheque Overview on Executive View',
    description: 'Display the live Cheque Manager overview widget beneath Executive Intelligence.',
    dependsOn: 'showExecutiveIntelligence',
  },

  // Operations & Alerts
  {
    key: 'showWelcomeBanner',
    group: 'operations',
    label: 'Welcome & Role Status Banner',
    description: 'Show greeting header, role badge, branch scope, and active shift pill.',
  },
  {
    key: 'showQuickActions',
    group: 'operations',
    label: 'Quick Action Launch Buttons',
    description: 'Show shortcut buttons (Open POS, Inventory Rolls, Tailoring, Ledgers, Audit Logs).',
    dependsOn: 'showWelcomeBanner',
  },
  {
    key: 'showChequeWidgetOnOperations',
    group: 'operations',
    label: 'Cheque Overview on Operations View',
    description: 'Display the live Cheque Manager overview widget above the Operational Alert Center.',
  },
  {
    key: 'showSecurityAlerts',
    group: 'operations',
    label: 'Security & Pricing Integrity Alerts',
    description: 'Show false return and below-cost pricing anomaly alert panel.',
  },
  {
    key: 'showFloatAlerts',
    group: 'operations',
    label: 'Cash Drawer Float Audit Alerts',
    description: 'Show unresolved POS opening float discrepancy alerts.',
  },
  {
    key: 'showOperationalAlertCenter',
    group: 'operations',
    label: 'Operational Alert Center',
    description: 'Show stock, expiry, vendor due, customer Khata, and cheque maturity alert center.',
  },
  {
    key: 'showRoleWorkspace',
    group: 'operations',
    label: 'Role-Specific Workspace Panel',
    description: 'Show tailored station cards (Cashier invoices, Accountant desk, Tailor queue, Inventory replenishment).',
  },
  {
    key: 'showWebsiteAnalytics',
    group: 'operations',
    label: 'Online Storefront Traffic Widget',
    description: 'Show website visitor sessions, product views, and traffic analytics.',
  },
  {
    key: 'showModuleDirectory',
    group: 'operations',
    label: 'Operational Modules Directory Grid',
    description: 'Show the bottom grid of quick-access module cards permitted for the signed-in user.',
  },

  // KPI Cards
  {
    key: 'showKpiCardsRow',
    group: 'kpis',
    label: 'KPI Cards Row (Master Toggle)',
    description: 'Show or hide the entire top row of KPI summary cards on Operations & Alerts.',
  },
  {
    key: 'showSalesKpi',
    group: 'kpis',
    label: 'Sales / Workshop KPI Card',
    description: 'Today’s revenue (or workshop queue for tailors/cutters).',
    dependsOn: 'showKpiCardsRow',
  },
  {
    key: 'showInventoryKpi',
    group: 'kpis',
    label: 'Inventory & Low Stock KPI Card',
    description: 'Active SKUs, low-stock count, and stock alerts.',
    dependsOn: 'showKpiCardsRow',
  },
  {
    key: 'showOpsKpi',
    group: 'kpis',
    label: 'Tailoring / PO / Operations KPI Card',
    description: 'Open stitching orders, inward POs, and customer dues.',
    dependsOn: 'showKpiCardsRow',
  },
  {
    key: 'showTransfersKpi',
    group: 'kpis',
    label: 'Branch Transfers KPI Card',
    description: 'In-transit inter-branch stock transfers and pending receipts.',
    dependsOn: 'showKpiCardsRow',
  },

  // Cheque Manager Overview Widget
  {
    key: 'chequeShowDueToday',
    group: 'cheques',
    label: 'Card: Due Today',
    description: 'Open cheques maturing today with total amount.',
  },
  {
    key: 'chequeShowNeedAttention',
    group: 'cheques',
    label: 'Card: Need Attention',
    description: 'Cheques due/overdue, expiring soon, on hold, or with active alarms.',
  },
  {
    key: 'chequeShowActiveReminders',
    group: 'cheques',
    label: 'Card: Active Reminders',
    description: 'Count of active cheque alarms linking directly to Reminders.',
  },
  {
    key: 'chequeShowInHand',
    group: 'cheques',
    label: 'Card: In Hand',
    description: 'Received cheques physically in hand ready to deposit or pass on.',
  },
  {
    key: 'chequeShowWithParties',
    group: 'cheques',
    label: 'Card: With Parties',
    description: 'Third-party endorsed cheques currently handed over to suppliers/parties.',
  },
  {
    key: 'chequeShowExpiringSoon',
    group: 'cheques',
    label: 'Card: Expiring Soon / Expired',
    description: 'Open cheques nearing or past their validity window.',
  },
  {
    key: 'chequeShowQuickSummaryStrip',
    group: 'cheques',
    label: 'Bottom Summary Counters',
    description: 'Upcoming 7d, Upcoming 30d, Bounced, Received, and Issued quick filters.',
  },
  {
    key: 'chequeShowQuickNavLinks',
    group: 'cheques',
    label: 'Parties & Reports Shortcut Links',
    description: 'Show quick links to Cheque Parties Directory and Cheque Reports.',
  },
];

export function resolveDashboardVisibility(
  raw?: Partial<DashboardVisibilitySettings> | null
): Required<DashboardVisibilitySettings> {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_DASHBOARD_VISIBILITY_SETTINGS };
  }
  const resolved: Required<DashboardVisibilitySettings> = {
    ...DEFAULT_DASHBOARD_VISIBILITY_SETTINGS,
  };
  resolved.defaultViewMode = raw.defaultViewMode === 'operations' ? 'operations' : 'executive';
  for (const def of DASHBOARD_TOGGLE_DEFINITIONS) {
    if (typeof raw[def.key] === 'boolean') {
      resolved[def.key] = raw[def.key] as boolean;
    }
  }
  return resolved;
}

export function getAllDashboardToggleKeys(): Array<keyof Omit<DashboardVisibilitySettings, 'defaultViewMode'>> {
  return DASHBOARD_TOGGLE_DEFINITIONS.map((d) => d.key);
}
