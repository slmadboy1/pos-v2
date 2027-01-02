import { ActiveTab, UserRole, ModuleFeatureGroup, ModuleFeatureDefinition } from '../types';

export interface SettingsTabMeta {
  key: string;
  label: string;
  desc: string;
  category: 'Store & Branding' | 'POS & Operations' | 'Inventory & Hardware' | 'Security & Data';
}

export const SETTINGS_TAB_CATALOG: SettingsTabMeta[] = [
  { key: 'company', label: 'Store Profile & Tax ID', desc: 'Business name, address, phone, email, and GSTIN/Tax ID', category: 'Store & Branding' },
  { key: 'logos', label: 'Brand Logos & Identity', desc: 'Upload store logos for receipts, PDFs, and storefront', category: 'Store & Branding' },
  { key: 'web_customizer', label: 'Web Page Customizer', desc: 'Customize storefront banners, offers marquee, gallery, and footer', category: 'Store & Branding' },
  { key: 'branch_chat', label: 'Branch Live Chat Config', desc: 'Website-to-branch-cashier live chat routing & availability', category: 'Store & Branding' },
  { key: 'pos_terminals', label: 'POS Counters & Terminals', desc: 'Configure physical billing lanes, cashiers, and hardware IDs', category: 'POS & Operations' },
  { key: 'pos_rules', label: 'POS Terminal Rules', desc: 'Counter headings, announcements, negative stock, and return policy', category: 'POS & Operations' },
  { key: 'invoice', label: 'Invoicing & Receipt Paper', desc: 'Paper size, RV/Ledger sections, prefixes, and return vouchers', category: 'POS & Operations' },
  { key: 'receipt_fonts', label: 'Receipt Fonts & Layout', desc: 'Custom uploaded fonts and typography weights per receipt section', category: 'POS & Operations' },
  { key: 'loyalty', label: 'Customer Loyalty Program', desc: 'Points earning rate, redemption thresholds, and VIP tiers', category: 'POS & Operations' },
  { key: 'whatsapp', label: 'WhatsApp Automation', desc: 'Sender profile and auto-send rules for bills & dispatches', category: 'POS & Operations' },
  { key: 'feature_modules', label: 'Feature Modules & Toggles', desc: 'Show or hide navigation modules & operational sub-features system-wide', category: 'POS & Operations' },
  { key: 'dashboard_settings', label: 'Dashboard & Widgets', desc: 'Toggle which dashboard views, KPI cards, BI tabs, alerts, and cheque widget cards are shown', category: 'POS & Operations' },
  { key: 'locations', label: 'Branches & Showrooms', desc: 'Create showrooms, warehouses, and per-branch custom receipt overrides', category: 'Inventory & Hardware' },
  { key: 'inter_branch_clearing', label: 'Inter-Branch Clearing', desc: 'Cross-branch return settlements and mutual debt reconciliation', category: 'Inventory & Hardware' },
  { key: 'categories', label: 'Master Catalogs & Slabs', desc: 'Categories, fabric weaves, colors, units, and GST tax slabs', category: 'Inventory & Hardware' },
  { key: 'inventory_fields', label: 'Product Form Fields & Visibility', desc: 'Control default visibility of all 42 product manual-add fields & branch columns', category: 'Inventory & Hardware' },
  { key: 'bulk_images', label: 'Bulk Image Engine', desc: 'Filename-to-barcode matching rules and image compression setup', category: 'Inventory & Hardware' },
  { key: 'barcodes', label: 'Barcode Cipher & Labels', desc: 'Secret cost price cipher word, DPI, and label dimensions', category: 'Inventory & Hardware' },
  { key: 'printers', label: 'Hardware & ESC/POS Printers', desc: 'Receipt printers, barcode labelers, and cash drawer kick config', category: 'Inventory & Hardware' },
  { key: 'banks', label: 'Bank Accounts & OD', desc: 'Current, savings, and overdraft accounts for treasury tracking', category: 'Inventory & Hardware' },
  { key: 'access_control', label: 'Admin Controls & Roles (RBAC)', desc: 'Staff accounts, tab/action permissions, and dashboard visibility controls', category: 'Security & Data' },
  { key: 'dummy_admin', label: 'Dummy Admin / Audit Masking', desc: 'Configured audit volume masking & sandbox isolation controls', category: 'Security & Data' },
  { key: 'offline_storage', label: 'Offline Storage & Queue', desc: 'IndexedDB offline resilience, queued bills, and cache inspection', category: 'Security & Data' },
  { key: 'backup', label: 'System Backup & Reset', desc: 'Export/import full JSON snapshots or reset database collections', category: 'Security & Data' },
  { key: 'database_migration', label: 'Cloud & SQL Migration', desc: 'Firestore/MySQL provider routing, auto-sync interval, and SQL dumps', category: 'Security & Data' },
];

