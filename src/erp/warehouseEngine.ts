import { Location, WarehouseLocation, WarehousePurposeType } from '../types';

const PURPOSE_DEFAULTS: Array<{
  purposeType: WarehousePurposeType;
  suffixCode: string;
  label: string;
}> = [
  { purposeType: 'showroom', suffixCode: 'SHW', label: 'Showroom Floor' },
  { purposeType: 'back_store', suffixCode: 'BST', label: 'Back Store' },
  { purposeType: 'damaged', suffixCode: 'DMG', label: 'Damaged' },
  { purposeType: 'returns', suffixCode: 'RET', label: 'Returns' },
  { purposeType: 'quarantine', suffixCode: 'QRN', label: 'Quarantine' },
  { purposeType: 'reserved', suffixCode: 'RSV', label: 'Reserved' },
  { purposeType: 'in_transit', suffixCode: 'TRN', label: 'In Transit' },
];

export function getDefaultWarehouseId(branchId: string, purpose: WarehousePurposeType = 'showroom'): string {
  const safeBranch = (branchId || 'loc_main').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `wh_${safeBranch}_${purpose}`;
}

/**
 * Generates Company -> Branch -> Warehouse -> Internal Location -> Zone/Bin nodes
 * alongside the 7 standard logical operational sub-locations per branch.
 */
export function buildDefaultWarehouseHierarchy(
  companyName: string,
  locations: Location[]
): WarehouseLocation[] {
  const nodes: WarehouseLocation[] = [];
  const companyId = 'wh_company_root';
  const cleanCompany = companyName?.trim() || 'RAZT Enterprise';

  nodes.push({
    id: companyId,
    code: 'COMP',
    name: cleanCompany,
    nodeType: 'company',
    purposeType: 'showroom',
    branchId: 'all',
    active: true,
    pathLabel: cleanCompany,
  });

  for (const loc of locations) {
    if (!loc?.id) continue;
    const branchNodeId = `wh_branch_${loc.id}`;
    const mainWarehouseId = `wh_main_${loc.id}`;
    const branchCode = (loc.code || loc.id).toUpperCase();

    nodes.push({
      id: branchNodeId,
      code: branchCode,
      name: loc.name,
      nodeType: 'branch',
      purposeType: 'showroom',
      parentId: companyId,
      branchId: loc.id,
      active: true,
      pathLabel: `${cleanCompany} → ${loc.name}`,
    });

    nodes.push({
      id: mainWarehouseId,
      code: `${branchCode}-MW`,
      name: 'Main Warehouse',
      nodeType: 'warehouse',
      purposeType: 'back_store',
      parentId: branchNodeId,
      branchId: loc.id,
      active: true,
      pathLabel: `${loc.name} → Main Warehouse`,
    });

    for (const def of PURPOSE_DEFAULTS) {
      nodes.push({
        id: getDefaultWarehouseId(loc.id, def.purposeType),
        code: `${branchCode}-${def.suffixCode}`,
        name: `${loc.name} — ${def.label}`,
        nodeType: 'internal_location',
        purposeType: def.purposeType,
        parentId: mainWarehouseId,
        branchId: loc.id,
        active: true,
        pathLabel: `${loc.name} → Main Warehouse → ${def.label}`,
      });
    }

    // Default Rack A / Shelf 1 Zone/Bin node so hierarchical bin assignment works out of the box
    const rackId = `wh_${loc.id}_rack_a_s1`;
    nodes.push({
      id: rackId,
      code: `${branchCode}-RA-S1`,
      name: 'Rack A · Shelf 1',
      nodeType: 'zone_bin',
      purposeType: 'back_store',
      parentId: getDefaultWarehouseId(loc.id, 'back_store'),
      branchId: loc.id,
      active: true,
      pathLabel: `${loc.name} → Main Warehouse → Back Store → Rack A → Shelf 1`,
    });
  }

  return nodes;
}

export function resolveWarehouseNodePath(
  warehouseId: string,
  allNodes: WarehouseLocation[]
): string {
  const found = allNodes.find((n) => n.id === warehouseId);
  return found ? found.pathLabel : warehouseId;
}
