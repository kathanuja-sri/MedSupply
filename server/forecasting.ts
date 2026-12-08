import { getDb } from './db.ts';
import { getAuditLogs } from './security.ts';
import { seedBaselineTables } from './seed.ts';
import type {
  AiRecommendationCard,
  ConsumptionLog,
  DashboardSnapshot,
  Facility,
  FacilityMedicineCell,
  FacilityOverviewStatus,
  ForecastCurveSeries,
  InventoryBatch,
  Medicine,
  OrderStatus,
  PurchaseOrder,
  RiskLevel,
  TransferProposal,
  TransferStatus,
} from '../src/types.ts';

function nowIso(): string {
  return new Date().toISOString();
}

export function ensureSeeded(): void {
  const db = getDb();
  const countRow = db.prepare('SELECT COUNT(*) as count FROM facilities').get() as { count: number };
  if (countRow.count === 0) {
    resetAndSeedDatabase();
  }
}

export function resetAndSeedDatabase(): void {
  const db = getDb();
  seedBaselineTables(db, nowIso());
  regenerateRecommendations();
}

function readCoreTables() {
  const db = getDb();
  const simRow = db.prepare('SELECT current_sim_day, units_rescued, units_expired_waste FROM simulation_state WHERE id = 1').get() as {
    current_sim_day: number;
    units_rescued: number;
    units_expired_waste: number;
  };

  const facilityRows = db.prepare('SELECT * FROM facilities ORDER BY code ASC').all() as Array<{
    id: string;
    code: string;
    name: string;
    facility_type: string;
    region: string;
    map_x: number;
    map_y: number;
    cold_chain_certified: number;
    transit_days_json: string;
  }>;

  const facilities: Facility[] = facilityRows.map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    facilityType: r.facility_type,
    region: r.region,
    mapX: r.map_x,
    mapY: r.map_y,
    coldChainCertified: Boolean(r.cold_chain_certified),
    transitDays: JSON.parse(r.transit_days_json) as Record<string, number>,
  }));

  const medicineRows = db.prepare('SELECT * FROM medicines ORDER BY code ASC').all() as Array<{
    id: string;
    code: string;
    name: string;
    generic_name: string;
    category: string;
    unit: string;
    storage_temp: 'ambient' | 'cold_chain';
    supplier_lead_days: number;
    unit_cost: number;
  }>;

  const medicines: Medicine[] = medicineRows.map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    genericName: r.generic_name,
    category: r.category,
    unit: r.unit,
    storageTemp: r.storage_temp,
    supplierLeadDays: r.supplier_lead_days,
    unitCost: r.unit_cost,
  }));

  const batchRows = db.prepare('SELECT * FROM inventory_batches WHERE quantity > 0 ORDER BY expires_in_days ASC').all() as Array<{
    id: string;
    facility_id: string;
    medicine_id: string;
    lot_code: string;
    quantity: number;
    daily_consumption_rate: number;
    expires_in_days: number;
    updated_at: string;
  }>;

  const batches: InventoryBatch[] = batchRows.map((r) => ({
    id: r.id,
    facilityId: r.facility_id,
    medicineId: r.medicine_id,
    lotCode: r.lot_code,
    quantity: Number(r.quantity.toFixed(2)),
    dailyConsumptionRate: r.daily_consumption_rate,
    expiresInDays: r.expires_in_days,
    updatedAt: r.updated_at,
  }));

  return { simRow, facilities, medicines, batches };
}

function computeCellAnalysis(
  facility: Facility,
  medicine: Medicine,
  cellBatches: InventoryBatch[]
): FacilityMedicineCell {
  const sorted = [...cellBatches].sort((a, b) => a.expiresInDays - b.expiresInDays);
  const totalQuantity = Number(sorted.reduce((sum, b) => sum + b.quantity, 0).toFixed(1));
  const dailyBurnRate = sorted.length > 0
    ? Number((sorted.reduce((sum, b) => sum + b.dailyConsumptionRate, 0) / sorted.length).toFixed(2))
    : 1.5;

  const daysUntilStockout = dailyBurnRate > 0 ? Number((totalQuantity / dailyBurnRate).toFixed(1)) : 999;
  const earliestExpiryDays = sorted.length > 0 ? sorted[0].expiresInDays : 999;

  // Simulate FEFO consumption to detect units that expire BEFORE being consumed locally
  let expiringBeforeUseUnits = 0;
  let expiringWithin30DaysUnits = 0;
  let simDayCursor = 0;

  for (const batch of sorted) {
    if (batch.expiresInDays <= 30) {
      expiringWithin30DaysUnits += batch.quantity;
    }
    const maxConsumableBeforeExpiry = Math.max(0, (batch.expiresInDays - simDayCursor) * dailyBurnRate);
    if (batch.quantity > maxConsumableBeforeExpiry) {
      expiringBeforeUseUnits += batch.quantity - maxConsumableBeforeExpiry;
      simDayCursor = batch.expiresInDays;
    } else {
      simDayCursor += dailyBurnRate > 0 ? batch.quantity / dailyBurnRate : 0;
    }
  }

  expiringBeforeUseUnits = Number(expiringBeforeUseUnits.toFixed(1));
  expiringWithin30DaysUnits = Number(expiringWithin30DaysUnits.toFixed(1));

  let riskLevel: RiskLevel = 'nominal';
  if (daysUntilStockout <= 7) {
    riskLevel = 'critical';
  } else if (expiringBeforeUseUnits > 5 || daysUntilStockout <= 12) {
    riskLevel = 'warning';
  } else if (daysUntilStockout >= 25) {
    riskLevel = 'surplus';
  }

  return {
    facilityId: facility.id,
    facilityName: facility.name,
    medicineId: medicine.id,
    medicineName: medicine.name,
    totalQuantity,
    dailyBurnRate,
    daysUntilStockout,
    earliestExpiryDays,
    expiringBeforeUseUnits,
    expiringWithin30DaysUnits,
    riskLevel,
    batches: sorted,
  };
}

