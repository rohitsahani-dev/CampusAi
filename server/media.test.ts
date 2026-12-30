import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_IMAGE_BYTES,
  detectImageFormat,
  validateImageUpload,
  buildSafeMediaPath,
  validateExternalImageUrl,
} from './media';

test('detectImageFormat identifies real JPEG, PNG, and WebP magic bytes and rejects spoofed content', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
  assert.deepEqual(detectImageFormat(jpeg), { mimeType: 'image/jpeg', extension: 'jpg' });

  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  assert.deepEqual(detectImageFormat(png), { mimeType: 'image/png', extension: 'png' });

  const webp = Buffer.concat([
    Buffer.from('RIFF', 'ascii'),
    Buffer.from([0x24, 0x00, 0x00, 0x00]),
    Buffer.from('WEBP', 'ascii'),
    Buffer.from('VP8 ', 'ascii'),
  ]);
  assert.deepEqual(detectImageFormat(webp), { mimeType: 'image/webp', extension: 'webp' });

  const fakeSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  assert.equal(detectImageFormat(fakeSvg), null);

  const html = Buffer.from('<!doctype html><html><body>not an image</body></html>');
  assert.equal(detectImageFormat(html), null);
});

test('validateImageUpload rejects empty, spoofed, and oversized (>5 MB) buffers', () => {
  assert.equal(validateImageUpload(Buffer.alloc(0)).ok, false);
  assert.equal(validateImageUpload(Buffer.from('not-an-image-bytes-here')).ok, false);

  const oversized = Buffer.alloc(MAX_IMAGE_BYTES + 1, 0);
  oversized[0] = 0xff;
  oversized[1] = 0xd8;
  oversized[2] = 0xff;
  assert.equal(validateImageUpload(oversized).ok, false);
});

test('buildSafeMediaPath strips path traversal characters and generates unique UUID paths', () => {
  const p1 = buildSafeMediaPath('institutions', '../../inst_bic_001', 'logo', 'png');
  const p2 = buildSafeMediaPath('institutions', '../../inst_bic_001', 'logo', 'png');
  assert.ok(p1.startsWith('campus-ai/institutions/inst_bic_001/logo-'));
  assert.ok(p1.endsWith('.png'));
  assert.notEqual(p1, p2);
  assert.equal(p1.includes('..'), false);
});

test('validateExternalImageUrl allows HTTPS URLs and empty string while rejecting javascript/data/http', () => {
  assert.equal(validateExternalImageUrl(''), '');
  assert.equal(validateExternalImageUrl('https://cdn.example.edu/logo.png'), 'https://cdn.example.edu/logo.png');
  assert.equal(validateExternalImageUrl('javascript:alert(1)'), null);
  assert.equal(validateExternalImageUrl('data:image/png;base64,iVBORw0KGgo='), null);
  assert.equal(validateExternalImageUrl('http://insecure.example.com/a.png'), null);
});
