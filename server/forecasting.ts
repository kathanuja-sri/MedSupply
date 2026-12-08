import { randomInt, randomUUID } from 'node:crypto';
import { getDb } from './db.ts';
import { ensureSeeded, getDashboardSnapshot, regenerateRecommendations, resetAndSeedDatabase } from './analysis.ts';
import type { DashboardSnapshot, OrderStatus, TransferStatus } from '../src/types.ts';

export { ensureSeeded, getDashboardSnapshot, regenerateRecommendations, resetAndSeedDatabase };

function nowIso(): string {
  return new Date().toISOString();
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

  const id = `bat-${randomUUID().slice(0, 12)}`;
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
    .prepare('SELECT id, quantity FROM inventory_batches WHERE facility_id = ? AND medicine_id = ? AND quantity > 0 ORDER BY expires_in_days ASC')
    .all(input.facilityId, input.medicineId) as Array<{ id: string; quantity: number }>;

  let remainingToDeduct = input.unitsUsed;
  const updateBatch = db.prepare('UPDATE inventory_batches SET quantity = ?, updated_at = ? WHERE id = ?');
  const ts = nowIso();

  db.exec('BEGIN TRANSACTION');
  try {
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
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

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
      const sourceBatch = db.prepare('SELECT id, quantity FROM inventory_batches WHERE id = ?').get(trf.batch_id) as {
        id: string;
        quantity: number;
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

  const newBatchId = `bat-trf-${randomUUID().slice(0, 10)}`;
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

export function performOrderAction(orderId: string, action: 'order' | 'receive'): DashboardSnapshot {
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

  const batchId = `bat-po-${randomUUID().slice(0, 10)}`;
  const lotNum = randomInt(1000, 9999);
  db.prepare(`
    INSERT INTO inventory_batches (id, facility_id, medicine_id, lot_code, quantity, daily_consumption_rate, expires_in_days, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 180, ?)
  `).run(
    batchId,
    po.facility_id,
    po.medicine_id,
    `PO-${lotNum}`,
    po.quantity,
    rateRow?.daily_consumption_rate ?? 2.0,
    ts
  );

  db.prepare("UPDATE purchase_orders SET status = 'received', estimated_arrival_days = 0 WHERE id = ?").run(po.id);
}

export function advanceSimulationDays(days: number): DashboardSnapshot {
  const db = getDb();
  const safeDays = Math.min(30, Math.max(1, Math.floor(days)));

  // Prepare reusable SQLite statements outside simulation loop (eliminates N+1 prepare overhead)
  const getSimDayStmt = db.prepare('SELECT current_sim_day FROM simulation_state WHERE id = 1');
  const getAllActiveBatchesStmt = db.prepare(
    'SELECT id, facility_id, medicine_id, quantity, daily_consumption_rate, expires_in_days FROM inventory_batches WHERE quantity > 0 ORDER BY expires_in_days ASC'
  );
  const updateBatchQtyStmt = db.prepare('UPDATE inventory_batches SET quantity = ?, updated_at = ? WHERE id = ?');
  const insertLogStmt = db.prepare(`
    INSERT INTO consumption_logs (facility_id, medicine_id, sim_day, units_consumed, units_expired, logged_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const ageBatchesStmt = db.prepare('UPDATE inventory_batches SET expires_in_days = expires_in_days - 1 WHERE quantity > 0');
  const getExpiredStmt = db.prepare(
    'SELECT id, facility_id, medicine_id, quantity FROM inventory_batches WHERE quantity > 0 AND expires_in_days <= 0'
  );
  const addWasteStmt = db.prepare('UPDATE simulation_state SET units_expired_waste = units_expired_waste + ? WHERE id = 1');
  const getInTransitStmt = db.prepare("SELECT * FROM transfer_proposals WHERE status = 'in_transit'");
  const updateTransitStmt = db.prepare('UPDATE transfer_proposals SET remaining_transit_days = ? WHERE id = ?');
  const getOrderedStmt = db.prepare("SELECT * FROM purchase_orders WHERE status = 'ordered'");
  const updateOrderArrivalStmt = db.prepare('UPDATE purchase_orders SET estimated_arrival_days = ? WHERE id = ?');
  const updateSimDayStmt = db.prepare('UPDATE simulation_state SET current_sim_day = ?, last_updated = ? WHERE id = 1');

  db.exec('BEGIN TRANSACTION');
  try {
    for (let step = 0; step < safeDays; step++) {
      const simRow = getSimDayStmt.get() as { current_sim_day: number };
      const nextDay = simRow.current_sim_day + 1;
      const ts = nowIso();

      // 1. Single-query FEFO consumption grouped by facility + medicine
      const allBatches = getAllActiveBatchesStmt.all() as Array<{
        id: string;
        facility_id: string;
        medicine_id: string;
        quantity: number;
        daily_consumption_rate: number;
        expires_in_days: number;
      }>;

      const grouped = new Map<string, typeof allBatches>();
      for (const b of allBatches) {
        const key = `${b.facility_id}::${b.medicine_id}`;
        const list = grouped.get(key);
        if (list) list.push(b);
        else grouped.set(key, [b]);
      }

      for (const cellBatches of grouped.values()) {
        let toConsume = cellBatches[0].daily_consumption_rate;
        let consumedTotal = 0;

        for (const b of cellBatches) {
          if (toConsume <= 0) break;
          const take = Math.min(b.quantity, toConsume);
          const newQty = Number((b.quantity - take).toFixed(2));
          updateBatchQtyStmt.run(newQty, ts, b.id);
          toConsume -= take;
          consumedTotal += take;
        }

        if (consumedTotal > 0) {
          insertLogStmt.run(
            cellBatches[0].facility_id,
            cellBatches[0].medicine_id,
            nextDay,
            Number(consumedTotal.toFixed(2)),
            0,
            ts
          );
        }
      }

      // 2. Age all batches by 1 day and expire batches hitting <= 0 days
      ageBatchesStmt.run();
      const expiredBatches = getExpiredStmt.all() as Array<{
        id: string;
        facility_id: string;
        medicine_id: string;
        quantity: number;
      }>;

      for (const eb of expiredBatches) {
        updateBatchQtyStmt.run(0, ts, eb.id);
        addWasteStmt.run(eb.quantity);
        insertLogStmt.run(eb.facility_id, eb.medicine_id, nextDay, 0, eb.quantity, ts);
      }

      // 3. Advance in-transit transfers
      const inTransit = getInTransitStmt.all() as Array<{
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
          updateTransitStmt.run(nextTransit, trf.id);
        }
      }

      // 4. Advance ordered purchase orders
      const activeOrders = getOrderedStmt.all() as Array<{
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
          updateOrderArrivalStmt.run(nextArrival, po.id);
        }
      }

      updateSimDayStmt.run(nextDay, ts);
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

  const id = `po-man-${randomUUID().slice(0, 10)}`;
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
  const id = `fac-${randomUUID().slice(0, 8)}`;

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

  const updatePeerStmt = db.prepare('UPDATE facilities SET transit_days_json = ? WHERE id = ?');
  db.exec('BEGIN TRANSACTION');
  try {
    for (const peer of existing) {
      transitDays[peer.id] = safeDays;
      const peerTransit = JSON.parse(peer.transit_days_json) as Record<string, number>;
      peerTransit[id] = safeDays;
      updatePeerStmt.run(JSON.stringify(peerTransit), peer.id);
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