export const MODULE_FEATURE_GROUPS: ModuleFeatureGroup[] = [
  {
    moduleId: 'dashboard',
    moduleName: 'Dashboard & Executive Command Center',
    badge: 'bg-indigo-100 text-indigo-800 border-indigo-300',
    description: 'Control which KPI metrics, operational alerts, fraud/security alerts, and quick actions appear on each role dashboard',
    features: [
      { id: 'view_sales_kpi', key: 'dashboard:view_sales_kpi', label: 'View Sales & Revenue KPI Cards', description: 'Display today/month gross sales, average ticket size, and collection metrics', category: 'KPI Visibility', actionKind: 'view' },
      { id: 'view_inventory_kpi', key: 'dashboard:view_inventory_kpi', label: 'View Inventory & Valuation KPIs', description: 'Show stock quantities, low stock counts, and inventory value on dashboard', category: 'KPI Visibility', actionKind: 'view' },
      { id: 'view_ops_kpi', key: 'dashboard:view_ops_kpi', label: 'View Credit, PO & Tailoring KPIs', description: 'Display open tailoring jobs, pending GRNs, and customer receivables KPIs', category: 'KPI Visibility', actionKind: 'view' },
      { id: 'view_transfers_kpi', key: 'dashboard:view_transfers_kpi', label: 'View Inter-Branch Transfer KPIs', description: 'Display in-transit stock transfers and pending branch settlements', category: 'KPI Visibility', actionKind: 'view' },
      { id: 'alerts_stock', key: 'dashboard:alerts_stock', label: 'Low Stock & Fast-Moving Alerts', description: 'See fast-moving low stock & out-of-stock reorder alerts with click-to-origin navigation', category: 'Operational Alerts', actionKind: 'view' },
      { id: 'alerts_expiry', key: 'dashboard:alerts_expiry', label: 'Product Expiry & Shelf-Life Alerts', description: 'See expired and near-expiry product alerts based on configurable lookahead days', category: 'Operational Alerts', actionKind: 'view' },
      { id: 'alerts_vendors', key: 'dashboard:alerts_vendors', label: 'Vendor Payment & Recurring Alerts', description: 'See supplier bills due nearby, overdue payables, and recurring vendor reminders', category: 'Operational Alerts', actionKind: 'view' },
      { id: 'alerts_customers', key: 'dashboard:alerts_customers', label: 'Long-Due & Overdue Customer Alerts', description: 'See customer Khata aging dues and overdue receivable alerts', category: 'Operational Alerts', actionKind: 'view' },
      { id: 'alerts_cheques', key: 'dashboard:alerts_cheques', label: 'Upcoming Cheques (Issued & Received)', description: 'See maturity alerts for cheques issued to vendors and received from customers', category: 'Operational Alerts', actionKind: 'view' },
      { id: 'alerts_float', key: 'dashboard:alerts_float', label: 'Float & Cash Variance Alerts', description: 'See cashier drawer float discrepancies and unresolved day-closing alerts', category: 'Operational Alerts', actionKind: 'view' },
      { id: 'alerts_security', key: 'dashboard:alerts_security', label: 'Security & Fraud Alerts (False Returns / Below-Cost)', description: 'Receive critical alerts when staff attempt false returns or sell/price below cost', category: 'Security & Anomaly Alerts', actionKind: 'view' },
      { id: 'resolve_alerts', key: 'dashboard:resolve_alerts', label: 'Acknowledge & Resolve Alerts', description: 'Mark float discrepancy alerts or security anomaly alerts as reviewed/resolved', category: 'Security & Anomaly Alerts', actionKind: 'action' },
      { id: 'website_analytics', key: 'dashboard:website_analytics', label: 'View Online Storefront Traffic Widget', description: 'Show website visitor counter, active product showcase count, and traffic metrics', category: 'Widgets', actionKind: 'view' },
      { id: 'quick_actions', key: 'dashboard:quick_actions', label: 'Show Quick Action Launchpad', description: 'Display shortcut buttons on dashboard for fast module launching', category: 'Widgets', actionKind: 'view' },
      { id: 'recent_activity', key: 'dashboard:recent_activity', label: 'View Recent Transactions & Feed', description: 'Inspect recent bills, shift handovers, and recent activity feed on dashboard', category: 'Widgets', actionKind: 'view' },
      { id: 'role_workspace', key: 'dashboard:role_workspace', label: 'Show Role-Specific Workspace Grid', description: 'Display role-tailored operational tables (pending jobs, credit list, branch health)', category: 'Widgets', actionKind: 'view' },
    ],
  },
  {
    moduleId: 'pos',
    moduleName: 'POS Terminal & Cashier Billing',
    badge: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    description: 'Point-of-sale checkout, returns, return vouchers, payment modes, web offers, and receipt printing',
    features: [
      { id: 'billing', key: 'pos:billing', label: 'New Sale & Meter Cut Checkout', description: 'Scan fabric barcodes, enter quantities, calculate taxes, and complete retail sales', category: 'Billing & Checkout', actionKind: 'action' },
      { id: 'returns', key: 'pos:returns', label: 'Sales Returns, Exchanges & Vouchers', description: 'Process bill-linked or manual customer returns, exchanges, and issue Return Vouchers (RV)', category: 'Returns & Adjustments', actionKind: 'action' },
      { id: 'redeem_rv', key: 'pos:redeem_rv', label: 'Redeem Return Voucher Barcodes', description: 'Scan customer Return Voucher barcodes (same-branch or cross-branch) at checkout', category: 'Returns & Adjustments', actionKind: 'action' },
      { id: 'bill_tracking', key: 'pos:bill_tracking', label: 'Bill Tracking & Search History', description: 'Search historical bills by invoice/phone, inspect audit notes, and reprint receipts', category: 'Invoicing & Auditing', actionKind: 'view' },
      { id: 'discounts', key: 'pos:discounts', label: 'Line & Bill Discounts', description: 'Apply line-item percentage/flat discounts or extra bill-level discount', category: 'Pricing & Discounts', actionKind: 'action' },
      { id: 'price_override', key: 'pos:price_override', label: 'Price & Rate Overrides', description: 'Manually override unit rates or enter custom pricing per meter/piece at checkout', category: 'Pricing & Discounts', actionKind: 'action' },
      { id: 'void_bills', key: 'pos:void_bills', label: 'Void Cart & Cancel Bills', description: 'Cancel or void active customer carts or finalized sales receipts', category: 'Billing & Checkout', actionKind: 'action' },
      { id: 'hold_bills', key: 'pos:hold_bills', label: 'Hold & Recall Bills', description: 'Park ongoing customer carts on hold and recall them to the register later', category: 'Billing & Checkout', actionKind: 'action' },
      { id: 'split_payment', key: 'pos:split_payment', label: 'Split Tender Payments', description: 'Accept split tenders across Cash + Card + UPI + Bank + Credit simultaneously', category: 'Settlements', actionKind: 'action' },
      { id: 'credit_sale', key: 'pos:credit_sale', label: 'Customer Khata / Credit Billing', description: 'Charge sales to customer credit ledger without immediate cash settlement', category: 'Settlements', actionKind: 'action' },
      { id: 'loyalty_redeem', key: 'pos:loyalty_redeem', label: 'Loyalty Points Redemption', description: 'Redeem accumulated customer loyalty points on the final POS bill', category: 'Loyalty & Rewards', actionKind: 'action' },
      { id: 'whatsapp_receipt', key: 'pos:whatsapp_receipt', label: 'WhatsApp Digital E-Invoice', description: 'Send electronic invoice messages and receipt summaries via WhatsApp', category: 'Invoicing & Auditing', actionKind: 'action' },
      { id: 'cash_drawer', key: 'pos:cash_drawer', label: 'Open Cash Drawer', description: 'Trigger manual hardware drawer kick command from the billing counter', category: 'Hardware & Terminal', actionKind: 'action' },
      { id: 'web_offers', key: 'pos:web_offers', label: 'Manage Branch Web Offers & Notice', description: 'Publish branch-scoped storefront deals and announcement notices from POS', category: 'Web & Engagement', actionKind: 'action' },
      { id: 'branch_chat', key: 'pos:branch_chat', label: 'Answer Customer Web Chat', description: 'Respond to live website visitor inquiries routed to this branch terminal', category: 'Web & Engagement', actionKind: 'action' },
      { id: 'pos_tailoring_link', key: 'pos:pos_tailoring_link', label: 'Send Cart Fabric to Tailoring', description: 'Push purchased fabric measurements directly into a bespoke tailoring job order', category: 'Billing & Checkout', actionKind: 'action' },
    ],
  },
  {
    moduleId: 'inventory',
    moduleName: 'Fabric Inventory & Roll Catalog',
    badge: 'bg-blue-100 text-blue-800 border-blue-300',
    description: 'Master fabric catalog, multi-variant barcodes, stock levels, product dossier audit, bulk CSV/images, and valuations',
    features: [
      { id: 'view_catalog', key: 'inventory:view_catalog', label: 'View Stock Matrix & Filters', description: 'Browse catalog items, branch stock counts, and retail selling rates', category: 'Viewing', actionKind: 'view' },
      { id: 'view_product_audit', key: 'inventory:view_product_audit', label: 'View Product Lifecycle Dossier & Returnees', description: 'Inspect Came/Sold/Returned/Stock reconciliation, purchase bills, and who returned items', category: 'Viewing', actionKind: 'view' },
      { id: 'fraud_scan', key: 'inventory:fraud_scan', label: 'False Return & Fraud Scan', description: 'Run full-catalog scan for false returns, duplicate bill refunds, and arrival stock anomalies', category: 'Auditing', actionKind: 'action' },
      { id: 'add_rolls', key: 'inventory:add_rolls', label: 'Inward New Products / Rolls / Variants', description: 'Add single or multi-variant (color/size) products, supplier bills, and opening stock', category: 'Stock Management', actionKind: 'action' },
      { id: 'edit_pricing', key: 'inventory:edit_pricing', label: 'Edit Pricing & Tax Rates', description: 'Update retail, wholesale, cost price, and HSN tax rates on products', category: 'Catalog Management', actionKind: 'action' },
      { id: 'edit_stock', key: 'inventory:edit_stock', label: 'Stock & Wastage Adjustments', description: 'Perform inline stock edits, shrinkage deductions, and manual meter corrections', category: 'Stock Management', actionKind: 'action' },
      { id: 'view_cost', key: 'inventory:view_cost', label: 'View Purchase Cost Prices & Margins', description: 'Reveal mill purchase cost price, landed overseas cost, and profit margins', category: 'Financials & Valuation', actionKind: 'view' },
      { id: 'delete_rolls', key: 'inventory:delete_rolls', label: 'Permanent Product Deletion', description: 'Permanently delete fabric rolls or product lines from the database', category: 'Administration', actionKind: 'admin' },
      { id: 'export_inventory', key: 'inventory:export_inventory', label: 'Export Stock Sheets & Valuation Print', description: 'Download inventory CSV exports and print formatted branch stock sheets', category: 'Reports & Export', actionKind: 'action' },
      { id: 'bulk_csv', key: 'inventory:bulk_csv', label: 'Bulk CSV Import & Custom Templates', description: 'Download selectable-column CSV templates and bulk import products/transfers', category: 'Bulk Operations', actionKind: 'action' },
      { id: 'bulk_images', key: 'inventory:bulk_images', label: 'Bulk Image Auto-Matcher', description: 'Upload product photos in bulk with automatic SKU/barcode matching', category: 'Bulk Operations', actionKind: 'action' },
      { id: 'multi_pricing', key: 'inventory:multi_pricing', label: 'Same-Barcode Multi-Price / Multi-Variant', description: 'Enable same-barcode multi-price tiers and color/size variant sub-stocks', category: 'Catalog Management', actionKind: 'action' },
      { id: 'customize_form_fields', key: 'inventory:customize_form_fields', label: 'Toggle Manual Add Column Visibility', description: 'Show or hide allowed 42 product columns inside the Manual Add modal', category: 'Catalog Management', actionKind: 'action' },
      { id: 'overseas_pricing', key: 'inventory:overseas_pricing', label: 'Overseas Landed Cost Calculator', description: 'Configure foreign currency base cost, FX rate, duty %, and landed unit cost', category: 'Financials & Valuation', actionKind: 'action' },
      { id: 'unit_converter', key: 'inventory:unit_converter', label: 'Textile Unit Converter Utility', description: 'Use the meters/yards/inches/pieces calculation tool in inventory', category: 'Viewing', actionKind: 'view' },
    ],
  },
  {
    moduleId: 'barcodes',
    moduleName: 'Barcode Hang-Tags & Label Printing',
    badge: 'bg-purple-100 text-purple-800 border-purple-300',
    description: 'Industrial label printing for fabric bolts, variants, hang-tags, and secret cost ciphers',
    features: [
      { id: 'print_tags', key: 'barcodes:print_tags', label: 'Print Fabric Hang-Tags', description: 'Generate and print thermal barcode hang-tags for fabric rolls and variants', category: 'Printing', actionKind: 'action' },
      { id: 'batch_print', key: 'barcodes:batch_print', label: 'Batch Multi-Roll Printing', description: 'Bulk print barcode labels for multiple products or inward POs at once', category: 'Printing', actionKind: 'action' },
      { id: 'price_cipher', key: 'barcodes:price_cipher', label: 'View Secret Cost Cipher', description: 'Reveal and include 10-letter encrypted cost cipher codes on labels', category: 'Configuration', actionKind: 'view' },
      { id: 'edit_template', key: 'barcodes:edit_template', label: 'Barcode Layout & DPI Setup', description: 'Customize label dimensions, field placement, DPI, and thermal formatting', category: 'Configuration', actionKind: 'admin' },
    ],
  },
  {
    moduleId: 'remnants',
    moduleName: 'Fabric Remnants Clearance Rack',
    badge: 'bg-rose-100 text-rose-800 border-rose-300',
    description: 'Bolt end clearance rack, short cut conversions, and special markdown tags',
    features: [
      { id: 'view_remnants', key: 'remnants:view_remnants', label: 'View Remnant Rack & Inventory', description: 'Browse available end-of-bolt cut pieces and clearance status', category: 'Viewing', actionKind: 'view' },
      { id: 'create_remnant', key: 'remnants:create_remnant', label: 'Convert Cuts to Remnants', description: 'Convert short end-of-roll pieces into tracked clearance remnants', category: 'Operations', actionKind: 'action' },
      { id: 'set_discount', key: 'remnants:set_discount', label: 'Configure Clearance Markdown', description: 'Apply or edit promotional clearance markdown % on remnant cuts', category: 'Pricing', actionKind: 'action' },
      { id: 'print_remnant_tag', key: 'remnants:print_remnant_tag', label: 'Print Remnant Barcode Stickers', description: 'Print specialized clearance stickers with REM- barcode prefixes', category: 'Printing', actionKind: 'action' },
      { id: 'write_off', key: 'remnants:write_off', label: 'Wastage Loss Write-Off', description: 'Write off damaged or unsellable remnants from active stock', category: 'Operations', actionKind: 'admin' },
    ],
  },
  {
    moduleId: 'transfers',
    moduleName: 'Inter-Branch Stock Transfers (STN)',
    badge: 'bg-indigo-100 text-indigo-800 border-indigo-300',
    description: 'Multi-branch logistics, stock transfer notes, gatepasses, and destination verification',
    features: [
      { id: 'view_transfers', key: 'transfers:view_transfers', label: 'View Inter-Branch Transfer Logs', description: 'Monitor outgoing and incoming branch consignments and transit status', category: 'Viewing', actionKind: 'view' },
      { id: 'create_stn', key: 'transfers:create_stn', label: 'Create Transfer Note (STN)', description: 'Dispatch fabric rolls and products to other branch showrooms or warehouses', category: 'Dispatch', actionKind: 'action' },
      { id: 'confirm_receipt', key: 'transfers:confirm_receipt', label: 'Destination Receipt Sign-Off', description: 'Verify received goods and commit stock additions at the receiving branch', category: 'Receiving', actionKind: 'action' },
      { id: 'resolve_discrepancy', key: 'transfers:resolve_discrepancy', label: 'Discrepancy Resolution', description: 'Report or resolve transit shortages, damaged goods, and disputes', category: 'Auditing', actionKind: 'action' },
      { id: 'cancel_transfer', key: 'transfers:cancel_transfer', label: 'Cancel In-Transit STN', description: 'Cancel dispatched transfers and restore source stock before acceptance', category: 'Dispatch', actionKind: 'admin' },
      { id: 'print_gatepass', key: 'transfers:print_gatepass', label: 'Print Transfer Gatepass / Challan', description: 'Print official movement gatepass documents for stock transit', category: 'Documents', actionKind: 'action' },
    ],
  },
  {
    moduleId: 'tailoring',
    moduleName: 'Bespoke Tailoring & Stitching',
    badge: 'bg-amber-100 text-amber-800 border-amber-300',
    description: 'Custom measurements, stitching job cards, trial fittings, and payment collection',
    features: [
      { id: 'view_orders', key: 'tailoring:view_orders', label: 'View Tailoring Job Queue', description: 'View active bespoke stitching orders, due dates, and garment stages', category: 'Viewing', actionKind: 'view' },
      { id: 'book_order', key: 'tailoring:book_order', label: 'Book Stitching Job Cards', description: 'Capture customer measurements and create new tailoring orders', category: 'Booking', actionKind: 'action' },
      { id: 'update_status', key: 'tailoring:update_status', label: 'Update Stitching Stage', description: 'Advance job stages (cutting, stitching, trial fitting, ready, delivered)', category: 'Production', actionKind: 'action' },
      { id: 'assign_tailor', key: 'tailoring:assign_tailor', label: 'Assign Tailors & Masters', description: 'Allocate tailoring work to cutting masters and tailors', category: 'Production', actionKind: 'action' },
      { id: 'collect_payment', key: 'tailoring:collect_payment', label: 'Collect Stitching Charges', description: 'Record advances and collect remaining stitching balance upon delivery', category: 'Settlements', actionKind: 'action' },
      { id: 'whatsapp_alerts', key: 'tailoring:whatsapp_alerts', label: 'WhatsApp Fitting Alerts', description: 'Send automated trial and ready-for-pickup messages to customers', category: 'Customer Engagement', actionKind: 'action' },
    ],
  },
  {
    moduleId: 'day_closing',
    moduleName: 'Day-End Cashier Handover (Z-Report)',
    badge: 'bg-teal-100 text-teal-800 border-teal-300',
    description: 'End-of-day register balancing, blind cash counts, variance approvals, and shift prints',
    features: [
      { id: 'view_shifts', key: 'day_closing:view_shifts', label: 'View Shift & Z-Report History', description: 'Inspect current register summary and past closed Z-Report logs', category: 'Viewing', actionKind: 'view' },
      { id: 'submit_zreport', key: 'day_closing:submit_zreport', label: 'Day-End Z-Report Closing', description: 'Perform daily register closing and submit cashier shift handover', category: 'Register Closing', actionKind: 'action' },
      { id: 'denomination_count', key: 'day_closing:denomination_count', label: 'Physical Denomination Count', description: 'Record counted notes and coins in the cash drawer during handover', category: 'Register Closing', actionKind: 'action' },
      { id: 'variance_approval', key: 'day_closing:variance_approval', label: 'Cash Variance Override', description: 'Manager authorization for surplus or shortage drawer discrepancies', category: 'Authorizations', actionKind: 'admin' },
      { id: 'reopen_shift', key: 'day_closing:reopen_shift', label: 'Reopen Closed Shift', description: 'Unlock previously closed shift registers for corrections and auditing', category: 'Authorizations', actionKind: 'admin' },
    ],
  },
  {
    moduleId: 'vendors',
    moduleName: 'Vendors & Weaving Mills',
    badge: 'bg-cyan-100 text-cyan-800 border-cyan-300',
    description: 'Textile mills, suppliers, purchase bills, payment vouchers, recurring reminders, and RTV debit notes',
    features: [
      { id: 'view_vendors', key: 'vendors:view_vendors', label: 'View Suppliers & Payables Ledger', description: 'Browse vendor directory, balances, bills, and scheduled payment reminders', category: 'Viewing', actionKind: 'view' },
      { id: 'manage_vendors', key: 'vendors:manage_vendors', label: 'Create & Edit Suppliers / Mills', description: 'Add or update textile supplier profiles, payment terms, and tax details', category: 'Profiles', actionKind: 'action' },
      { id: 'purchase_bills', key: 'vendors:purchase_bills', label: 'Record Inward Purchase Bills', description: 'Post supplier purchase invoices and update accounts payable', category: 'Ledger', actionKind: 'action' },
      { id: 'vendor_payments', key: 'vendors:vendor_payments', label: 'Record Payment Vouchers', description: 'Issue cash, cheque, or bank transfers against supplier dues', category: 'Payments', actionKind: 'action' },
      { id: 'debit_notes', key: 'vendors:debit_notes', label: 'Return to Vendor (RTV) & Debits', description: 'Return defective goods to suppliers and issue payable debit notes', category: 'Returns & Debits', actionKind: 'action' },
      { id: 'delete_vendor', key: 'vendors:delete_vendor', label: 'Delete Supplier Records', description: 'Remove inactive supplier entries from the vendor directory', category: 'Administration', actionKind: 'admin' },
    ],
  },
  {
    moduleId: 'purchase_orders',
    moduleName: 'Inward PO & GRN Verification',
    badge: 'bg-sky-100 text-sky-800 border-sky-300',
    description: 'Weaving mill purchase orders, delivery challans, and goods receipt inspections',
    features: [
      { id: 'view_po', key: 'purchase_orders:view_po', label: 'View POs & GRN Logs', description: 'Monitor open, partial, and completed purchase orders and inward receipts', category: 'Viewing', actionKind: 'view' },
      { id: 'create_po', key: 'purchase_orders:create_po', label: 'Generate Purchase Orders', description: 'Draft and issue formal purchase orders to suppliers and mills', category: 'Purchasing', actionKind: 'action' },
      { id: 'inspect_grn', key: 'purchase_orders:inspect_grn', label: 'Goods Received (GRN) Inspection', description: 'Check arrived consignments against PO quantities and flag shortages', category: 'Receiving', actionKind: 'action' },
      { id: 'approve_grn', key: 'purchase_orders:approve_grn', label: 'Authorize GRN Stock-In', description: 'Finalize GRN inspection and add verified quantities to branch inventory', category: 'Authorizations', actionKind: 'admin' },
    ],
  },
  {
    moduleId: 'credit_ledger',
    moduleName: 'Customer Credit & Khata Accounts',
    badge: 'bg-orange-100 text-orange-800 border-orange-300',
    description: 'Receivables ledger, credit limits, aging overdue balances, and collections',
    features: [
      { id: 'view_ledger', key: 'credit_ledger:view_ledger', label: 'View Customer Dues & Aging', description: 'Inspect customer receivable ledgers, overdue flags, and statement history', category: 'Viewing', actionKind: 'view' },
      { id: 'collect_repayment', key: 'credit_ledger:collect_repayment', label: 'Record Credit Collections', description: 'Receive cash, card, UPI, or cheque repayments toward customer dues', category: 'Collections', actionKind: 'action' },
      { id: 'adjust_limit', key: 'credit_ledger:adjust_limit', label: 'Modify Credit Limits & Terms', description: 'Change maximum credit limit and repayment days for customer accounts', category: 'Authorizations', actionKind: 'admin' },
      { id: 'send_reminders', key: 'credit_ledger:send_reminders', label: 'WhatsApp Due Reminders', description: 'Send automated payment reminder messages with balance details', category: 'Collections', actionKind: 'action' },
    ],
  },
  {
    moduleId: 'wholesale',
    moduleName: 'Wholesale & B2B Consignments',
    badge: 'bg-violet-100 text-violet-800 border-violet-300',
    description: 'Bulk B2B orders, MOQ rules, custom pricing, and dispatch waybills',
    features: [
      { id: 'view_orders', key: 'wholesale:view_orders', label: 'View Wholesale Order Book', description: 'Browse active, dispatched, and settled B2B wholesale consignments', category: 'Viewing', actionKind: 'view' },
      { id: 'create_orders', key: 'wholesale:create_orders', label: 'Create Wholesale Orders', description: 'Book bulk B2B orders with transport, LR number, and delivery details', category: 'Sales', actionKind: 'action' },
      { id: 'price_negotiation', key: 'wholesale:price_negotiation', label: 'Wholesale Margin Overrides', description: 'Apply negotiated B2B rates below standard wholesale pricing tiers', category: 'Pricing', actionKind: 'action' },
      { id: 'waybills', key: 'wholesale:waybills', label: 'Commercial Invoices & Waybills', description: 'Generate and print B2B tax invoices, challans, and packing slips', category: 'Documents', actionKind: 'action' },
    ],
  },
  {
    moduleId: 'accounting',
    moduleName: 'Accounting Ledgers & Banking',
    badge: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    description: 'Cash book register, petty cash vouchers, bank accounts, cheque clearing, and hand exchanges',
    features: [
      { id: 'cash_register', key: 'accounting:cash_register', label: 'Cash Register & Ledger View', description: 'View live cash inflow/outflow ledger, opening balances, and bank summaries', category: 'Cash Flow', actionKind: 'view' },
      { id: 'petty_cash', key: 'accounting:petty_cash', label: 'Petty Cash Expense Vouchers', description: 'Record store operating expenses (repairs, snacks, utilities, freight)', category: 'Expenses', actionKind: 'action' },
      { id: 'cheque_management', key: 'accounting:cheque_management', label: 'Cheque Clearing Registry', description: 'Track issued/received cheques and update status (deposited, cleared, bounced)', category: 'Banking', actionKind: 'action' },
      { id: 'hand_exchange', key: 'accounting:hand_exchange', label: 'Hand-to-Hand Cash Advances', description: 'Record temporary cash advances, weaver advances, and partner settlements', category: 'Cash Flow', actionKind: 'action' },
      { id: 'delete_expense', key: 'accounting:delete_expense', label: 'Delete Cash / Expense Entries', description: 'Remove or reverse posted accounting cash/expense transactions', category: 'Administration', actionKind: 'admin' },
    ],
  },
  {
    moduleId: 'reports',
    moduleName: 'Executive Sales & Financial Reports',
    badge: 'bg-slate-100 text-slate-800 border-slate-300',
    description: 'Sales summaries, gross profit margins, GST breakdowns, staff performance, and print/export',
    features: [
      { id: 'sales_reports', key: 'reports:sales_reports', label: 'Sales & Tax Breakdown', description: 'View revenue trends, payment mode splits, and GST slab summaries', category: 'Analytics', actionKind: 'view' },
      { id: 'profit_margins', key: 'reports:profit_margins', label: 'Profit & Margin Analysis', description: 'Inspect cost of goods sold (COGS), gross margin %, and net profitability', category: 'Financials', actionKind: 'view' },
      { id: 'staff_audit', key: 'reports:staff_audit', label: 'Cashier & Staff Performance', description: 'Review operator sales volume, returns processed, voids, and shift totals', category: 'Auditing', actionKind: 'view' },
      { id: 'export_reports', key: 'reports:export_reports', label: 'Print & Export CSV / PDF Reports', description: 'Print formatted A4 financial reports and export CSV statements', category: 'Export', actionKind: 'action' },
    ],
  },
  {
    moduleId: 'analyse',
    moduleName: 'Enterprise BI & Deep Analytics',
    badge: 'bg-fuchsia-100 text-fuchsia-800 border-fuchsia-300',
    description: 'Executive business intelligence, multi-branch comparison, ABC velocity analysis, and forecasting',
    features: [
      { id: 'view_bi', key: 'analyse:view_bi', label: 'View Enterprise BI Dashboards', description: 'Access executive charts, category velocity, and trend comparisons', category: 'Viewing', actionKind: 'view' },
      { id: 'view_alerts', key: 'analyse:view_alerts', label: 'View Alerts & Risk Audit DB', description: 'Inspect, filter, resolve, restore, and export persisted Security, Float & Operational alerts from the database', category: 'Audit & Risk', actionKind: 'view' },
      { id: 'branch_benchmark', key: 'analyse:branch_benchmark', label: 'Cross-Branch Benchmarking', description: 'Compare sales, stock turnover, and profitability across all showrooms', category: 'Financials', actionKind: 'view' },
      { id: 'export_bi', key: 'analyse:export_bi', label: 'Export BI Snapshots & Prints', description: 'Print or download executive analytics datasets', category: 'Export', actionKind: 'action' },
    ],
  },
  {
    moduleId: 'storefront',
    moduleName: 'Web Storefront & Customer Showcase',
    badge: 'bg-pink-100 text-pink-800 border-pink-300',
    description: 'Internal preview & management of the public catalog showcase, featured deals, and inquiries',
    features: [
      { id: 'view_showcase', key: 'storefront:view_showcase', label: 'Browse Web Showcase Gallery', description: 'View customer-facing product cards, prices, and stock badges', category: 'Viewing', actionKind: 'view' },
      { id: 'toggle_featured', key: 'storefront:toggle_featured', label: 'Feature Items & Web Offers', description: 'Toggle storefront visibility and promotional offers on catalog items', category: 'Merchandising', actionKind: 'action' },
      { id: 'whatsapp_inquiry', key: 'storefront:whatsapp_inquiry', label: 'Send Storefront Quote Links', description: 'Generate instant WhatsApp product quote links for customers', category: 'Customer Engagement', actionKind: 'action' },
    ],
  },
  {
    moduleId: 'whatsapp',
    moduleName: 'WhatsApp Center & CRM Dispatch',
    badge: 'bg-green-100 text-green-800 border-green-300',
    description: 'Centralized WhatsApp message queue, campaign broadcasts, and automated transactional logs',
    features: [
      { id: 'view_logs', key: 'whatsapp:view_logs', label: 'View WhatsApp Dispatch Queue & Logs', description: 'Inspect sent and queued WhatsApp bills, alerts, and delivery status', category: 'Viewing', actionKind: 'view' },
      { id: 'send_messages', key: 'whatsapp:send_messages', label: 'Send Customer & Vendor Messages', description: 'Trigger manual WhatsApp receipts, reminders, and custom follow-ups', category: 'Messaging', actionKind: 'action' },
      { id: 'broadcast_offers', key: 'whatsapp:broadcast_offers', label: 'Promotional Broadcasts', description: 'Send bulk festival or clearance offer messages to VIP customer lists', category: 'Messaging', actionKind: 'action' },
    ],
  },
  {
    moduleId: 'settings',
    moduleName: 'System Settings, Sub-Tabs & Audit Controls',
    badge: 'bg-amber-100 text-amber-800 border-amber-300',
    description: 'Control exact Settings sub-tab visibility (all 25 settings panels), high-risk actions, Feature Module hiding, and Activity Logs',
    features: [
      // Legacy & Core Settings Capability Keys
      { id: 'store_profile', key: 'settings:store_profile', label: 'Edit Store Profile & Branding', description: 'Modify company name, tax IDs, terms, and branding assets', category: 'General Actions', actionKind: 'admin' },
      { id: 'master_catalogs', key: 'settings:master_catalogs', label: 'Edit Categories, Weaves & Tax Slabs', description: 'Create or edit master textile taxonomies, colors, UoMs, and GST slabs', category: 'General Actions', actionKind: 'admin' },
      { id: 'rbac_staff', key: 'settings:rbac_staff', label: 'Manage Staff & Role Matrix', description: 'Create/edit staff users, PINs, passwords, and configure RBAC matrices', category: 'General Actions', actionKind: 'admin' },
      { id: 'printers_hardware', key: 'settings:printers_hardware', label: 'Configure Printers & Barcodes', description: 'Set up receipt printers, ESC/POS cash drawer kick, and barcode labels', category: 'General Actions', actionKind: 'action' },
      { id: 'system_backup', key: 'settings:system_backup', label: 'Database Backup, Export & Reset', description: 'Download backups, migrate Cloud/SQL databases, or perform system resets', category: 'General Actions', actionKind: 'admin' },
      { id: 'toggle_feature_modules', key: 'settings:toggle_feature_modules', label: 'Hide / Show System Feature Modules', description: 'Toggle any module/tab ON or OFF across the system from Feature Modules settings', category: 'General Actions', actionKind: 'admin' },
      { id: 'activity_logs_view', key: 'settings:activity_logs_view', label: 'View Staff Activity & Audit Logs', description: 'Open Activity Logs viewer to inspect staff actions, edits, voids, and security alerts', category: 'Audit Logs', actionKind: 'view' },
      { id: 'activity_logs_delete', key: 'settings:activity_logs_delete', label: 'Delete / Purge Activity Logs', description: 'Permanently delete or clear system activity audit entries (Super Admin triple-confirm)', category: 'Audit Logs', actionKind: 'admin' },

      // Explicit per-sub-tab access toggles (All 23 Settings sub-tabs)
      ...SETTINGS_TAB_CATALOG.map((tabMeta): ModuleFeatureDefinition => ({
        id: `tab_${tabMeta.key}`,
        key: `settings:tab_${tabMeta.key}`,
        label: `Settings Tab: ${tabMeta.label}`,
        description: tabMeta.desc,
        category: `Settings Tabs (${tabMeta.category})`,
        actionKind: tabMeta.category === 'Security & Data' ? 'admin' : 'view',
      })),
    ],
  },
];

