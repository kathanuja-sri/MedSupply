import type { DatabaseSync } from 'node:sqlite';
import type { Facility, InventoryBatch, Medicine } from '../src/types.ts';

export function seedBaselineTables(db: DatabaseSync, timestamp: string): void {
  db.exec('BEGIN TRANSACTION');
  try {
    db.exec(`
      DELETE FROM transfer_proposals;
      DELETE FROM purchase_orders;
      DELETE FROM consumption_logs;
      DELETE FROM inventory_batches;
      DELETE FROM medicines;
      DELETE FROM facilities;
      DELETE FROM simulation_state;
    `);

    db.prepare(`
      INSERT INTO simulation_state (id, current_sim_day, units_rescued, units_expired_waste, last_updated)
      VALUES (1, 0, 0, 0, ?)
    `).run(timestamp);

    const facilities: Facility[] = [
      {
        id: 'fac-a',
        code: 'FAC-A',
        name: 'Facility A · Metro General Hospital',
        facilityType: 'Acute Care Pharmacy',
        region: 'Central District',
        mapX: 24,
        mapY: 66,
        coldChainCertified: true,
        transitDays: { 'fac-b': 1, 'fac-c': 2 },
      },
      {
        id: 'fac-b',
        code: 'FAC-B',
        name: 'Facility B · Northside Medical Center',
        facilityType: 'Regional Distribution Hub',
        region: 'North Corridor',
        mapX: 58,
        mapY: 32,
        coldChainCertified: true,
        transitDays: { 'fac-a': 1, 'fac-c': 1 },
      },
      {
        id: 'fac-c',
        code: 'FAC-C',
        name: 'Facility C · Valley Regional Clinic',
        facilityType: 'Outpatient & Trauma Clinic',
        region: 'East Valley',
        mapX: 80,
        mapY: 62,
        coldChainCertified: true,
        transitDays: { 'fac-a': 2, 'fac-b': 1 },
      },
    ];

    const insertFacility = db.prepare(`
      INSERT INTO facilities (id, code, name, facility_type, region, map_x, map_y, cold_chain_certified, transit_days_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const f of facilities) {
      insertFacility.run(
        f.id,
        f.code,
        f.name,
        f.facilityType,
        f.region,
        f.mapX,
        f.mapY,
        f.coldChainCertified ? 1 : 0,
        JSON.stringify(f.transitDays)
      );
    }

    const medicines: Medicine[] = [
      {
        id: 'med-x',
        code: 'MED-X',
        name: 'Medicine X · Amoxicillin 500mg',
        genericName: 'Amoxicillin Trihydrate',
        category: 'Essential Antibiotic',
        unit: 'units',
        storageTemp: 'ambient',
        supplierLeadDays: 6,
        unitCost: 12.5,
      },
      {
        id: 'med-y',
        code: 'MED-Y',
        name: 'Medicine Y · Insulin Glargine',
        genericName: 'Insulin Glargine 100U/mL',
        category: 'Cold-Chain Endocrine',
        unit: 'units',
        storageTemp: 'cold_chain',
        supplierLeadDays: 3,
        unitCost: 48.0,
      },
      {
        id: 'med-z',
        code: 'MED-Z',
        name: 'Medicine Z · Ceftriaxone 1g IV',
        genericName: 'Ceftriaxone Sodium',
        category: 'Injectable Antibiotic',
        unit: 'units',
        storageTemp: 'ambient',
        supplierLeadDays: 5,
        unitCost: 22.0,
      },
      {
        id: 'med-epi',
        code: 'MED-EPI',
        name: 'Epinephrine 0.3mg Auto-Injector',
        genericName: 'Epinephrine USP',
        category: 'Emergency Anaphylaxis',
        unit: 'units',
        storageTemp: 'ambient',
        supplierLeadDays: 4,
        unitCost: 65.0,
      },
      {
        id: 'med-sal',
        code: 'MED-SAL',
        name: 'Normal Saline 0.9% IV (1000mL)',
        genericName: 'Sodium Chloride 0.9%',
        category: 'Critical IV Fluid',
        unit: 'units',
        storageTemp: 'ambient',
        supplierLeadDays: 3,
        unitCost: 6.75,
      },
    ];

    const insertMedicine = db.prepare(`
      INSERT INTO medicines (id, code, name, generic_name, category, unit, storage_temp, supplier_lead_days, unit_cost)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const m of medicines) {
      insertMedicine.run(
        m.id,
        m.code,
        m.name,
        m.genericName,
        m.category,
        m.unit,
        m.storageTemp,
        m.supplierLeadDays,
        m.unitCost
      );
    }

    const batches: Array<Omit<InventoryBatch, 'updatedAt'>> = [
      { id: 'bat-ax1', facilityId: 'fac-a', medicineId: 'med-x', lotCode: 'AMX-2026-A1', quantity: 5, dailyConsumptionRate: 1.25, expiresInDays: 45 },
      { id: 'bat-bx1', facilityId: 'fac-b', medicineId: 'med-x', lotCode: 'AMX-2026-B1', quantity: 60, dailyConsumptionRate: 2.0, expiresInDays: 18 },
      { id: 'bat-bx2', facilityId: 'fac-b', medicineId: 'med-x', lotCode: 'AMX-2026-B2', quantity: 40, dailyConsumptionRate: 2.0, expiresInDays: 55 },
      { id: 'bat-cx1', facilityId: 'fac-c', medicineId: 'med-x', lotCode: 'AMX-2026-C1', quantity: 20, dailyConsumptionRate: 1.5, expiresInDays: 42 },

      { id: 'bat-ay1', facilityId: 'fac-a', medicineId: 'med-y', lotCode: 'INS-2026-A1', quantity: 80, dailyConsumptionRate: 2.8, expiresInDays: 36 },
      { id: 'bat-by1', facilityId: 'fac-b', medicineId: 'med-y', lotCode: 'INS-2026-B1', quantity: 10, dailyConsumptionRate: 2.0, expiresInDays: 28 },
      { id: 'bat-cy1', facilityId: 'fac-c', medicineId: 'med-y', lotCode: 'INS-2026-C1', quantity: 15, dailyConsumptionRate: 2.5, expiresInDays: 32 },

      { id: 'bat-az1', facilityId: 'fac-a', medicineId: 'med-z', lotCode: 'CEF-2026-A1', quantity: 20, dailyConsumptionRate: 2.2, expiresInDays: 35 },
      { id: 'bat-bz1', facilityId: 'fac-b', medicineId: 'med-z', lotCode: 'CEF-2026-B1', quantity: 15, dailyConsumptionRate: 2.5, expiresInDays: 38 },
      { id: 'bat-cz1', facilityId: 'fac-c', medicineId: 'med-z', lotCode: 'CEF-2026-C1', quantity: 55, dailyConsumptionRate: 2.0, expiresInDays: 22 },
      { id: 'bat-cz2', facilityId: 'fac-c', medicineId: 'med-z', lotCode: 'CEF-2026-C2', quantity: 65, dailyConsumptionRate: 2.0, expiresInDays: 75 },

      { id: 'bat-ae1', facilityId: 'fac-a', medicineId: 'med-epi', lotCode: 'EPI-2026-A1', quantity: 28, dailyConsumptionRate: 1.2, expiresInDays: 60 },
      { id: 'bat-be1', facilityId: 'fac-b', medicineId: 'med-epi', lotCode: 'EPI-2026-B1', quantity: 6, dailyConsumptionRate: 1.2, expiresInDays: 25 },
      { id: 'bat-ce1', facilityId: 'fac-c', medicineId: 'med-epi', lotCode: 'EPI-2026-C1', quantity: 46, dailyConsumptionRate: 1.0, expiresInDays: 29 },

      { id: 'bat-as1', facilityId: 'fac-a', medicineId: 'med-sal', lotCode: 'SAL-2026-A1', quantity: 140, dailyConsumptionRate: 10.0, expiresInDays: 90 },
      { id: 'bat-bs1', facilityId: 'fac-b', medicineId: 'med-sal', lotCode: 'SAL-2026-B1', quantity: 35, dailyConsumptionRate: 8.0, expiresInDays: 40 },
      { id: 'bat-cs1', facilityId: 'fac-c', medicineId: 'med-sal', lotCode: 'SAL-2026-C1', quantity: 210, dailyConsumptionRate: 9.0, expiresInDays: 24 },
    ];

    const insertBatch = db.prepare(`
      INSERT INTO inventory_batches (id, facility_id, medicine_id, lot_code, quantity, daily_consumption_rate, expires_in_days, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const b of batches) {
      insertBatch.run(
        b.id,
        b.facilityId,
        b.medicineId,
        b.lotCode,
        b.quantity,
        b.dailyConsumptionRate,
        b.expiresInDays,
        timestamp
      );
    }

    const insertLog = db.prepare(`
      INSERT INTO consumption_logs (facility_id, medicine_id, sim_day, units_consumed, units_expired, logged_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    insertLog.run('fac-a', 'med-x', -1, 1.25, 0, timestamp);
    insertLog.run('fac-b', 'med-y', -1, 2.0, 0, timestamp);
    insertLog.run('fac-c', 'med-z', -1, 2.0, 0, timestamp);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
