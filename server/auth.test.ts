import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashPassword,
  verifyPassword,
  hashOpaqueToken,
  timingSafeEqualStrings,
  signSessionToken,
  verifySessionToken,
  hasRolePermission,
  sanitizePermissionsForDemo,
} from './auth';

test('hashPassword and verifyPassword securely validate matching passwords and reject wrong ones', () => {
  const hash = hashPassword('CampusSecure2026!');
  assert.ok(hash.includes(':'));
  assert.equal(verifyPassword('CampusSecure2026!', hash), true);
  assert.equal(verifyPassword('WrongPassword!', hash), false);
  assert.equal(verifyPassword('CampusSecure2026!', 'invalid-hash'), false);
});

test('hashOpaqueToken and timingSafeEqualStrings produce deterministic hashes and safe comparisons', () => {
  const h1 = hashOpaqueToken('token-abc');
  const h2 = hashOpaqueToken('token-abc');
  const h3 = hashOpaqueToken('token-xyz');
  assert.equal(h1.length, 64);
  assert.equal(timingSafeEqualStrings(h1, h2), true);
  assert.equal(timingSafeEqualStrings(h1, h3), false);
  assert.equal(timingSafeEqualStrings('short', 'much-longer-string'), false);
});

test('signSessionToken and verifySessionToken reject tampered or expired tokens', () => {
  const token = signSessionToken({
    sessionId: 'sess_test_1',
    userId: 'u_1',
    email: 'admin@bic.edu.np',
    fullName: 'Admin User',
    activeInstitutionId: 'inst_bic_001',
  });

  const verified = verifySessionToken(token);
  assert.ok(verified);
  assert.equal(verified.sessionId, 'sess_test_1');
  assert.equal(verified.userId, 'u_1');
  assert.equal(verified.activeInstitutionId, 'inst_bic_001');

  // Tamper payload
  const [payload, sig] = token.split('.');
  const tamperedPayload = payload.slice(0, -1) + (payload.endsWith('A') ? 'B' : 'A');
  assert.equal(verifySessionToken(`${tamperedPayload}.${sig}`), null);

  // Expired token
  const expired = signSessionToken(
    { userId: 'u_1', email: 'a@b.c', fullName: 'A', activeInstitutionId: 'inst_1' },
    -10
  );
  assert.equal(verifySessionToken(expired), null);
});

test('hasRolePermission enforces RBAC write-implies-read and denies unauthorized actions', () => {
  const facultyPerms = ['overview:read', 'inquiries:read', 'knowledge:write', 'ai:chat'];
  assert.equal(hasRolePermission(facultyPerms, 'knowledge:write'), true);
  assert.equal(hasRolePermission(facultyPerms, 'knowledge:read'), true);
  assert.equal(hasRolePermission(facultyPerms, 'inquiries:read'), true);
  assert.equal(hasRolePermission(facultyPerms, 'inquiries:write'), false);
  assert.equal(hasRolePermission(facultyPerms, 'team:write'), false);
});

test('sanitizePermissionsForDemo strips wildcard and superadmin permissions for demo users', () => {
  const input = ['*', 'superadmin:all', 'SuperAdmin:Manage', 'overview:read', 'ai:chat', 'inquiries:read'];
  const demoPerms = sanitizePermissionsForDemo(input, true);
  assert.deepEqual(demoPerms, ['overview:read', 'ai:chat', 'inquiries:read']);
  assert.equal(hasRolePermission(demoPerms, 'settings:write'), false);
  assert.equal(hasRolePermission(demoPerms, 'superadmin:all'), false);
  assert.equal(hasRolePermission(demoPerms, 'ai:chat'), true);

  const realPerms = sanitizePermissionsForDemo(input, false);
  assert.deepEqual(realPerms, input);
  assert.equal(hasRolePermission(realPerms, 'settings:write'), true);
});

