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

export function readCoreTables() {
  const db = getDb();
  const simRow = db
    .prepare('SELECT current_sim_day, units_rescued, units_expired_waste FROM simulation_state WHERE id = 1')
    .get() as {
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

  const batchRows = db
    .prepare('SELECT * FROM inventory_batches WHERE quantity > 0 ORDER BY expires_in_days ASC')
    .all() as Array<{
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

function groupBatchesByCell(batches: InventoryBatch[]): Map<string, InventoryBatch[]> {
  const map = new Map<string, InventoryBatch[]>();
  for (const batch of batches) {
    const key = `${batch.facilityId}::${batch.medicineId}`;
    const list = map.get(key);
    if (list) {
      list.push(batch);
    } else {
      map.set(key, [batch]);
    }
  }
  return map;
}

export function computeCellAnalysis(
  facility: Facility,
  medicine: Medicine,
  cellBatches: InventoryBatch[]
): FacilityMedicineCell {
  // Batches arrive pre-sorted by expires_in_days ASC from SQL; sort defensively only if needed
  const sorted = cellBatches.length > 1 ? [...cellBatches].sort((a, b) => a.expiresInDays - b.expiresInDays) : cellBatches;
  let totalQuantityRaw = 0;
  let rateSum = 0;
  let expiringBeforeUseUnits = 0;
  let expiringWithin30DaysUnits = 0;

  for (const b of sorted) {
    totalQuantityRaw += b.quantity;
    rateSum += b.dailyConsumptionRate;
  }

  const totalQuantity = Number(totalQuantityRaw.toFixed(1));
  const dailyBurnRate = sorted.length > 0 ? Number((rateSum / sorted.length).toFixed(2)) : 1.5;
  const daysUntilStockout = dailyBurnRate > 0 ? Number((totalQuantity / dailyBurnRate).toFixed(1)) : 999;
  const earliestExpiryDays = sorted.length > 0 ? sorted[0].expiresInDays : 999;

  // Simulate FEFO consumption to detect units that expire BEFORE being consumed locally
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
  const batchMap = groupBatchesByCell(batches);
  const facilityMap = new Map(facilities.map((f) => [f.id, f]));
  const cellsByMedicine = new Map<string, FacilityMedicineCell[]>();

  for (const f of facilities) {
    for (const m of medicines) {
      const matching = batchMap.get(`${f.id}::${m.id}`) ?? [];
      const cell = computeCellAnalysis(f, m, matching);
      const list = cellsByMedicine.get(m.id);
      if (list) list.push(cell);
      else cellsByMedicine.set(m.id, [cell]);
    }
  }

  db.prepare("DELETE FROM transfer_proposals WHERE status = 'proposed'").run();
  db.prepare("DELETE FROM purchase_orders WHERE status = 'recommended'").run();

  const existingActiveTransfers = db
    .prepare("SELECT medicine_id, target_facility_id FROM transfer_proposals WHERE status IN ('approved', 'in_transit')")
    .all() as Array<{ medicine_id: string; target_facility_id: string }>;
  const activeTransferKeys = new Set(
    existingActiveTransfers.map((t) => `${t.medicine_id}::${t.target_facility_id}`)
  );

  const existingActiveOrders = db
    .prepare("SELECT medicine_id, facility_id FROM purchase_orders WHERE status = 'ordered'")
    .all() as Array<{ medicine_id: string; facility_id: string }>;
  const activeOrderKeys = new Set(existingActiveOrders.map((o) => `${o.medicine_id}::${o.facility_id}`));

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

  db.exec('BEGIN TRANSACTION');
  try {
    for (const med of medicines) {
      const medCells = cellsByMedicine.get(med.id) ?? [];
      const recipients = medCells
        .filter((c) => c.daysUntilStockout <= 7.5)
        .sort((a, b) => a.daysUntilStockout - b.daysUntilStockout);

      const donors = medCells
        .filter((c) => c.totalQuantity > c.dailyBurnRate * 14 || c.expiringBeforeUseUnits >= 5)
        .sort((a, b) => b.expiringBeforeUseUnits - a.expiringBeforeUseUnits || b.daysUntilStockout - a.daysUntilStockout);

      for (const target of recipients) {
        const pairKey = `${med.id}::${target.facilityId}`;
        if (activeTransferKeys.has(pairKey)) continue;

        const neededFor21Days = Math.max(10, Math.ceil(target.dailyBurnRate * 21 - target.totalQuantity));
        let matched = false;
        const targetFac = facilityMap.get(target.facilityId);
        if (!targetFac) continue;

        for (const donor of donors) {
          if (donor.facilityId === target.facilityId) continue;
          const donorFac = facilityMap.get(donor.facilityId);
          if (!donorFac) continue;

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

        if (!matched && !activeOrderKeys.has(pairKey)) {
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
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function getDashboardSnapshot(): DashboardSnapshot {
  ensureSeeded();
  const db = getDb();
  const { simRow, facilities, medicines, batches } = readCoreTables();
  const batchMap = groupBatchesByCell(batches);

  const matrixCells: FacilityMedicineCell[] = [];
  const cellsByFacility = new Map<string, FacilityMedicineCell[]>();

  for (const f of facilities) {
    const fList: FacilityMedicineCell[] = [];
    for (const m of medicines) {
      const matching = batchMap.get(`${f.id}::${m.id}`) ?? [];
      const cell = computeCellAnalysis(f, m, matching);
      matrixCells.push(cell);
      fList.push(cell);
    }
    cellsByFacility.set(f.id, fList);
  }

  const facilityStatuses: FacilityOverviewStatus[] = facilities.map((facility) => {
    const fCells = cellsByFacility.get(facility.id) ?? [];
    let totalUnits = 0;
    let criticalCount = 0;
    let expiringCount = 0;
    let surplusCount = 0;

    for (const c of fCells) {
      totalUnits += c.totalQuantity;
      if (c.daysUntilStockout <= 7) criticalCount += 1;
      if (c.expiringBeforeUseUnits >= 5) expiringCount += 1;
      if (c.riskLevel === 'surplus') surplusCount += 1;
    }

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
      totalUnits: Number(totalUnits.toFixed(1)),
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

  const recommendations: AiRecommendationCard[] = [];
  const criticalCell = sortedRiskCells[0];
  if (criticalCell && criticalCell.daysUntilStockout <= 7.5) {
    const matchingTransfer = transfers.find(
      (t) =>
        t.medicineId === criticalCell.medicineId &&
        t.targetFacilityId === criticalCell.facilityId &&
        t.status === 'proposed'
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

  let atRiskStockoutCount = 0;
  for (const c of matrixCells) {
    if (c.daysUntilStockout <= 7) atRiskStockoutCount += 1;
  }

  let expiringSoonBatches = 0;
  let totalUnitsNetwork = 0;
  for (const b of batches) {
    if (b.expiresInDays <= 30) expiringSoonBatches += 1;
    totalUnitsNetwork += b.quantity;
  }

  let suggestedTransfersCount = 0;
  for (const t of transfers) {
    if (t.status === 'proposed') suggestedTransfersCount += 1;
  }

  return {
    currentSimDay: simRow.current_sim_day,
    kpis: {
      totalMedicinesTracked: medicines.length,
      totalUnitsNetwork: Number(totalUnitsNetwork.toFixed(1)),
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