// Flat list of every feature key defined across all module groups
export const ALL_MODULE_FEATURE_KEYS: string[] = MODULE_FEATURE_GROUPS.flatMap((g) =>
  g.features.map((f) => f.key)
);

// Helper to look up a module's feature list
export const getModuleFeatures = (moduleId: ActiveTab) => {
  return MODULE_FEATURE_GROUPS.find((g) => g.moduleId === moduleId)?.features || [];
};

const ALL_TRUE_MAP: Record<string, boolean> = Object.fromEntries(
  ALL_MODULE_FEATURE_KEYS.map((k) => [k, true])
);

function buildRoleDefaults(overrides: Record<string, boolean>): Record<string, boolean> {
  const result: Record<string, boolean> = {};
  for (const key of ALL_MODULE_FEATURE_KEYS) {
    result[key] = overrides[key] ?? false;
  }
  return result;
}

const COMMON_BRANCH_MANAGER_FEATURES: Record<string, boolean> = {
  // Dashboard
  'dashboard:view_sales_kpi': true,
  'dashboard:view_inventory_kpi': true,
  'dashboard:view_ops_kpi': true,
  'dashboard:view_transfers_kpi': true,
  'dashboard:alerts_stock': true,
  'dashboard:alerts_expiry': true,
  'dashboard:alerts_vendors': true,
  'dashboard:alerts_customers': true,
  'dashboard:alerts_cheques': true,
  'dashboard:alerts_float': true,
  'dashboard:alerts_security': true,
  'dashboard:resolve_alerts': true,
  'dashboard:website_analytics': true,
  'dashboard:quick_actions': true,
  'dashboard:recent_activity': true,
  'dashboard:role_workspace': true,

  // POS
  'pos:billing': true,
  'pos:returns': true,
  'pos:redeem_rv': true,
  'pos:bill_tracking': true,
  'pos:discounts': true,
  'pos:price_override': true,
  'pos:void_bills': true,
  'pos:hold_bills': true,
  'pos:split_payment': true,
  'pos:credit_sale': true,
  'pos:loyalty_redeem': true,
  'pos:whatsapp_receipt': true,
  'pos:cash_drawer': true,
  'pos:web_offers': true,
  'pos:branch_chat': true,
  'pos:pos_tailoring_link': true,

  // Inventory
  'inventory:view_catalog': true,
  'inventory:view_product_audit': true,
  'inventory:fraud_scan': true,
  'inventory:add_rolls': true,
  'inventory:edit_pricing': true,
  'inventory:edit_stock': true,
  'inventory:view_cost': true,
  'inventory:delete_rolls': false,
  'inventory:export_inventory': true,
  'inventory:bulk_csv': true,
  'inventory:bulk_images': true,
  'inventory:multi_pricing': true,
  'inventory:customize_form_fields': true,
  'inventory:overseas_pricing': true,
  'inventory:unit_converter': true,

  // Barcodes
  'barcodes:print_tags': true,
  'barcodes:batch_print': true,
  'barcodes:price_cipher': false,
  'barcodes:edit_template': true,

  // Remnants
  'remnants:view_remnants': true,
  'remnants:create_remnant': true,
  'remnants:set_discount': true,
  'remnants:print_remnant_tag': true,
  'remnants:write_off': true,

  // Transfers
  'transfers:view_transfers': true,
  'transfers:create_stn': true,
  'transfers:confirm_receipt': true,
  'transfers:resolve_discrepancy': true,
  'transfers:cancel_transfer': true,
  'transfers:print_gatepass': true,

  // Tailoring
  'tailoring:view_orders': true,
  'tailoring:book_order': true,
  'tailoring:update_status': true,
  'tailoring:assign_tailor': true,
  'tailoring:collect_payment': true,
  'tailoring:whatsapp_alerts': true,

  // Day Closing
  'day_closing:view_shifts': true,
  'day_closing:submit_zreport': true,
  'day_closing:denomination_count': true,
  'day_closing:variance_approval': true,
  'day_closing:reopen_shift': true,

  // Vendors
  'vendors:view_vendors': true,
  'vendors:manage_vendors': true,
  'vendors:purchase_bills': true,
  'vendors:vendor_payments': true,
  'vendors:debit_notes': true,
  'vendors:delete_vendor': false,

  // PO
  'purchase_orders:view_po': true,
  'purchase_orders:create_po': true,
  'purchase_orders:inspect_grn': true,
  'purchase_orders:approve_grn': true,

  // Credit Ledger
  'credit_ledger:view_ledger': true,
  'credit_ledger:collect_repayment': true,
  'credit_ledger:adjust_limit': true,
  'credit_ledger:send_reminders': true,

  // Wholesale
  'wholesale:view_orders': true,
  'wholesale:create_orders': true,
  'wholesale:price_negotiation': true,
  'wholesale:waybills': true,

  // Accounting
  'accounting:cash_register': true,
  'accounting:petty_cash': true,
  'accounting:cheque_management': true,
  'accounting:hand_exchange': false,
  'accounting:delete_expense': false,

  // Reports & BI
  'reports:sales_reports': true,
  'reports:profit_margins': true,
  'reports:staff_audit': true,
  'reports:export_reports': true,
  'analyse:view_bi': true,
  'analyse:view_alerts': true,
  'analyse:branch_benchmark': false,
  'analyse:export_bi': true,

  // Storefront & WhatsApp
  'storefront:view_showcase': true,
  'storefront:toggle_featured': true,
  'storefront:whatsapp_inquiry': true,
  'whatsapp:view_logs': true,
  'whatsapp:send_messages': true,
  'whatsapp:broadcast_offers': false,

  // Settings
  'settings:printers_hardware': true,
  'settings:activity_logs_view': true,
  'settings:tab_printers': true,
  'settings:tab_pos_terminals': true,
  'settings:tab_bulk_images': true,
  'settings:tab_inventory_fields': true,
  'settings:tab_loyalty': true,
  'settings:tab_whatsapp': true,
  'settings:tab_offline_storage': true,
  'settings:tab_branch_chat': true,
};

