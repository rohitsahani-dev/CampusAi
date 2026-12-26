import test from 'node:test';
import assert from 'node:assert/strict';
import { formatBytes, isValidEmail, formatUsdEstimate } from './format';

test('formatBytes formats byte sizes cleanly', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1024), '1.0 KB');
  assert.equal(formatBytes(2.4 * 1024 * 1024), '2.4 MB');
});

test('isValidEmail validates institutional email addresses', () => {
  assert.equal(isValidEmail('rohit@bic.edu.np'), true);
  assert.equal(isValidEmail('not-an-email'), false);
  assert.equal(isValidEmail(''), false);
});

test('formatUsdEstimate formats sub-cent and standard amounts', () => {
  assert.equal(formatUsdEstimate(0), '$0.00');
  assert.equal(formatUsdEstimate(0.0012), '$0.0012');
  assert.equal(formatUsdEstimate(1.456), '$1.46');
});
