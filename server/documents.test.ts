import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateUploadFile,
  chunkDocumentText,
  scoreChunkRelevance,
  cosineSimilarity,
} from './documents';

test('validateUploadFile accepts supported formats and rejects oversized or invalid extensions', () => {
  assert.equal(validateUploadFile('Admission_Guide_2026.pdf', 'application/pdf', 1024).valid, true);
  assert.equal(validateUploadFile('faq.md', 'text/markdown', 512).valid, true);
  assert.equal(validateUploadFile('malware.exe', 'application/octet-stream', 512).valid, false);
  assert.equal(validateUploadFile('empty.txt', 'text/plain', 0).valid, false);
  assert.equal(validateUploadFile('huge.pdf', 'application/pdf', 30 * 1024 * 1024).valid, false);
});

test('chunkDocumentText splits long text into overlapping chunks with page numbers', () => {
  const sample = Array.from({ length: 12 }, (_, idx) =>
    `Paragraph ${idx + 1}: Students applying for the BSc Computer Science program must submit official transcripts, character certificate, and citizenship proof before August 31.`
  ).join('\n\n');

  const chunks = chunkDocumentText(sample, 450, 80);
  assert.ok(chunks.length >= 3, `Expected >= 3 chunks, got ${chunks.length}`);
  assert.equal(chunks[0].chunkIndex, 0);
  assert.equal(chunks[0].pageNumber, 1);
  assert.ok(chunks[0].tokenEstimate > 10);
});

test('scoreChunkRelevance ranks relevant institutional content significantly higher than unrelated text', () => {
  const relevantChunk =
    'To apply for BSc Computer Science and BIT at Biratnagar International College, candidates must submit +2 marksheet, character certificate, migration certificate, and passport photos.';
  const unrelatedChunk =
    'Campus cafeteria hours are 7:30 AM to 6:00 PM Monday through Friday with vegetarian meal plans.';

  const relevantScore = scoreChunkRelevance(
    'What documents are required for BIT admission?',
    relevantChunk,
    'Admission Guidelines 2026.pdf'
  );
  const unrelatedScore = scoreChunkRelevance(
    'What documents are required for BIT admission?',
    unrelatedChunk,
    'Campus Dining Policy.pdf'
  );

  assert.ok(relevantScore > 0.35, `Expected relevantScore > 0.35, got ${relevantScore}`);
  assert.ok(relevantScore > unrelatedScore * 2);
});

test('cosineSimilarity computes exact normalized vector similarity', () => {
  assert.equal(Math.round(cosineSimilarity([1, 0, 0], [1, 0, 0]) * 1000) / 1000, 1);
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);
});