export function regenerateRecommendations(): void {
  const db = getDb();
  const { facilities, medicines, batches } = readCoreTables();
  const timestamp = nowIso();

  const cells: FacilityMedicineCell[] = [];
  for (const f of facilities) {
    for (const m of medicines) {
      const matching = batches.filter((b) => b.facilityId === f.id && b.medicineId === m.id);
      cells.push(computeCellAnalysis(f, m, matching));
    }
  }

  // Clear old unapproved 'proposed' transfers and 'recommended' orders before regenerating
  db.prepare("DELETE FROM transfer_proposals WHERE status = 'proposed'").run();
  db.prepare("DELETE FROM purchase_orders WHERE status = 'recommended'").run();

  const existingActiveTransfers = db
    .prepare("SELECT medicine_id, target_facility_id, quantity FROM transfer_proposals WHERE status IN ('approved', 'in_transit')")
    .all() as Array<{ medicine_id: string; target_facility_id: string; quantity: number }>;

  const existingActiveOrders = db
    .prepare("SELECT medicine_id, facility_id FROM purchase_orders WHERE status = 'ordered'")
    .all() as Array<{ medicine_id: string; facility_id: string }>;

  const insertTransfer = db.prepare(`
    INSERT INTO transfer_proposals (
      id, medicine_id, source_facility_id, target_facility_id, batch_id, lot_code,
      quantity, transit_days, remaining_transit_days, status, reason, impact_summary, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'proposed', ?, ?, ?)
  `);

  const insertOrder = db.prepare(`
    INSERT INTO purchase_orders (
      id, facility_id, medicine_id, quantity, estimated_arrival_days, status, total_cost, reason, created_at
    ) VALUES (?, ?, ?, ?, ?, 'recommended', ?, ?, ?)
  `);

  for (const med of medicines) {
    const medCells = cells.filter((c) => c.medicineId === med.id);
    const recipients = medCells
      .filter((c) => c.daysUntilStockout <= 7.5)
      .sort((a, b) => a.daysUntilStockout - b.daysUntilStockout);

    const donors = medCells
      .filter((c) => c.totalQuantity > c.dailyBurnRate * 14 || c.expiringBeforeUseUnits >= 5)
      .sort((a, b) => b.expiringBeforeUseUnits - a.expiringBeforeUseUnits || b.daysUntilStockout - a.daysUntilStockout);

    for (const target of recipients) {
      const alreadyCovered = existingActiveTransfers.some(
        (t) => t.medicine_id === med.id && t.target_facility_id === target.facilityId
      );
      if (alreadyCovered) continue;

      const neededFor21Days = Math.max(10, Math.ceil(target.dailyBurnRate * 21 - target.totalQuantity));
      let matched = false;

      for (const donor of donors) {
        if (donor.facilityId === target.facilityId) continue;
        const donorFac = facilities.find((f) => f.id === donor.facilityId);
        const targetFac = facilities.find((f) => f.id === target.facilityId);
        if (!donorFac || !targetFac) continue;

        if (med.storageTemp === 'cold_chain' && (!donorFac.coldChainCertified || !targetFac.coldChainCertified)) {
          continue;
        }

        const transitDays = donorFac.transitDays[targetFac.id] ?? 2;
        const donorSafeReserve = Math.ceil(donor.dailyBurnRate * 12);
        const availableSurplus = Math.floor(donor.totalQuantity - donorSafeReserve);
        if (availableSurplus < 5) continue;

        const eligibleBatch = donor.batches.find((b) => b.expiresInDays > transitDays + 5 && b.quantity >= 5);
        if (!eligibleBatch) continue;

        const transferQty = Math.min(neededFor21Days, availableSurplus, Math.floor(eligibleBatch.quantity));
        if (transferQty < 5) continue;

        const transferId = `trf-${med.id}-${donor.facilityId}-${target.facilityId}`;
        const rescuedMsg =
          donor.expiringBeforeUseUnits > 0
            ? `Rescues ~${Math.min(transferQty, Math.round(donor.expiringBeforeUseUnits))} near-expiry units and prevents stockout at ${targetFac.code}.`
            : `Covers ${Math.round(transferQty / target.dailyBurnRate)} extra days at ${targetFac.code} within ${transitDays}-day transit.`;

        const reason = `${targetFac.code} has ${target.totalQuantity} ${med.unit} (~${target.daysUntilStockout}d left), while ${donorFac.code} holds ${donor.totalQuantity} ${med.unit} (lot ${eligibleBatch.lotCode} expires in ${eligibleBatch.expiresInDays}d).`;

        insertTransfer.run(
          transferId,
          med.id,
          donorFac.id,
          targetFac.id,
          eligibleBatch.id,
          eligibleBatch.lotCode,
          transferQty,
          transitDays,
          transitDays,
          reason,
          rescuedMsg,
          timestamp
        );
        matched = true;
        break;
      }

      // If no facility has surplus OR stockout is urgent and needs replenishment
      const hasOrder = existingActiveOrders.some(
        (o) => o.medicine_id === med.id && o.facility_id === target.facilityId
      );
      if (!matched && !hasOrder) {
        const orderQty = Math.max(40, Math.ceil(target.dailyBurnRate * 30 - target.totalQuantity));
        const orderId = `po-${med.id}-${target.facilityId}`;
        const totalCost = Number((orderQty * med.unitCost).toFixed(2));
        const reason = `No network surplus available to cover ${target.daysUntilStockout}-day stockout risk at ${target.facilityName}. Supplier lead time: ${med.supplierLeadDays} days.`;
        insertOrder.run(
          orderId,
          target.facilityId,
          med.id,
          orderQty,
          med.supplierLeadDays,
          totalCost,
          reason,
          timestamp
        );
      }
    }
  }
}

