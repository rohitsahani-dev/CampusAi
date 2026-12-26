import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  resolveSslConfig,
  serializeInstitution,
  serializeRecordWithDemo,
  formatPgVector,
  checkDatabaseHealth,
  withTransaction,
  closePool,
} from './pg';
import { ALLOWED_PERMISSIONS } from './db';

test('resolveSslConfig enforces verified TLS for Neon/remote hosts and disables SSL only for plain localhost', () => {
  assert.deepEqual(
    resolveSslConfig('postgresql://user:pass@ep-demo.aws.neon.tech/neondb?sslmode=require'),
    { rejectUnauthorized: true }
  );
  assert.equal(resolveSslConfig('postgresql://postgres:pass@localhost:5432/campus'), false);
  assert.deepEqual(
    resolveSslConfig('postgresql://postgres:pass@localhost:5432/campus?sslmode=require'),
    { rejectUnauthorized: true }
  );
});

test('PostgreSQL serializers preserve frontend API compatibility shapes', () => {
  const inst = serializeInstitution({
    id: 'inst_1',
    require_grounding: true,
    enable_citations: false,
    human_escalation: true,
    two_factor_enforced: true,
    ip_restriction_enabled: false,
    is_demo: false,
    grounding_strictness: '0.2',
    storage_limit_bytes: '10737418240',
    allowed_domains: ['bic.edu.np'],
    widget_suggested_questions: ['Fees?'],
    created_at: new Date('2026-01-01T00:00:00.000Z'),
    updated_at: new Date('2026-01-02T00:00:00.000Z'),
  });

  assert.ok(inst);
  assert.equal(inst.require_grounding, 1);
  assert.equal(inst.enable_citations, 0);
  assert.equal(inst.ip_restriction_enabled, 0);
  assert.equal(inst.is_demo, 0);
  assert.equal(inst.grounding_strictness, 0.2);
  assert.equal(inst.storage_limit_bytes, 10737418240);
  assert.equal(inst.allowed_domains, '["bic.edu.np"]');
  assert.equal(inst.widget_suggested_questions, '["Fees?"]');

  const msg = serializeRecordWithDemo({
    id: 'msg_1',
    helpful: true,
    is_read: false,
    escalated: true,
    file_size_bytes: '2048',
    estimated_cost_usd: '0.000180',
  });
  assert.equal(msg.helpful, 1);
  assert.equal(msg.is_read, 0);
  assert.equal(msg.escalated, 1);
  assert.equal(msg.file_size_bytes, 2048);
  assert.equal(msg.estimated_cost_usd, 0.00018);

  const vec = formatPgVector([0.1, -0.25, Number.NaN]);
  assert.equal(vec, '[0.1,-0.25,0]');
  assert.equal(ALLOWED_PERMISSIONS.has('team:write'), true);
  assert.equal(ALLOWED_PERMISSIONS.has('superadmin:*'), false);
});

test(
  'Neon PostgreSQL live integration: connectivity, pgvector, tenant context, and rollback safety',
  { skip: !process.env.DATABASE_URL?.trim() ? 'DATABASE_URL not set in process.env' : false },
  async () => {
    try {
      const health = await checkDatabaseHealth();
      assert.equal(health.ok, true, health.error);
      assert.equal(health.hasVector, true, 'pgvector extension must be installed');

      const testId = `test_rollback_${crypto.randomUUID()}`;
      await assert.rejects(async () => {
        await withTransaction(
          async (client) => {
            await client.query(
              `INSERT INTO leads (id, name, email, institution_name, message)
               VALUES ($1, 'Test', 'test@example.edu', 'Test College', 'Rollback check')`,
              [testId]
            );
            throw new Error('intentional rollback');
          },
          { institutionId: 'inst_bic_001' }
        );
      }, /intentional rollback/);

      const check = await withTransaction((client) =>
        client.query('SELECT id FROM leads WHERE id = $1', [testId])
      );
      assert.equal(check.rowCount, 0);
    } finally {
      await closePool();
    }
  }
);
