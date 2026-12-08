import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { getDb } from './db.ts';
import type { AuditLogEntry, AuthUser, UserRole } from '../src/types.ts';

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const SESSION_SECRET = process.env.SESSION_SECRET?.trim() || randomBytes(32).toString('hex');

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
  authTokenHash?: string;
}

function nowIso(): string {
  return new Date().toISOString();
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function hashToken(rawToken: string): string {
  return createHmac('sha256', SESSION_SECRET).update(rawToken).digest('hex');
}

function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const actualSalt = salt || randomBytes(16).toString('hex');
  const derived = scryptSync(password, actualSalt, 64).toString('hex');
  return { hash: derived, salt: actualSalt };
}

function verifyPassword(password: string, storedHash: string, storedSalt: string): boolean {
  const derived = scryptSync(password, storedSalt, 64);
  const storedBuf = Buffer.from(storedHash, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return timingSafeEqual(derived, storedBuf);
}

export function getClientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

export function hasAdminUser(): boolean {
  const db = getDb();
  const row = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin'").get() as { count: number };
  return row.count > 0;
}

export function isPasscodeRequired(): boolean {
  return Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
}

function createSessionForUser(userId: string): string {
  const db = getDb();
  const rawToken = randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const sessionId = `ses-${Date.now()}-${randomBytes(4).toString('hex')}`;
  const createdAt = nowIso();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();

  // Opportunistically clean expired sessions
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(createdAt);

  db.prepare(`
    INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(sessionId, userId, tokenHash, expiresAt, createdAt);

  return rawToken;
}

export function setupFirstAdmin(input: {
  name: string;
  email: string;
  password: string;
  passcode?: string;
}): { token: string; user: AuthUser } {
  const cleanName = input.name.trim();
  const cleanEmail = normalizeEmail(input.email);
  if (!cleanName || !cleanEmail.includes('@')) {
    throw new Error('Please enter a valid full name and email address.');
  }
  if (input.password.length < 8) {
    throw new Error('Password must be at least 8 characters long.');
  }

  const configuredPasscode = process.env.ADMIN_PASSCODE?.trim();
  if (configuredPasscode) {
    const provided = (input.passcode ?? '').trim();
    const a = Buffer.from(provided);
    const b = Buffer.from(configuredPasscode);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new Error('Invalid administrator setup passcode.');
    }
  }

  const db = getDb();
  const ts = nowIso();
  const userId = `usr-${Date.now()}-${randomBytes(4).toString('hex')}`;
  const { hash, salt } = hashPassword(input.password);

  db.exec('BEGIN IMMEDIATE');
  try {
    const adminCount = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin'").get() as { count: number };
    if (adminCount.count > 0) {
      throw Object.assign(new Error('An administrator account is already registered. Please sign in.'), {
        statusCode: 409,
      });
    }

    const existingEmail = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
    if (existingEmail) {
      throw Object.assign(new Error('An account with that email already exists.'), { statusCode: 409 });
    }

    db.prepare(`
      INSERT INTO users (id, email, name, role, password_hash, password_salt, created_at)
      VALUES (?, ?, ?, 'admin', ?, ?, ?)
    `).run(userId, cleanEmail, cleanName, hash, salt, ts);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const token = createSessionForUser(userId);
  return {
    token,
    user: { id: userId, email: cleanEmail, name: cleanName, role: 'admin', createdAt: ts },
  };
}

export function registerViewerUser(input: {
  name: string;
  email: string;
  password: string;
}): { token: string; user: AuthUser } {
  const cleanName = input.name.trim();
  const cleanEmail = normalizeEmail(input.email);
  if (!cleanName || !cleanEmail.includes('@')) {
    throw new Error('Please enter a valid full name and email address.');
  }
  if (input.password.length < 8) {
    throw new Error('Password must be at least 8 characters long.');
  }

  const db = getDb();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
  if (existing) {
    throw Object.assign(new Error('An account with that email already exists.'), { statusCode: 409 });
  }

  const ts = nowIso();
  const userId = `usr-${Date.now()}-${randomBytes(4).toString('hex')}`;
  const { hash, salt } = hashPassword(input.password);

  // Public self-signup always receives lowest-privilege 'viewer' role
  db.prepare(`
    INSERT INTO users (id, email, name, role, password_hash, password_salt, created_at)
    VALUES (?, ?, ?, 'viewer', ?, ?, ?)
  `).run(userId, cleanEmail, cleanName, hash, salt, ts);

  const token = createSessionForUser(userId);
  return {
    token,
    user: { id: userId, email: cleanEmail, name: cleanName, role: 'viewer', createdAt: ts },
  };
}

export function loginWithPassword(input: {
  email: string;
  password: string;
}): { token: string; user: AuthUser } {
  const cleanEmail = normalizeEmail(input.email);
  if (!cleanEmail || !input.password) {
    throw Object.assign(new Error('Please enter both email and password.'), { statusCode: 400 });
  }

  const db = getDb();
  const row = db
    .prepare('SELECT id, email, name, role, password_hash, password_salt, created_at FROM users WHERE email = ?')
    .get(cleanEmail) as
    | {
        id: string;
        email: string;
        name: string;
        role: UserRole;
        password_hash: string;
        password_salt: string;
        created_at: string;
      }
    | undefined;

  if (!row || !verifyPassword(input.password, row.password_hash, row.password_salt)) {
    throw Object.assign(new Error('Invalid email or password.'), { statusCode: 401 });
  }

  const token = createSessionForUser(row.id);
  return {
    token,
    user: {
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.role,
      createdAt: row.created_at,
    },
  };
}

export function revokeSession(tokenHash?: string): void {
  if (!tokenHash) return;
  const db = getDb();
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}

export function listUsers(): AuthUser[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT id, email, name, role, created_at FROM users ORDER BY created_at ASC')
    .all() as Array<{
    id: string;
    email: string;
    name: string;
    role: UserRole;
    created_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    email: r.email,
    name: r.name,
    role: r.role,
    createdAt: r.created_at,
  }));
}

export function createUserByAdmin(input: {
  name: string;
  email: string;
  password: string;
  role: UserRole;
}): AuthUser {
  const cleanName = input.name.trim();
  const cleanEmail = normalizeEmail(input.email);
  if (!cleanName || !cleanEmail.includes('@')) {
    throw Object.assign(new Error('Please enter a valid full name and email address.'), { statusCode: 400 });
  }
  if (input.password.length < 8) {
    throw Object.assign(new Error('Password must be at least 8 characters long.'), { statusCode: 400 });
  }
  if (input.role !== 'admin' && input.role !== 'pharmacist' && input.role !== 'viewer') {
    throw Object.assign(new Error('Invalid role specified.'), { statusCode: 400 });
  }

  const db = getDb();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
  if (existing) {
    throw Object.assign(new Error('An account with that email already exists.'), { statusCode: 409 });
  }

  const ts = nowIso();
  const userId = `usr-${Date.now()}-${randomBytes(4).toString('hex')}`;
  const { hash, salt } = hashPassword(input.password);

  db.prepare(`
    INSERT INTO users (id, email, name, role, password_hash, password_salt, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(userId, cleanEmail, cleanName, input.role, hash, salt, ts);

  return { id: userId, email: cleanEmail, name: cleanName, role: input.role, createdAt: ts };
}

export function updateUserRole(targetUserId: string, newRole: UserRole): AuthUser {
  if (newRole !== 'admin' && newRole !== 'pharmacist' && newRole !== 'viewer') {
    throw Object.assign(new Error('Invalid role specified.'), { statusCode: 400 });
  }

  const db = getDb();
  const target = db
    .prepare('SELECT id, email, name, role, created_at FROM users WHERE id = ?')
    .get(targetUserId) as
    | { id: string; email: string; name: string; role: UserRole; created_at: string }
    | undefined;

  if (!target) {
    throw Object.assign(new Error('User account not found.'), { statusCode: 404 });
  }

  if (target.role === 'admin' && newRole !== 'admin') {
    const adminCount = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin'").get() as { count: number };
    if (adminCount.count <= 1) {
      throw Object.assign(new Error('At least one administrator account must remain active.'), { statusCode: 400 });
    }
  }

  db.prepare('UPDATE users SET role = ? WHERE id = ?').run(newRole, targetUserId);
  return {
    id: target.id,
    email: target.email,
    name: target.name,
    role: newRole,
    createdAt: target.created_at,
  };
}

export function logAuditEvent(params: {
  user?: AuthUser | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  details: string;
  ipAddress?: string;
}): void {
  const db = getDb();
  const ts = nowIso();
  db.prepare(`
    INSERT INTO audit_logs (user_id, user_email, user_name, user_role, action, target_type, target_id, details, ip_address, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    params.user?.id ?? null,
    params.user?.email ?? 'system',
    params.user?.name ?? 'System',
    params.user?.role ?? 'system',
    params.action,
    params.targetType,
    params.targetId ?? null,
    params.details,
    params.ipAddress ?? null,
    ts
  );
}

export function getAuditLogs(limit = 60): AuditLogEntry[] {
  const db = getDb();
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
  const rows = db
    .prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?')
    .all(safeLimit) as Array<{
    id: number;
    user_id: string | null;
    user_email: string;
    user_name: string;
    user_role: string;
    action: string;
    target_type: string;
    target_id: string | null;
    details: string;
    ip_address: string | null;
    created_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    userEmail: r.user_email,
    userName: r.user_name,
    userRole: r.user_role,
    action: r.action,
    targetType: r.target_type,
    targetId: r.target_id,
    details: r.details,
    createdAt: r.created_at,
  }));
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const rawToken = authHeader.slice('Bearer '.length).trim();
  if (!rawToken) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const tokenHash = hashToken(rawToken);
  const db = getDb();
  const row = db
    .prepare(`
      SELECT u.id, u.email, u.name, u.role, u.created_at, s.expires_at
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
    `)
    .get(tokenHash) as
    | {
        id: string;
        email: string;
        name: string;
        role: UserRole;
        created_at: string;
        expires_at: string;
      }
    | undefined;

  if (!row) {
    res.status(401).json({ error: 'Your session is invalid or has ended. Please sign in again.' });
    return;
  }

  if (row.expires_at <= nowIso()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
    return;
  }

  req.user = {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    createdAt: row.created_at,
  };
  req.authTokenHash = tokenHash;
  next();
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({
        error: `Access denied. This action requires ${allowedRoles.join(' or ')} permissions.`,
      });
      return;
    }
    next();
  };
}

export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  next();
}

export function createRateLimiter(options: {
  name: string;
  windowMs: number;
  maxRequests: number;
  message: string;
}) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const identity = req.user?.id ? `user:${req.user.id}` : `ip:${getClientIp(req)}`;
    const key = `${options.name}:${identity}`;
    const db = getDb();

    let count = 1;
    let resetAt = now + options.windowMs;

    db.exec('BEGIN IMMEDIATE');
    try {
      // Periodically prune expired windows
      db.prepare('DELETE FROM rate_limits WHERE reset_at <= ?').run(now);
      const row = db
        .prepare('SELECT count, reset_at FROM rate_limits WHERE bucket_key = ?')
        .get(key) as { count: number; reset_at: number } | undefined;

      if (!row || row.reset_at <= now) {
        count = 1;
        resetAt = now + options.windowMs;
        db.prepare(`
          INSERT INTO rate_limits (bucket_key, count, reset_at)
          VALUES (?, ?, ?)
          ON CONFLICT(bucket_key) DO UPDATE SET count = excluded.count, reset_at = excluded.reset_at
        `).run(key, count, resetAt);
      } else {
        count = row.count + 1;
        resetAt = row.reset_at;
        db.prepare('UPDATE rate_limits SET count = ? WHERE bucket_key = ?').run(count, key);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      next(err);
      return;
    }

    const remaining = Math.max(0, options.maxRequests - count);
    res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (count > options.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({ error: options.message });
      return;
    }

    next();
  };
}