export function getDashboardSnapshot(): DashboardSnapshot {
  ensureSeeded();
  const db = getDb();
  const { simRow, facilities, medicines, batches } = readCoreTables();

  const matrixCells: FacilityMedicineCell[] = [];
  for (const f of facilities) {
    for (const m of medicines) {
      const matching = batches.filter((b) => b.facilityId === f.id && b.medicineId === m.id);
      matrixCells.push(computeCellAnalysis(f, m, matching));
    }
  }

  const facilityStatuses: FacilityOverviewStatus[] = facilities.map((facility) => {
    const fCells = matrixCells.filter((c) => c.facilityId === facility.id);
    const totalUnits = Number(fCells.reduce((s, c) => s + c.totalQuantity, 0).toFixed(1));
    const criticalCount = fCells.filter((c) => c.daysUntilStockout <= 7).length;
    const expiringCount = fCells.filter((c) => c.expiringBeforeUseUnits >= 5).length;
    const surplusCount = fCells.filter((c) => c.riskLevel === 'surplus').length;

    let overallStatus: RiskLevel = 'nominal';
    if (criticalCount > 0) overallStatus = 'critical';
    else if (expiringCount > 0) overallStatus = 'warning';
    else if (surplusCount > 0) overallStatus = 'surplus';

    const headlineNote =
      criticalCount > 0
        ? `${criticalCount} medicine${criticalCount > 1 ? 's' : ''} at stockout risk (<7d)`
        : expiringCount > 0
          ? `${expiringCount} batch group${expiringCount > 1 ? 's' : ''} near expiry`
          : 'Healthy surplus available';

    return {
      facility,
      totalUnits,
      criticalCount,
      expiringCount,
      surplusCount,
      overallStatus,
      headlineNote,
    };
  });

  const transferRows = db
    .prepare(`
      SELECT tp.*, m.name as medicine_name, sf.name as source_name, tf.name as target_name
      FROM transfer_proposals tp
      JOIN medicines m ON m.id = tp.medicine_id
      JOIN facilities sf ON sf.id = tp.source_facility_id
      JOIN facilities tf ON tf.id = tp.target_facility_id
      ORDER BY CASE tp.status WHEN 'proposed' THEN 1 WHEN 'approved' THEN 2 WHEN 'in_transit' THEN 3 ELSE 4 END, tp.created_at DESC
    `)
    .all() as Array<{
    id: string;
    medicine_id: string;
    medicine_name: string;
    source_facility_id: string;
    source_name: string;
    target_facility_id: string;
    target_name: string;
    batch_id: string;
    lot_code: string;
    quantity: number;
    transit_days: number;
    remaining_transit_days: number;
    status: TransferStatus;
    reason: string;
    impact_summary: string;
    created_at: string;
  }>;

  const transfers: TransferProposal[] = transferRows.map((r) => ({
    id: r.id,
    medicineId: r.medicine_id,
    medicineName: r.medicine_name,
    sourceFacilityId: r.source_facility_id,
    sourceFacilityName: r.source_name,
    targetFacilityId: r.target_facility_id,
    targetFacilityName: r.target_name,
    batchId: r.batch_id,
    lotCode: r.lot_code,
    quantity: r.quantity,
    transitDays: r.transit_days,
    remainingTransitDays: r.remaining_transit_days,
    status: r.status,
    reason: r.reason,
    impactSummary: r.impact_summary,
    createdAt: r.created_at,
  }));

  const orderRows = db
    .prepare(`
      SELECT po.*, m.name as medicine_name, f.name as facility_name
      FROM purchase_orders po
      JOIN medicines m ON m.id = po.medicine_id
      JOIN facilities f ON f.id = po.facility_id
      ORDER BY CASE po.status WHEN 'recommended' THEN 1 WHEN 'ordered' THEN 2 ELSE 3 END, po.created_at DESC
    `)
    .all() as Array<{
    id: string;
    facility_id: string;
    facility_name: string;
    medicine_id: string;
    medicine_name: string;
    quantity: number;
    estimated_arrival_days: number;
    status: OrderStatus;
    total_cost: number;
    reason: string;
    created_at: string;
  }>;

  const purchaseOrders: PurchaseOrder[] = orderRows.map((r) => ({
    id: r.id,
    facilityId: r.facility_id,
    facilityName: r.facility_name,
    medicineId: r.medicine_id,
    medicineName: r.medicine_name,
    quantity: r.quantity,
    estimatedArrivalDays: r.estimated_arrival_days,
    status: r.status,
    totalCost: r.total_cost,
    reason: r.reason,
    createdAt: r.created_at,
  }));

  const logRows = db
    .prepare(`
      SELECT cl.*, f.name as facility_name, m.name as medicine_name
      FROM consumption_logs cl
      JOIN facilities f ON f.id = cl.facility_id
      JOIN medicines m ON m.id = cl.medicine_id
      ORDER BY cl.id DESC
      LIMIT 25
    `)
    .all() as Array<{
    id: number;
    facility_id: string;
    facility_name: string;
    medicine_id: string;
    medicine_name: string;
    sim_day: number;
    units_consumed: number;
    units_expired: number;
    logged_at: string;
  }>;

  const recentLogs: ConsumptionLog[] = logRows.map((r) => ({
    id: r.id,
    facilityId: r.facility_id,
    facilityName: r.facility_name,
    medicineId: r.medicine_id,
    medicineName: r.medicine_name,
    simDay: r.sim_day,
    unitsConsumed: r.units_consumed,
    unitsExpired: r.units_expired,
    loggedAt: r.logged_at,
  }));

  // Build 14-day forecast curves for key at-risk vs healthy comparisons
  const sortedRiskCells = [...matrixCells]
    .filter((c) => c.totalQuantity > 0)
    .sort((a, b) => a.daysUntilStockout - b.daysUntilStockout);

  const curveColors = ['#dc2626', '#0f766e', '#2563eb', '#d97706'];
  const horizonDays = [0, 3, 7, 10, 14];
  const forecastSeries: ForecastCurveSeries[] = sortedRiskCells.slice(0, 4).map((cell, idx) => ({
    id: `${cell.facilityId}-${cell.medicineId}`,
    label: `${cell.medicineName.split('·')[0].trim()} (${cell.facilityName.split('·')[0].trim()})`,
    facilityName: cell.facilityName,
    medicineName: cell.medicineName,
    daysUntilStockout: cell.daysUntilStockout,
    color: curveColors[idx % curveColors.length],
    points: horizonDays.map((d) => ({
      day: d,
      label: d === 0 ? 'Today' : `${d}d`,
      quantity: Number(Math.max(0, cell.totalQuantity - cell.dailyBurnRate * d).toFixed(1)),
    })),
  }));

  // Build top 3 actionable recommendation cards matching the screenshot
  const recommendations: AiRecommendationCard[] = [];
  const criticalCell = sortedRiskCells[0];
  if (criticalCell && criticalCell.daysUntilStockout <= 7.5) {
    const matchingTransfer = transfers.find(
      (t) => t.medicineId === criticalCell.medicineId && t.targetFacilityId === criticalCell.facilityId && t.status === 'proposed'
    );
    recommendations.push({
      id: 'rec-stockout',
      type: 'prevent_stockout',
      severity: 'critical',
      title: `Prevent Stockout: ${criticalCell.medicineName}`,
      description: `${criticalCell.facilityName} has ${criticalCell.totalQuantity} units left (~${criticalCell.daysUntilStockout} days).`,
      ctaLabel: 'Take Action',
      targetView: matchingTransfer ? 'redistribution' : 'procurement',
      relatedTransferId: matchingTransfer?.id,
      medicineId: criticalCell.medicineId,
      facilityId: criticalCell.facilityId,
    });
  }

  const topTransfer = transfers.find((t) => t.status === 'proposed');
  if (topTransfer) {
    recommendations.push({
      id: `rec-trf-${topTransfer.id}`,
      type: 'redistribute',
      severity: 'warning',
      title: `Redistribute ${topTransfer.quantity} units of ${topTransfer.medicineName.split('·')[0].trim()}`,
      description: `Move lot ${topTransfer.lotCode} from ${topTransfer.sourceFacilityName.split('·')[0].trim()} to ${topTransfer.targetFacilityName.split('·')[0].trim()}.`,
      ctaLabel: 'View Plan',
      targetView: 'redistribution',
      relatedTransferId: topTransfer.id,
      medicineId: topTransfer.medicineId,
      facilityId: topTransfer.targetFacilityId,
    });
  }

  const topOrder = purchaseOrders.find((o) => o.status === 'recommended') ?? purchaseOrders[0];
  if (topOrder) {
    recommendations.push({
      id: `rec-po-${topOrder.id}`,
      type: 'procurement',
      severity: 'info',
      title: `Procurement Suggestion: ${topOrder.medicineName.split('·')[0].trim()}`,
      description: `Order ${topOrder.quantity} units for ${topOrder.facilityName.split('·')[0].trim()} (Lead time: ${topOrder.estimatedArrivalDays}d).`,
      ctaLabel: 'Review',
      targetView: 'procurement',
      relatedOrderId: topOrder.id,
      medicineId: topOrder.medicineId,
      facilityId: topOrder.facilityId,
    });
  }

  const atRiskStockoutCount = matrixCells.filter((c) => c.daysUntilStockout <= 7).length;
  const expiringSoonBatches = batches.filter((b) => b.expiresInDays <= 30).length;
  const suggestedTransfersCount = transfers.filter((t) => t.status === 'proposed').length;
  const totalUnitsNetwork = Number(batches.reduce((s, b) => s + b.quantity, 0).toFixed(1));

  return {
    currentSimDay: simRow.current_sim_day,
    kpis: {
      totalMedicinesTracked: medicines.length,
      totalUnitsNetwork,
      atRiskStockoutCount,
      expiringSoonCount: expiringSoonBatches,
      suggestedTransfersCount,
      unitsRescuedByTransfers: simRow.units_rescued,
      expiredWasteUnits: simRow.units_expired_waste,
    },
    facilities,
    medicines,
    batches,
    matrixCells,
    facilityStatuses,
    forecastSeries,
    transfers,
    purchaseOrders,
    recommendations,
    recentLogs,
    auditLogs: getAuditLogs(50),
  };
}

