import 'dotenv/config';
import { spawn } from 'child_process';
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  addFacility,
  addInventoryBatch,
  advanceSimulationDays,
  createManualOrder,
  getDashboardSnapshot,
  performOrderAction,
  performTransferAction,
  recordDailyUsage,
  resetAndSeedDatabase,
} from './server/forecasting.ts';
import { askSupplyIntelligence, explainSupplyDecision } from './server/gemini.ts';

import {
  createRateLimiter,
  createUserByAdmin,
  getAuditLogs,
  getClientIp,
  hasAdminUser,
  isPasscodeRequired,
  listUsers,
  logAuditEvent,
  loginWithPassword,
  registerViewerUser,
  requireAuth,
  requireRole,
  revokeSession,
  securityHeaders,
  setupFirstAdmin,
  updateUserRole,
  type AuthenticatedRequest,
} from './server/security.ts';

const PORT = 3000;

function runZipScript(rootDir: string, zipPath: string): Promise<void> {
  const scriptPath = path.resolve(rootDir, 'server', 'package_zip.py');
  return new Promise((resolve, reject) => {
    const child = spawn('python3', [scriptPath, rootDir, zipPath], {
      cwd: rootDir,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(stderr.trim() || `Zip packaging exited with code ${code}`));
      }
    });
  });
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(securityHeaders);
  app.use(express.json({ limit: '1mb' }));

  const apiRateLimiter = createRateLimiter({
    name: 'api-general',
    windowMs: 60 * 1000,
    maxRequests: 120,
    message: 'Too many requests. Please wait a moment before trying again.',
  });

  const authRateLimiter = createRateLimiter({
    name: 'api-auth',
    windowMs: 5 * 60 * 1000,
    maxRequests: 20,
    message: 'Too many sign-in attempts. Please wait a few minutes and try again.',
  });

  const aiRateLimiter = createRateLimiter({
    name: 'api-ai',
    windowMs: 60 * 1000,
    maxRequests: 20,
    message: 'AI query limit reached for this minute. Please wait a moment.',
  });

  app.use('/api', apiRateLimiter);

  // --- Authentication & Role Setup Routes ---

  app.get('/api/auth/status', (_req, res) => {
    try {
      res.json({
        hasAdmin: hasAdminUser(),
        passcodeRequired: isPasscodeRequired(),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to check account status' });
    }
  });

  app.post('/api/auth/setup-admin', authRateLimiter, (req, res) => {
    try {
      const { name, email, password, passcode } = req.body ?? {};
      if (
        typeof name !== 'string' ||
        typeof email !== 'string' ||
        typeof password !== 'string' ||
        name.trim().length > 100 ||
        email.trim().length > 160 ||
        password.length > 128
      ) {
        res.status(400).json({ error: 'Valid name, email, and password (8-128 chars) are required.' });
        return;
      }
      const result = setupFirstAdmin({
        name,
        email,
        password,
        passcode: typeof passcode === 'string' ? passcode : undefined,
      });
      logAuditEvent({
        user: result.user,
        action: 'admin_setup',
        targetType: 'user',
        targetId: result.user.id,
        details: `Created primary administrator account (${result.user.email})`,
        ipAddress: getClientIp(req),
      });
      res.status(201).json(result);
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 400;
      res.status(status).json({ error: err instanceof Error ? err.message : 'Failed to create admin account' });
    }
  });

  app.post('/api/auth/register', authRateLimiter, (req, res) => {
    try {
      const { name, email, password } = req.body ?? {};
      if (
        typeof name !== 'string' ||
        typeof email !== 'string' ||
        typeof password !== 'string' ||
        name.trim().length > 100 ||
        email.trim().length > 160 ||
        password.length > 128
      ) {
        res.status(400).json({ error: 'Valid name, email, and password (8-128 chars) are required.' });
        return;
      }
      const result = registerViewerUser({ name, email, password });
      logAuditEvent({
        user: result.user,
        action: 'register',
        targetType: 'user',
        targetId: result.user.id,
        details: `Self-registered staff account (${result.user.email}) with Viewer role`,
        ipAddress: getClientIp(req),
      });
      res.status(201).json(result);
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 400;
      res.status(status).json({ error: err instanceof Error ? err.message : 'Registration failed' });
    }
  });

  app.post('/api/auth/login', authRateLimiter, (req, res) => {
    try {
      const { email, password } = req.body ?? {};
      if (typeof email !== 'string' || typeof password !== 'string') {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }
      const result = loginWithPassword({ email, password });
      logAuditEvent({
        user: result.user,
        action: 'login',
        targetType: 'session',
        targetId: result.user.id,
        details: `Signed in (${result.user.role})`,
        ipAddress: getClientIp(req),
      });
      res.json(result);
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 401;
      res.status(status).json({ error: err instanceof Error ? err.message : 'Sign-in failed' });
    }
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res) => {
    logAuditEvent({
      user: req.user,
      action: 'logout',
      targetType: 'session',
      targetId: req.user?.id ?? null,
      details: 'Signed out',
      ipAddress: getClientIp(req),
    });
    revokeSession(req.authTokenHash);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  // --- Admin User & Role Management ---

  app.get('/api/users', requireAuth, requireRole('admin'), (_req, res) => {
    try {
      res.json({ users: listUsers() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load user accounts' });
    }
  });

  app.post('/api/users', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
    try {
      const { name, email, password, role } = req.body ?? {};
      if (typeof name !== 'string' || typeof email !== 'string' || typeof password !== 'string' || typeof role !== 'string') {
        res.status(400).json({ error: 'Name, email, password, and role are required.' });
        return;
      }
      const created = createUserByAdmin({ name, email, password, role: role as 'admin' | 'pharmacist' | 'viewer' });
      logAuditEvent({
        user: req.user,
        action: 'create_user',
        targetType: 'user',
        targetId: created.id,
        details: `Created account for ${created.name} (${created.email}) as ${created.role}`,
        ipAddress: getClientIp(req),
      });
      res.status(201).json({ user: created, users: listUsers() });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 400;
      res.status(status).json({ error: err instanceof Error ? err.message : 'Failed to create user account' });
    }
  });

  app.patch('/api/users/:id/role', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
    try {
      const { role } = req.body ?? {};
      if (typeof role !== 'string') {
        res.status(400).json({ error: 'Please provide a valid role.' });
        return;
      }
      const updated = updateUserRole(req.params.id, role as 'admin' | 'pharmacist' | 'viewer');
      logAuditEvent({
        user: req.user,
        action: 'update_user_role',
        targetType: 'user',
        targetId: updated.id,
        details: `Updated ${updated.email} role to ${updated.role}`,
        ipAddress: getClientIp(req),
      });
      res.json({ user: updated, users: listUsers() });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 400;
      res.status(status).json({ error: err instanceof Error ? err.message : 'Failed to update user role' });
    }
  });

  app.get('/api/audit-logs', requireAuth, (_req, res) => {
    try {
      res.json({ logs: getAuditLogs(80) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load audit log' });
    }
  });

  // --- Supply Intelligence REST API (Backed by SQLite medsupply.db) ---

  app.get('/api/dashboard', requireAuth, (_req, res) => {
    try {
      const snapshot = getDashboardSnapshot();
      res.json(snapshot);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load dashboard data' });
    }
  });

  app.post('/api/facilities', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
    try {
      const { name, code, facilityType, region, coldChainCertified, defaultTransitDays } = req.body ?? {};
      if (
        typeof name !== 'string' ||
        !name.trim() ||
        name.trim().length > 120 ||
        typeof code !== 'string' ||
        !code.trim() ||
        code.trim().length > 24 ||
        typeof region !== 'string' ||
        !region.trim() ||
        region.trim().length > 80
      ) {
        res.status(400).json({ error: 'Please provide a valid hospital name, short code, and region.' });
        return;
      }
      const safeTransitDays =
        typeof defaultTransitDays === 'number' && Number.isFinite(defaultTransitDays) && defaultTransitDays >= 1
          ? Math.min(30, Math.floor(defaultTransitDays))
          : 1;
      const snapshot = addFacility({
        name,
        code,
        facilityType:
          typeof facilityType === 'string' && facilityType.trim()
            ? facilityType.trim().slice(0, 80)
            : 'Hospital Pharmacy',
        region,
        coldChainCertified: Boolean(coldChainCertified),
        defaultTransitDays: safeTransitDays,
      });
      logAuditEvent({
        user: req.user,
        action: 'add_hospital',
        targetType: 'facility',
        targetId: code.trim().toUpperCase(),
        details: `Added hospital ${code.trim().toUpperCase()} · ${name.trim()} (${region.trim()})`,
        ipAddress: getClientIp(req),
      });
      res.json({ ...snapshot, auditLogs: getAuditLogs(50) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to add hospital' });
    }
  });

  app.post('/api/batches', requireAuth, requireRole('admin', 'pharmacist'), (req: AuthenticatedRequest, res) => {
    try {
      const { facilityId, medicineId, lotCode, quantity, dailyConsumptionRate, expiresInDays } = req.body ?? {};
      if (
        typeof facilityId !== 'string' ||
        !facilityId.trim() ||
        typeof medicineId !== 'string' ||
        !medicineId.trim() ||
        typeof lotCode !== 'string' ||
        !lotCode.trim() ||
        lotCode.trim().length > 64 ||
        typeof quantity !== 'number' ||
        !Number.isFinite(quantity) ||
        quantity <= 0 ||
        quantity > 1_000_000 ||
        typeof dailyConsumptionRate !== 'number' ||
        !Number.isFinite(dailyConsumptionRate) ||
        dailyConsumptionRate <= 0 ||
        dailyConsumptionRate > 100_000 ||
        typeof expiresInDays !== 'number' ||
        !Number.isFinite(expiresInDays) ||
        expiresInDays < 1 ||
        expiresInDays > 3650
      ) {
        res.status(400).json({ error: 'Invalid batch fields. Quantity, daily burn rate, and expiry days must be valid positive numbers.' });
        return;
      }
      const snapshot = addInventoryBatch({
        facilityId,
        medicineId,
        lotCode,
        quantity,
        dailyConsumptionRate,
        expiresInDays: Math.floor(expiresInDays),
      });
      logAuditEvent({
        user: req.user,
        action: 'add_batch',
        targetType: 'batch',
        targetId: lotCode.trim().toUpperCase(),
        details: `Logged batch ${lotCode.trim().toUpperCase()} (${quantity} units, expires in ${Math.floor(expiresInDays)}d) at ${facilityId}`,
        ipAddress: getClientIp(req),
      });
      res.json({ ...snapshot, auditLogs: getAuditLogs(50) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to add inventory batch' });
    }
  });

  app.post('/api/consumption', requireAuth, requireRole('admin', 'pharmacist'), (req: AuthenticatedRequest, res) => {
    try {
      const { facilityId, medicineId, unitsUsed } = req.body ?? {};
      if (
        typeof facilityId !== 'string' ||
        !facilityId.trim() ||
        typeof medicineId !== 'string' ||
        !medicineId.trim() ||
        typeof unitsUsed !== 'number' ||
        !Number.isFinite(unitsUsed) ||
        unitsUsed <= 0 ||
        unitsUsed > 1_000_000
      ) {
        res.status(400).json({ error: 'Invalid usage entry. Units used must be a valid positive number.' });
        return;
      }
      const snapshot = recordDailyUsage({ facilityId, medicineId, unitsUsed });
      logAuditEvent({
        user: req.user,
        action: 'record_usage',
        targetType: 'inventory',
        targetId: `${facilityId}:${medicineId}`,
        details: `Recorded ${unitsUsed} units used for ${medicineId} at ${facilityId}`,
        ipAddress: getClientIp(req),
      });
      res.json({ ...snapshot, auditLogs: getAuditLogs(50) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to log medicine usage' });
    }
  });

  app.post('/api/transfers/:id/action', requireAuth, requireRole('admin', 'pharmacist'), (req: AuthenticatedRequest, res) => {
    try {
      const { action } = req.body ?? {};
      if (action !== 'approve' && action !== 'dispatch' && action !== 'complete' && action !== 'reject') {
        res.status(400).json({ error: 'Unsupported transfer action.' });
        return;
      }
      const snapshot = performTransferAction(req.params.id, action);
      logAuditEvent({
        user: req.user,
        action: `transfer_${action}`,
        targetType: 'transfer',
        targetId: req.params.id,
        details: `Performed '${action}' on transfer ${req.params.id}`,
        ipAddress: getClientIp(req),
      });
      res.json({ ...snapshot, auditLogs: getAuditLogs(50) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update transfer proposal' });
    }
  });

  app.post('/api/orders', requireAuth, requireRole('admin', 'pharmacist'), (req: AuthenticatedRequest, res) => {
    try {
      const { facilityId, medicineId, quantity } = req.body ?? {};
      if (
        typeof facilityId !== 'string' ||
        !facilityId.trim() ||
        typeof medicineId !== 'string' ||
        !medicineId.trim() ||
        typeof quantity !== 'number' ||
        !Number.isFinite(quantity) ||
        quantity <= 0 ||
        quantity > 1_000_000
      ) {
        res.status(400).json({ error: 'Invalid purchase order payload.' });
        return;
      }
      const snapshot = createManualOrder({ facilityId, medicineId, quantity });
      logAuditEvent({
        user: req.user,
        action: 'create_order',
        targetType: 'purchase_order',
        targetId: `${facilityId}:${medicineId}`,
        details: `Placed manual order of ${quantity} units (${medicineId}) for ${facilityId}`,
        ipAddress: getClientIp(req),
      });
      res.json({ ...snapshot, auditLogs: getAuditLogs(50) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create purchase order' });
    }
  });

  app.post('/api/orders/:id/action', requireAuth, requireRole('admin', 'pharmacist'), (req: AuthenticatedRequest, res) => {
    try {
      const { action } = req.body ?? {};
      if (action !== 'order' && action !== 'receive') {
        res.status(400).json({ error: 'Unsupported order action.' });
        return;
      }
      const snapshot = performOrderAction(req.params.id, action);
      logAuditEvent({
        user: req.user,
        action: `order_${action}`,
        targetType: 'purchase_order',
        targetId: req.params.id,
        details: `Marked purchase order ${req.params.id} as '${action === 'order' ? 'ordered' : 'received'}'`,
        ipAddress: getClientIp(req),
      });
      res.json({ ...snapshot, auditLogs: getAuditLogs(50) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update purchase order' });
    }
  });

  app.post('/api/simulate', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const { days, reset } = req.body ?? {};
      if (reset === true) {
        if (req.user?.role !== 'admin') {
          res.status(403).json({ error: 'Access denied. Only administrators can reset the demo database.' });
          return;
        }
        resetAndSeedDatabase();
        logAuditEvent({
          user: req.user,
          action: 'reset_demo',
          targetType: 'simulation',
          targetId: 'day-0',
          details: 'Reset hospital inventory demo to Day 0 baseline',
          ipAddress: getClientIp(req),
        });
        res.json(getDashboardSnapshot());
        return;
      }

      if (req.user?.role !== 'admin' && req.user?.role !== 'pharmacist') {
        res.status(403).json({ error: 'Access denied. Viewer accounts cannot advance simulation days.' });
        return;
      }

      const stepDays = typeof days === 'number' && days > 0 ? Math.min(14, Math.floor(days)) : 1;
      const snapshot = advanceSimulationDays(stepDays);
      logAuditEvent({
        user: req.user,
        action: 'simulate_days',
        targetType: 'simulation',
        targetId: `day-${snapshot.currentSimDay}`,
        details: `Advanced simulation by +${stepDays} day${stepDays === 1 ? '' : 's'} (now Day ${snapshot.currentSimDay})`,
        ipAddress: getClientIp(req),
      });
      res.json({ ...snapshot, auditLogs: getAuditLogs(50) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Simulation step failed' });
    }
  });

  app.post('/api/ai/explain', requireAuth, aiRateLimiter, async (req: AuthenticatedRequest, res) => {
    try {
      const snapshot = getDashboardSnapshot();
      const explanation = await explainSupplyDecision(snapshot, req.body ?? {});
      logAuditEvent({
        user: req.user,
        action: 'ai_explain',
        targetType: 'ai',
        targetId: req.body?.medicineId ?? req.body?.transferId ?? 'network',
        details: 'Requested AI supply decision explanation',
        ipAddress: getClientIp(req),
      });
      res.json(explanation);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'AI explanation failed' });
    }
  });

  app.post('/api/ai/ask', requireAuth, aiRateLimiter, async (req: AuthenticatedRequest, res) => {
    try {
      const { question } = req.body ?? {};
      if (typeof question !== 'string' || !question.trim() || question.trim().length > 500) {
        res.status(400).json({ error: 'Please enter a question (1-500 characters) for Supply Intelligence.' });
        return;
      }
      const snapshot = getDashboardSnapshot();
      const result = await askSupplyIntelligence(snapshot, question.trim());
      logAuditEvent({
        user: req.user,
        action: 'ai_ask',
        targetType: 'ai',
        targetId: 'qa',
        details: `Asked AI: "${question.trim().slice(0, 90)}"`,
        ipAddress: getClientIp(req),
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'AI inquiry failed' });
    }
  });

  app.get('/api/download-zip', requireAuth, requireRole('admin'), async (req: AuthenticatedRequest, res) => {
    try {
      const rootDir = process.cwd();
      const zipPath = path.join(os.tmpdir(), 'project-medsupply.zip');
      await runZipScript(rootDir, zipPath);
      logAuditEvent({
        user: req.user,
        action: 'export_source_zip',
        targetType: 'system',
        targetId: 'zip',
        details: 'Exported clean source archive',
        ipAddress: getClientIp(req),
      });
      res.download(zipPath, 'project-medsupply.zip');
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to package source zip' });
    }
  });

  // --- Vite Dev Middleware / Production Static Serving ---
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Project MedSupply server listening on http://localhost:${PORT}`);
  });
}

startServer();
