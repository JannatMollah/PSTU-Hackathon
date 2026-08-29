import { describe, it, expect } from 'vitest';
import { encodeCursor, decodeCursor } from '../money-request/money-request.service.js';

describe('Cursor Pagination Utilities (Unit)', () => {
  it('correctly roundtrips encode and decode cursor payload', () => {
    const payload = {
      createdAt: '2026-08-29T12:00:00.000Z',
      id: 'e499d6d2-28e4-4d8e-bce4-6ca9e144a19a',
    };

    const encoded = encodeCursor(payload);
    expect(typeof encoded).toBe('string');
    expect(encoded.length).toBeGreaterThan(0);

    const decoded = decodeCursor(encoded);
    expect(decoded).toEqual(payload);
  });

  it('returns null when decoding invalid or malformed cursor string', () => {
    expect(decodeCursor('invalid_base64_json!@#')).toBeNull();
    expect(decodeCursor('')).toBeNull();
    expect(decodeCursor(Buffer.from(JSON.stringify({ bad: 'shape' })).toString('base64url'))).toBeNull();
  });
});