// Default role sub-feature matrix
export const DEFAULT_ROLE_MODULE_FEATURES: Record<UserRole, Record<string, boolean>> = {
  super_admin: { ...ALL_TRUE_MAP },

  branch_admin: buildRoleDefaults({
    ...COMMON_BRANCH_MANAGER_FEATURES,
    'settings:tab_web_customizer': true,
    'settings:tab_pos_rules': true,
    'settings:tab_invoice': true,
    'settings:tab_receipt_fonts': true,
    'settings:tab_banks': true,
  }),

  store_manager: buildRoleDefaults({
    ...COMMON_BRANCH_MANAGER_FEATURES,
    'accounting:hand_exchange': true,
    'barcodes:edit_template': false,
  }),

  cashier: buildRoleDefaults({
    'dashboard:view_sales_kpi': true,
    'dashboard:view_inventory_kpi': false,
    'dashboard:view_ops_kpi': true,
    'dashboard:view_transfers_kpi': false,
    'dashboard:alerts_stock': false,
    'dashboard:alerts_vendors': false,
    'dashboard:alerts_customers': true,
    'dashboard:alerts_cheques': false,
    'dashboard:alerts_float': false,
    'dashboard:alerts_security': false,
    'dashboard:resolve_alerts': false,
    'dashboard:website_analytics': false,
    'dashboard:quick_actions': true,
    'dashboard:recent_activity': true,
    'dashboard:role_workspace': true,

    'pos:billing': true,
    'pos:returns': true,
    'pos:redeem_rv': true,
    'pos:bill_tracking': true,
    'pos:discounts': true,
    'pos:price_override': false,
    'pos:void_bills': false,
    'pos:hold_bills': true,
    'pos:split_payment': true,
    'pos:credit_sale': true,
    'pos:loyalty_redeem': true,
    'pos:whatsapp_receipt': true,
    'pos:cash_drawer': true,
    'pos:web_offers': false,
    'pos:branch_chat': true,
    'pos:pos_tailoring_link': true,

    'inventory:view_catalog': true,
    'inventory:view_product_audit': false,
    'inventory:unit_converter': true,

    'barcodes:print_tags': true,
    'remnants:view_remnants': true,
    'remnants:create_remnant': true,
    'remnants:print_remnant_tag': true,

    'day_closing:view_shifts': true,
    'day_closing:submit_zreport': true,
    'day_closing:denomination_count': true,

    'credit_ledger:view_ledger': true,
    'credit_ledger:collect_repayment': true,

    'storefront:view_showcase': true,
    'storefront:whatsapp_inquiry': true,
    'whatsapp:view_logs': true,
    'whatsapp:send_messages': true,
  }),

  accountant: buildRoleDefaults({
    'dashboard:view_sales_kpi': true,
    'dashboard:view_inventory_kpi': true,
    'dashboard:view_ops_kpi': true,
    'dashboard:view_transfers_kpi': true,
    'dashboard:alerts_stock': false,
    'dashboard:alerts_vendors': true,
    'dashboard:alerts_customers': true,
    'dashboard:alerts_cheques': true,
    'dashboard:alerts_float': true,
    'dashboard:alerts_security': true,
    'dashboard:resolve_alerts': false,
    'dashboard:website_analytics': false,
    'dashboard:quick_actions': true,
    'dashboard:recent_activity': true,
    'dashboard:role_workspace': true,

    'pos:bill_tracking': true,
    'inventory:view_catalog': true,
    'inventory:view_product_audit': true,
    'inventory:fraud_scan': true,
    'inventory:view_cost': true,
    'inventory:export_inventory': true,

    'transfers:view_transfers': true,
    'transfers:resolve_discrepancy': true,

    'day_closing:view_shifts': true,
    'day_closing:submit_zreport': true,
    'day_closing:denomination_count': true,
    'day_closing:variance_approval': true,

    'vendors:view_vendors': true,
    'vendors:manage_vendors': true,
    'vendors:purchase_bills': true,
    'vendors:vendor_payments': true,
    'vendors:debit_notes': true,

    'purchase_orders:view_po': true,
    'purchase_orders:approve_grn': true,

    'credit_ledger:view_ledger': true,
    'credit_ledger:collect_repayment': true,
    'credit_ledger:adjust_limit': true,
    'credit_ledger:send_reminders': true,

    'wholesale:view_orders': true,
    'wholesale:create_orders': true,
    'wholesale:waybills': true,

    'accounting:cash_register': true,
    'accounting:petty_cash': true,
    'accounting:cheque_management': true,
    'accounting:hand_exchange': true,

    'reports:sales_reports': true,
    'reports:profit_margins': true,
    'reports:staff_audit': true,
    'reports:export_reports': true,
    'analyse:view_bi': true,
    'analyse:view_alerts': true,
    'analyse:branch_benchmark': true,
    'analyse:export_bi': true,

    'settings:activity_logs_view': true,
    'settings:tab_banks': true,
    'settings:tab_inter_branch_clearing': true,
  }),

  wholesale_manager: buildRoleDefaults({
    'dashboard:view_sales_kpi': true,
    'dashboard:view_inventory_kpi': true,
    'dashboard:view_ops_kpi': true,
    'dashboard:view_transfers_kpi': true,
    'dashboard:alerts_stock': true,
    'dashboard:alerts_vendors': true,
    'dashboard:alerts_customers': true,
    'dashboard:quick_actions': true,
    'dashboard:recent_activity': true,
    'dashboard:role_workspace': true,

    'pos:bill_tracking': true,
    'pos:discounts': true,
    'pos:price_override': true,
    'pos:credit_sale': true,
    'pos:loyalty_redeem': true,

    'inventory:view_catalog': true,
    'inventory:view_product_audit': true,
    'inventory:add_rolls': true,
    'inventory:edit_pricing': true,
    'inventory:edit_stock': true,
    'inventory:view_cost': true,
    'inventory:export_inventory': true,
    'inventory:bulk_images': true,
    'inventory:multi_pricing': true,
    'inventory:unit_converter': true,

    'barcodes:print_tags': true,
    'barcodes:batch_print': true,
    'remnants:view_remnants': true,
    'remnants:create_remnant': true,
    'remnants:set_discount': true,
    'remnants:print_remnant_tag': true,

    'transfers:view_transfers': true,
    'transfers:create_stn': true,
    'transfers:confirm_receipt': true,
    'transfers:resolve_discrepancy': true,
    'transfers:cancel_transfer': true,
    'transfers:print_gatepass': true,

    'vendors:view_vendors': true,
    'vendors:manage_vendors': true,
    'vendors:purchase_bills': true,
    'vendors:debit_notes': true,

    'purchase_orders:view_po': true,
    'purchase_orders:create_po': true,
    'purchase_orders:inspect_grn': true,
    'purchase_orders:approve_grn': true,

    'credit_ledger:view_ledger': true,
    'credit_ledger:collect_repayment': true,
    'credit_ledger:adjust_limit': true,
    'credit_ledger:send_reminders': true,

    'wholesale:view_orders': true,
    'wholesale:create_orders': true,
    'wholesale:price_negotiation': true,
    'wholesale:waybills': true,

    'reports:sales_reports': true,
    'reports:profit_margins': true,
    'reports:export_reports': true,
    'storefront:view_showcase': true,
    'storefront:whatsapp_inquiry': true,
    'settings:printers_hardware': true,
    'settings:tab_printers': true,
  }),

  inventory_manager: buildRoleDefaults({
    'dashboard:view_inventory_kpi': true,
    'dashboard:view_ops_kpi': true,
    'dashboard:view_transfers_kpi': true,
    'dashboard:alerts_stock': true,
    'dashboard:alerts_vendors': true,
    'dashboard:quick_actions': true,
    'dashboard:role_workspace': true,

    'inventory:view_catalog': true,
    'inventory:view_product_audit': true,
    'inventory:fraud_scan': true,
    'inventory:add_rolls': true,
    'inventory:edit_pricing': true,
    'inventory:edit_stock': true,
    'inventory:view_cost': true,
    'inventory:delete_rolls': true,
    'inventory:export_inventory': true,
    'inventory:bulk_csv': true,
    'inventory:bulk_images': true,
    'inventory:multi_pricing': true,
    'inventory:customize_form_fields': true,
    'inventory:overseas_pricing': true,
    'inventory:unit_converter': true,

    'barcodes:print_tags': true,
    'barcodes:batch_print': true,
    'barcodes:price_cipher': true,
    'barcodes:edit_template': true,

    'remnants:view_remnants': true,
    'remnants:create_remnant': true,
    'remnants:set_discount': true,
    'remnants:print_remnant_tag': true,
    'remnants:write_off': true,

    'transfers:view_transfers': true,
    'transfers:create_stn': true,
    'transfers:confirm_receipt': true,
    'transfers:resolve_discrepancy': true,
    'transfers:cancel_transfer': true,
    'transfers:print_gatepass': true,

    'vendors:view_vendors': true,
    'vendors:manage_vendors': true,
    'vendors:purchase_bills': true,
    'vendors:debit_notes': true,

    'purchase_orders:view_po': true,
    'purchase_orders:create_po': true,
    'purchase_orders:inspect_grn': true,
    'purchase_orders:approve_grn': true,

    'wholesale:view_orders': true,
    'wholesale:create_orders': true,
    'wholesale:waybills': true,

    'reports:export_reports': true,
    'storefront:view_showcase': true,
    'storefront:toggle_featured': true,

    'settings:master_catalogs': true,
    'settings:printers_hardware': true,
    'settings:tab_categories': true,
    'settings:tab_inventory_fields': true,
    'settings:tab_bulk_images': true,
    'settings:tab_barcodes': true,
    'settings:tab_printers': true,
  }),

  cutting_master: buildRoleDefaults({
    'dashboard:view_inventory_kpi': true,
    'dashboard:alerts_stock': true,
    'dashboard:quick_actions': true,
    'dashboard:role_workspace': true,

    'pos:bill_tracking': true,
    'inventory:view_catalog': true,
    'inventory:edit_stock': true,
    'inventory:unit_converter': true,

    'barcodes:print_tags': true,
    'remnants:view_remnants': true,
    'remnants:create_remnant': true,
    'remnants:set_discount': true,
    'remnants:print_remnant_tag': true,
    'remnants:write_off': true,

    'tailoring:view_orders': true,
    'tailoring:book_order': true,
    'tailoring:update_status': true,
    'tailoring:assign_tailor': true,

    'settings:printers_hardware': true,
    'settings:tab_printers': true,
  }),

  tailor_master: buildRoleDefaults({
    'dashboard:view_ops_kpi': true,
    'dashboard:quick_actions': true,
    'dashboard:role_workspace': true,

    'pos:bill_tracking': true,
    'remnants:view_remnants': true,
    'remnants:create_remnant': true,

    'tailoring:view_orders': true,
    'tailoring:book_order': true,
    'tailoring:update_status': true,
    'tailoring:assign_tailor': true,
    'tailoring:collect_payment': true,
    'tailoring:whatsapp_alerts': true,
  }),

  auditor: buildRoleDefaults({
    'dashboard:view_sales_kpi': true,
    'dashboard:view_inventory_kpi': true,
    'dashboard:view_ops_kpi': true,
    'dashboard:view_transfers_kpi': true,
    'dashboard:alerts_stock': true,
    'dashboard:alerts_vendors': true,
    'dashboard:alerts_customers': true,
    'dashboard:alerts_cheques': true,
    'dashboard:alerts_float': true,
    'dashboard:alerts_security': true,
    'dashboard:website_analytics': true,
    'dashboard:recent_activity': true,
    'dashboard:role_workspace': true,

    'pos:bill_tracking': true,
    'inventory:view_catalog': true,
    'inventory:view_product_audit': true,
    'inventory:fraud_scan': true,
    'inventory:view_cost': true,
    'inventory:export_inventory': true,
    'transfers:view_transfers': true,
    'transfers:resolve_discrepancy': true,
    'day_closing:view_shifts': true,
    'vendors:view_vendors': true,
    'purchase_orders:view_po': true,
    'credit_ledger:view_ledger': true,
    'wholesale:view_orders': true,
    'accounting:cash_register': true,
    'accounting:cheque_management': true,
    'reports:sales_reports': true,
    'reports:profit_margins': true,
    'reports:staff_audit': true,
    'reports:export_reports': true,
    'analyse:view_bi': true,
    'analyse:view_alerts': true,
    'analyse:branch_benchmark': true,
    'analyse:export_bi': true,
    'settings:activity_logs_view': true,
  }),

  staff: buildRoleDefaults({
    'dashboard:view_sales_kpi': true,
    'dashboard:quick_actions': true,
    'dashboard:role_workspace': true,

    'pos:billing': true,
    'pos:hold_bills': true,
    'pos:loyalty_redeem': true,
    'pos:whatsapp_receipt': true,

    'inventory:view_catalog': true,
    'inventory:unit_converter': true,
    'barcodes:print_tags': true,
    'storefront:view_showcase': true,
  }),
};