export function addInventoryBatch(input: {
  facilityId: string;
  medicineId: string;
  lotCode: string;
  quantity: number;
  dailyConsumptionRate: number;
  expiresInDays: number;
}): DashboardSnapshot {
  ensureSeeded();
  const db = getDb();
  const fac = db.prepare('SELECT id FROM facilities WHERE id = ?').get(input.facilityId);
  const med = db.prepare('SELECT id FROM medicines WHERE id = ?').get(input.medicineId);
  if (!fac || !med) {
    throw new Error('Please choose a valid hospital facility and medicine.');
  }

  const id = `bat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  db.prepare(`
    INSERT INTO inventory_batches (id, facility_id, medicine_id, lot_code, quantity, daily_consumption_rate, expires_in_days, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    input.facilityId,
    input.medicineId,
    input.lotCode.trim().toUpperCase(),
    input.quantity,
    input.dailyConsumptionRate,
    input.expiresInDays,
    nowIso()
  );
  regenerateRecommendations();
  return getDashboardSnapshot();
}

export function recordDailyUsage(input: {
  facilityId: string;
  medicineId: string;
  unitsUsed: number;
}): DashboardSnapshot {
  ensureSeeded();
  const db = getDb();
  const fac = db.prepare('SELECT id FROM facilities WHERE id = ?').get(input.facilityId);
  const med = db.prepare('SELECT id FROM medicines WHERE id = ?').get(input.medicineId);
  if (!fac || !med) {
    throw new Error('Please choose a valid hospital facility and medicine.');
  }

  const simRow = db.prepare('SELECT current_sim_day FROM simulation_state WHERE id = 1').get() as { current_sim_day: number };
  const batches = db
    .prepare('SELECT * FROM inventory_batches WHERE facility_id = ? AND medicine_id = ? AND quantity > 0 ORDER BY expires_in_days ASC')
    .all(input.facilityId, input.medicineId) as Array<{ id: string; quantity: number }>;

  let remainingToDeduct = input.unitsUsed;
  const updateBatch = db.prepare('UPDATE inventory_batches SET quantity = ?, updated_at = ? WHERE id = ?');
  const ts = nowIso();

  for (const b of batches) {
    if (remainingToDeduct <= 0) break;
    const deduct = Math.min(b.quantity, remainingToDeduct);
    updateBatch.run(Number((b.quantity - deduct).toFixed(2)), ts, b.id);
    remainingToDeduct -= deduct;
  }

  const consumed = Number((input.unitsUsed - remainingToDeduct).toFixed(2));
  if (consumed <= 0) {
    throw new Error('No remaining stock available at this hospital for that medicine.');
  }

  db.prepare(`
    INSERT INTO consumption_logs (facility_id, medicine_id, sim_day, units_consumed, units_expired, logged_at)
    VALUES (?, ?, ?, ?, 0, ?)
  `).run(input.facilityId, input.medicineId, simRow.current_sim_day, consumed, ts);

  regenerateRecommendations();
  return getDashboardSnapshot();
}

