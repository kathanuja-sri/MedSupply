import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it } from 'node:test';

const TEST_DB_PATH = path.join(os.tmpdir(), `medsupply-test-${process.pid}.db`);
process.env.MEDSUPPLY_DB_PATH = TEST_DB_PATH;

const { getDb } = await import('../server/db.ts');
const {
  addFacility,
  addInventoryBatch,
  advanceSimulationDays,
  createManualOrder,
  getDashboardSnapshot,
  performOrderAction,
  performTransferAction,
  recordDailyUsage,
  resetAndSeedDatabase,
} = await import('../server/forecasting.ts');
const {
  createRateLimiter,
  getAuditLogs,
  hasAdminUser,
  listUsers,
  logAuditEvent,
  loginWithPassword,
  registerViewerUser,
  securityHeaders,
  setupFirstAdmin,
  updateUserRole,
} = await import('../server/security.ts');

describe('MedSupply Core Forecasting, Security & Persistence', () => {
  beforeEach(() => {
    const db = getDb();
    db.exec('DELETE FROM sessions; DELETE FROM users; DELETE FROM audit_logs; DELETE FROM rate_limits;');
    resetAndSeedDatabase();
  });

  after(() => {
    for (const suffix of ['', '-wal', '-shm']) {
      const target = `${TEST_DB_PATH}${suffix}`;
      if (fs.existsSync(target)) {
        fs.unlinkSync(target);
      }
    }
  });

  it('seeds 3 hospitals, 5 essential medicines, and detects critical stockout & expiry risks', () => {
    const snapshot = getDashboardSnapshot();
    assert.equal(snapshot.currentSimDay, 0);
    assert.equal(snapshot.facilities.length, 3);
    assert.equal(snapshot.medicines.length, 5);
    assert.ok(snapshot.kpis.atRiskStockoutCount >= 1, 'Detects at least one stockout risk');
    assert.ok(snapshot.kpis.suggestedTransfersCount >= 1, 'Generates redistribution proposals');
  });

  it('consumes soonest-expiring batches first (FEFO) when recording daily usage', () => {
    const before = getDashboardSnapshot();
    const facBBatchesBefore = before.batches
      .filter((b) => b.facilityId === 'fac-b' && b.medicineId === 'med-x')
      .sort((a, b) => a.expiresInDays - b.expiresInDays);
    assert.equal(facBBatchesBefore[0].lotCode, 'AMX-2026-B1');

    const afterUsage = recordDailyUsage({ facilityId: 'fac-b', medicineId: 'med-x', unitsUsed: 10 });
    const lot1After = afterUsage.batches.find((b) => b.lotCode === 'AMX-2026-B1');
    const lot2After = afterUsage.batches.find((b) => b.lotCode === 'AMX-2026-B2');
    assert.equal(lot1After?.quantity, facBBatchesBefore[0].quantity - 10);
    assert.equal(lot2After?.quantity, facBBatchesBefore[1].quantity);
  });

  it('executes full redistribution lifecycle and rescues units without expiry waste', () => {
    const initial = getDashboardSnapshot();
    const proposal = initial.transfers.find((t) => t.status === 'proposed');
    assert.ok(proposal, 'Expected at least one proposed transfer');

    performTransferAction(proposal.id, 'approve');
    performTransferAction(proposal.id, 'dispatch');
    const completed = performTransferAction(proposal.id, 'complete');
    assert.equal(completed.kpis.unitsRescuedByTransfers, proposal.quantity);
  });

  it('supports adding custom hospitals, manual purchase orders, and +3d simulation', () => {
    const withNewFac = addFacility({
      name: 'Harbor Trauma Center',
      code: 'FAC-D',
      facilityType: 'Outpatient & Trauma Clinic',
      region: 'Harbor District',
      coldChainCertified: true,
      defaultTransitDays: 1,
    });
    assert.equal(withNewFac.facilities.length, 4);

    const withBatch = addInventoryBatch({
      facilityId: withNewFac.facilities[3].id,
      medicineId: 'med-x',
      lotCode: 'HRB-01',
      quantity: 30,
      dailyConsumptionRate: 2,
      expiresInDays: 40,
    });
    assert.ok(withBatch.batches.some((b) => b.lotCode === 'HRB-01'));

    const withOrder = createManualOrder({ facilityId: 'fac-a', medicineId: 'med-y', quantity: 20 });
    const po = withOrder.purchaseOrders.find((p) => p.status === 'ordered');
    assert.ok(po);
    const received = performOrderAction(po.id, 'receive');
    assert.ok(received.purchaseOrders.some((p) => p.id === po.id && p.status === 'received'));

    const sim = advanceSimulationDays(3);
    assert.equal(sim.currentSimDay, 3);
  });

  it('enforces first-admin lock, lowest-privilege signup, role updates, and audit logs', () => {
    assert.equal(hasAdminUser(), false);
    const admin = setupFirstAdmin({
      name: 'Primary Admin',
      email: 'admin@medsupply.org',
      password: 'SecurePassword1!',
    });
    assert.equal(admin.user.role, 'admin');
    assert.equal(hasAdminUser(), true);

    assert.throws(
      () =>
        setupFirstAdmin({
          name: 'Second Admin',
          email: 'second@medsupply.org',
          password: 'SecurePassword1!',
        }),
      /already registered/i
    );

    const viewer = registerViewerUser({
      name: 'Clinic Nurse',
      email: 'nurse@medsupply.org',
      password: 'SecurePassword1!',
    });
    assert.equal(viewer.user.role, 'viewer');

    const loggedIn = loginWithPassword({ email: 'nurse@medsupply.org', password: 'SecurePassword1!' });
    assert.equal(loggedIn.user.id, viewer.user.id);

    const updated = updateUserRole(viewer.user.id, 'pharmacist');
    assert.equal(updated.role, 'pharmacist');
    assert.equal(listUsers().length, 2);

    logAuditEvent({
      user: admin.user,
      action: 'update_user_role',
      targetType: 'user',
      targetId: viewer.user.id,
      details: 'Promoted Clinic Nurse to pharmacist',
    });
    const logs = getAuditLogs(10);
    assert.equal(logs[0].userEmail, 'admin@medsupply.org');
    assert.equal(logs[0].action, 'update_user_role');
  });

  it('persists rate limiting counters in SQLite and blocks bursts with HTTP 429', () => {
    const limiter = createRateLimiter({
      name: 'unit-test-bucket',
      windowMs: 60_000,
      maxRequests: 3,
      message: 'Rate limit exceeded',
    });

    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) {
      let nextCalled = false;
      let statusCode = 200;
      const fakeReq = { headers: {}, ip: '127.0.0.99', socket: { remoteAddress: '127.0.0.99' } } as never;
      const fakeRes = {
        setHeader() {},
        status(code: number) {
          statusCode = code;
          return { json() {} };
        },
      } as never;
      limiter(fakeReq, fakeRes, () => {
        nextCalled = true;
      });
      statuses.push(nextCalled ? 200 : statusCode);
    }

    assert.deepEqual(statuses, [200, 200, 200, 429]);
  });

  it('applies full security response headers without blocking iframe preview', () => {
    const headers: Record<string, string> = {};
    let nextCalled = false;
    const fakeRes = {
      setHeader(name: string, value: string) {
        headers[name] = value;
      },
    } as never;

    securityHeaders({} as never, fakeRes, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, true);
    assert.equal(headers['X-Content-Type-Options'], 'nosniff');
    assert.equal(headers['Referrer-Policy'], 'no-referrer');
    assert.equal(headers['X-DNS-Prefetch-Control'], 'off');
    assert.equal(headers['X-Permitted-Cross-Domain-Policies'], 'none');
    assert.equal(headers['Cross-Origin-Resource-Policy'], 'same-origin');
    assert.equal(headers['X-Frame-Options'], undefined);
  });
});