export function performTransferAction(
  transferId: string,
  action: 'approve' | 'dispatch' | 'complete' | 'reject'
): DashboardSnapshot {
  const db = getDb();
  const trf = db.prepare('SELECT * FROM transfer_proposals WHERE id = ?').get(transferId) as {
    id: string;
    medicine_id: string;
    source_facility_id: string;
    target_facility_id: string;
    batch_id: string;
    lot_code: string;
    quantity: number;
    transit_days: number;
    remaining_transit_days: number;
    status: TransferStatus;
  } | undefined;

  if (!trf) {
    throw new Error('Transfer proposal not found');
  }

  const ts = nowIso();
  db.exec('BEGIN TRANSACTION');
  try {
    if (action === 'approve' && trf.status === 'proposed') {
      db.prepare("UPDATE transfer_proposals SET status = 'approved' WHERE id = ?").run(trf.id);
    } else if (action === 'dispatch' && (trf.status === 'proposed' || trf.status === 'approved')) {
      const sourceBatch = db.prepare('SELECT * FROM inventory_batches WHERE id = ?').get(trf.batch_id) as {
        id: string;
        quantity: number;
        expires_in_days: number;
        daily_consumption_rate: number;
      } | undefined;

      if (!sourceBatch || sourceBatch.quantity < trf.quantity) {
        throw new Error('Insufficient source batch inventory to dispatch this transfer');
      }

      db.prepare('UPDATE inventory_batches SET quantity = ?, updated_at = ? WHERE id = ?').run(
        Number((sourceBatch.quantity - trf.quantity).toFixed(2)),
        ts,
        sourceBatch.id
      );
      db.prepare("UPDATE transfer_proposals SET status = 'in_transit', remaining_transit_days = ? WHERE id = ?").run(
        trf.transit_days,
        trf.id
      );
    } else if (action === 'complete' && trf.status === 'in_transit') {
      completeInTransitTransfer(db, trf, ts);
    } else if (action === 'reject' && (trf.status === 'proposed' || trf.status === 'approved')) {
      db.prepare("UPDATE transfer_proposals SET status = 'rejected' WHERE id = ?").run(trf.id);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  regenerateRecommendations();
  return getDashboardSnapshot();
}

function completeInTransitTransfer(
  db: ReturnType<typeof getDb>,
  trf: {
    id: string;
    medicine_id: string;
    target_facility_id: string;
    batch_id: string;
    lot_code: string;
    quantity: number;
  },
  ts: string
) {
  const origBatch = db.prepare('SELECT expires_in_days FROM inventory_batches WHERE id = ?').get(trf.batch_id) as
    | { expires_in_days: number }
    | undefined;
  const targetRateRow = db
    .prepare('SELECT daily_consumption_rate FROM inventory_batches WHERE facility_id = ? AND medicine_id = ? LIMIT 1')
    .get(trf.target_facility_id, trf.medicine_id) as { daily_consumption_rate: number } | undefined;

  const newBatchId = `bat-trf-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const remainingExpiry = Math.max(7, origBatch?.expires_in_days ?? 21);
  const targetRate = targetRateRow?.daily_consumption_rate ?? 1.5;

  db.prepare(`
    INSERT INTO inventory_batches (id, facility_id, medicine_id, lot_code, quantity, daily_consumption_rate, expires_in_days, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    newBatchId,
    trf.target_facility_id,
    trf.medicine_id,
    `${trf.lot_code}-TR`,
    trf.quantity,
    targetRate,
    remainingExpiry,
    ts
  );

  db.prepare("UPDATE transfer_proposals SET status = 'completed', remaining_transit_days = 0 WHERE id = ?").run(trf.id);
  db.prepare('UPDATE simulation_state SET units_rescued = units_rescued + ?, last_updated = ? WHERE id = 1').run(
    trf.quantity,
    ts
  );
}

export function performOrderAction(
  orderId: string,
  action: 'order' | 'receive'
): DashboardSnapshot {
  const db = getDb();
  const po = db.prepare('SELECT * FROM purchase_orders WHERE id = ?').get(orderId) as {
    id: string;
    facility_id: string;
    medicine_id: string;
    quantity: number;
    status: OrderStatus;
  } | undefined;

  if (!po) {
    throw new Error('Purchase order not found');
  }

  const ts = nowIso();
  if (action === 'order' && po.status === 'recommended') {
    db.prepare("UPDATE purchase_orders SET status = 'ordered' WHERE id = ?").run(po.id);
  } else if (action === 'receive' && po.status === 'ordered') {
    receiveOrderBatch(db, po, ts);
  }

  regenerateRecommendations();
  return getDashboardSnapshot();
}

function receiveOrderBatch(
  db: ReturnType<typeof getDb>,
  po: { id: string; facility_id: string; medicine_id: string; quantity: number },
  ts: string
) {
  const rateRow = db
    .prepare('SELECT daily_consumption_rate FROM inventory_batches WHERE facility_id = ? AND medicine_id = ? LIMIT 1')
    .get(po.facility_id, po.medicine_id) as { daily_consumption_rate: number } | undefined;

  const batchId = `bat-po-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  db.prepare(`
    INSERT INTO inventory_batches (id, facility_id, medicine_id, lot_code, quantity, daily_consumption_rate, expires_in_days, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 180, ?)
  `).run(
    batchId,
    po.facility_id,
    po.medicine_id,
    `PO-${Math.floor(1000 + Math.random() * 9000)}`,
    po.quantity,
    rateRow?.daily_consumption_rate ?? 2.0,
    ts
  );

  db.prepare("UPDATE purchase_orders SET status = 'received', estimated_arrival_days = 0 WHERE id = ?").run(po.id);
}

export function advanceSimulationDays(days: number): DashboardSnapshot {
  const db = getDb();
  const safeDays = Math.min(30, Math.max(1, Math.floor(days)));

  db.exec('BEGIN TRANSACTION');
  try {
    for (let step = 0; step < safeDays; step++) {
      const simRow = db.prepare('SELECT current_sim_day FROM simulation_state WHERE id = 1').get() as {
        current_sim_day: number;
      };
      const nextDay = simRow.current_sim_day + 1;
      const ts = nowIso();

      // 1. FEFO daily consumption across every facility + medicine pair
      const facilities = db.prepare('SELECT id FROM facilities').all() as Array<{ id: string }>;
      const medicines = db.prepare('SELECT id FROM medicines').all() as Array<{ id: string }>;

      for (const f of facilities) {
        for (const m of medicines) {
          const batches = db
            .prepare(
              'SELECT id, quantity, daily_consumption_rate, expires_in_days FROM inventory_batches WHERE facility_id = ? AND medicine_id = ? AND quantity > 0 ORDER BY expires_in_days ASC'
            )
            .all(f.id, m.id) as Array<{
            id: string;
            quantity: number;
            daily_consumption_rate: number;
            expires_in_days: number;
          }>;

          if (batches.length === 0) continue;

          let toConsume = batches[0].daily_consumption_rate;
          let consumedTotal = 0;

          for (const b of batches) {
            if (toConsume <= 0) break;
            const take = Math.min(b.quantity, toConsume);
            const newQty = Number((b.quantity - take).toFixed(2));
            db.prepare('UPDATE inventory_batches SET quantity = ?, updated_at = ? WHERE id = ?').run(newQty, ts, b.id);
            toConsume -= take;
            consumedTotal += take;
          }

          if (consumedTotal > 0) {
            db.prepare(`
              INSERT INTO consumption_logs (facility_id, medicine_id, sim_day, units_consumed, units_expired, logged_at)
              VALUES (?, ?, ?, ?, 0, ?)
            `).run(f.id, m.id, nextDay, Number(consumedTotal.toFixed(2)), ts);
          }
        }
      }

      // 2. Age all batches by 1 day and expire batches hitting <= 0 days
      db.prepare('UPDATE inventory_batches SET expires_in_days = expires_in_days - 1 WHERE quantity > 0').run();
      const expiredBatches = db
        .prepare('SELECT id, facility_id, medicine_id, quantity FROM inventory_batches WHERE quantity > 0 AND expires_in_days <= 0')
        .all() as Array<{ id: string; facility_id: string; medicine_id: string; quantity: number }>;

      for (const eb of expiredBatches) {
        db.prepare('UPDATE inventory_batches SET quantity = 0, updated_at = ? WHERE id = ?').run(ts, eb.id);
        db.prepare('UPDATE simulation_state SET units_expired_waste = units_expired_waste + ? WHERE id = 1').run(eb.quantity);
        db.prepare(`
          INSERT INTO consumption_logs (facility_id, medicine_id, sim_day, units_consumed, units_expired, logged_at)
          VALUES (?, ?, ?, 0, ?, ?)
        `).run(eb.facility_id, eb.medicine_id, nextDay, eb.quantity, ts);
      }

      // 3. Advance in-transit transfers
      const inTransit = db
        .prepare("SELECT * FROM transfer_proposals WHERE status = 'in_transit'")
        .all() as Array<{
        id: string;
        medicine_id: string;
        target_facility_id: string;
        batch_id: string;
        lot_code: string;
        quantity: number;
        remaining_transit_days: number;
      }>;

      for (const trf of inTransit) {
        const nextTransit = trf.remaining_transit_days - 1;
        if (nextTransit <= 0) {
          completeInTransitTransfer(db, trf, ts);
        } else {
          db.prepare('UPDATE transfer_proposals SET remaining_transit_days = ? WHERE id = ?').run(nextTransit, trf.id);
        }
      }

      // 4. Advance ordered purchase orders
      const activeOrders = db
        .prepare("SELECT * FROM purchase_orders WHERE status = 'ordered'")
        .all() as Array<{
        id: string;
        facility_id: string;
        medicine_id: string;
        quantity: number;
        estimated_arrival_days: number;
      }>;

      for (const po of activeOrders) {
        const nextArrival = po.estimated_arrival_days - 1;
        if (nextArrival <= 0) {
          receiveOrderBatch(db, po, ts);
        } else {
          db.prepare('UPDATE purchase_orders SET estimated_arrival_days = ? WHERE id = ?').run(nextArrival, po.id);
        }
      }

      db.prepare('UPDATE simulation_state SET current_sim_day = ?, last_updated = ? WHERE id = 1').run(nextDay, ts);
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  regenerateRecommendations();
  return getDashboardSnapshot();
}

export function createManualOrder(input: {
  facilityId: string;
  medicineId: string;
  quantity: number;
}): DashboardSnapshot {
  ensureSeeded();
  const db = getDb();
  const fac = db.prepare('SELECT id FROM facilities WHERE id = ?').get(input.facilityId);
  const med = db.prepare('SELECT supplier_lead_days, unit_cost FROM medicines WHERE id = ?').get(input.medicineId) as
    | { supplier_lead_days: number; unit_cost: number }
    | undefined;
  if (!fac || !med) throw new Error('Please select a valid hospital and medicine.');

  const id = `po-man-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  db.prepare(`
    INSERT INTO purchase_orders (id, facility_id, medicine_id, quantity, estimated_arrival_days, status, total_cost, reason, created_at)
    VALUES (?, ?, ?, ?, ?, 'ordered', ?, ?, ?)
  `).run(
    id,
    input.facilityId,
    input.medicineId,
    input.quantity,
    med.supplier_lead_days,
    Number((input.quantity * med.unit_cost).toFixed(2)),
    'Manual restock order placed by staff',
    nowIso()
  );

  regenerateRecommendations();
  return getDashboardSnapshot();
}

export function addFacility(input: {
  name: string;
  code: string;
  facilityType: string;
  region: string;
  coldChainCertified: boolean;
  defaultTransitDays: number;
}): DashboardSnapshot {
  ensureSeeded();
  const db = getDb();

  const existing = db.prepare('SELECT id, transit_days_json FROM facilities').all() as Array<{
    id: string;
    transit_days_json: string;
  }>;

  const cleanCode = input.code.trim().toUpperCase();
  const id = `fac-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;

  const presets = [
    { x: 42, y: 74 },
    { x: 72, y: 26 },
    { x: 20, y: 28 },
    { x: 52, y: 54 },
    { x: 84, y: 40 },
    { x: 34, y: 46 },
  ];
  const slot = presets[existing.length % presets.length];
  const transitDays: Record<string, number> = {};
  const safeDays = Math.max(1, Math.min(7, Math.floor(input.defaultTransitDays)));

  db.exec('BEGIN TRANSACTION');
  try {
    for (const peer of existing) {
      transitDays[peer.id] = safeDays;
      const peerTransit = JSON.parse(peer.transit_days_json) as Record<string, number>;
      peerTransit[id] = safeDays;
      db.prepare('UPDATE facilities SET transit_days_json = ? WHERE id = ?').run(
        JSON.stringify(peerTransit),
        peer.id
      );
    }

    db.prepare(`
      INSERT INTO facilities (id, code, name, facility_type, region, map_x, map_y, cold_chain_certified, transit_days_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      cleanCode,
      `${cleanCode} · ${input.name.trim()}`,
      input.facilityType.trim(),
      input.region.trim(),
      slot.x,
      slot.y,
      input.coldChainCertified ? 1 : 0,
      JSON.stringify(transitDays)
    );

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  regenerateRecommendations();
  return getDashboardSnapshot();
}

