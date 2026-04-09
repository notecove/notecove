/**
 * Tests for ID Utility Functions
 */

import { normalizeNoteId } from '../id-utils';

describe('id-utils', () => {
  describe('normalizeNoteId', () => {
    describe('Full EntityId (36 chars with dashes)', () => {
      it('should normalize uppercase full EntityId to lowercase', () => {
        const input = '550E8400-E29B-41D4-A716-446655440000';
        const result = normalizeNoteId(input);
        expect(result).toBe('550e8400-e29b-41d4-a716-446655440000');
      });

      it('should preserve lowercase full EntityId', () => {
        const input = '550e8400-e29b-41d4-a716-446655440000';
        const result = normalizeNoteId(input);
        expect(result).toBe('550e8400-e29b-41d4-a716-446655440000');
      });

      it('should normalize mixed case full EntityId to lowercase', () => {
        const input = '550e8400-E29B-41d4-A716-446655440000';
        const result = normalizeNoteId(input);
        expect(result).toBe('550e8400-e29b-41d4-a716-446655440000');
      });

      it('should handle all-zero full EntityId', () => {
        const input = '00000000-0000-0000-0000-000000000000';
        const result = normalizeNoteId(input);
        expect(result).toBe('00000000-0000-0000-0000-000000000000');
      });

      it('should handle all-F full EntityId', () => {
        const input = 'FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF';
        const result = normalizeNoteId(input);
        expect(result).toBe('ffffffff-ffff-ffff-ffff-ffffffffffff');
      });
    });

    describe('Base32 ID (26 chars)', () => {
      it('should preserve lowercase Base32 ID unchanged', () => {
        const input = '0a1b2c3d4e5f6g7h8j9kmn0pqr';
        const result = normalizeNoteId(input);
        expect(result).toBe('0a1b2c3d4e5f6g7h8j9kmn0pqr');
      });

      it('should normalize uppercase Base32 ID to lowercase', () => {
        const input = '0A1B2C3D4E5F6G7H8J9KMN0PQR';
        const result = normalizeNoteId(input);
        expect(result).toBe('0a1b2c3d4e5f6g7h8j9kmn0pqr');
      });

      it('should normalize mixed case Base32 ID to lowercase', () => {
        const input = '0a1B2c3D4e5F6g7H8j9KmN0pQr';
        const result = normalizeNoteId(input);
        expect(result).toBe('0a1b2c3d4e5f6g7h8j9kmn0pqr');
      });

      it('should handle all-numeric Base32 ID', () => {
        const input = '01234567890123456789012345';
        const result = normalizeNoteId(input);
        expect(result).toBe('01234567890123456789012345');
      });

      it('should handle all-letter Base32 ID', () => {
        const input = 'abcdefghjkmnpqrstvwxyzabcd';
        const result = normalizeNoteId(input);
        expect(result).toBe('abcdefghjkmnpqrstvwxyzabcd');
      });

      it('should handle Base32 ID with excluded characters (edge case)', () => {
        // Base32 alphabet excludes i, l, o, u but test normalization handles it
        const input = '7zjn42r72k7cgzy589m7jy7f7f';
        const result = normalizeNoteId(input);
        expect(result).toBe('7zjn42r72k7cgzy589m7jy7f7f');
      });
    });

    describe('Compact EntityId (22 chars base64url)', () => {
      it('should preserve compact EntityId unchanged (case-sensitive)', () => {
        const input = 'VQ6EAOKbQdSnFkRmVUQAAA';
        const result = normalizeNoteId(input);
        expect(result).toBe('VQ6EAOKbQdSnFkRmVUQAAA');
      });

      it('should preserve compact EntityId with hyphens and underscores', () => {
        const input = 'j1wOGksuTX-MOzqR0uPzSg';
        const result = normalizeNoteId(input);
        expect(result).toBe('j1wOGksuTX-MOzqR0uPzSg');
      });

      it('should preserve compact EntityId with underscores', () => {
        const input = '____________________AA';
        const result = normalizeNoteId(input);
        expect(result).toBe('____________________AA');
      });

      it('should preserve compact EntityId that is all uppercase', () => {
        const input = 'AAAAAAAAAAAAAAAAAAAAAA';
        const result = normalizeNoteId(input);
        expect(result).toBe('AAAAAAAAAAAAAAAAAAAAAA');
      });

      it('should preserve compact EntityId that is all lowercase', () => {
        const input = 'aaaaaaaaaaaaaaaaaaaaaa';
        const result = normalizeNoteId(input);
        expect(result).toBe('aaaaaaaaaaaaaaaaaaaaaa');
      });

      it('should preserve mixed case compact EntityId', () => {
        const input = 'AbCdEfGhIjKlMnOpQrStUv';
        const result = normalizeNoteId(input);
        expect(result).toBe('AbCdEfGhIjKlMnOpQrStUv');
      });
    });

    describe('Null and undefined handling', () => {
      it('should return null for null input', () => {
        const result = normalizeNoteId(null);
        expect(result).toBeNull();
      });

      it('should return null for undefined input', () => {
        const result = normalizeNoteId(undefined);
        expect(result).toBeNull();
      });
    });

    describe('Invalid ID formats', () => {
      it('should return unchanged for empty string', () => {
        const input = '';
        const result = normalizeNoteId(input);
        expect(result).toBe('');
      });

      it('should return unchanged for invalid length (too short)', () => {
        const input = 'tooshort';
        const result = normalizeNoteId(input);
        expect(result).toBe('tooshort');
      });

      it('should return unchanged for invalid length (23 chars)', () => {
        const input = '12345678901234567890123';
        const result = normalizeNoteId(input);
        expect(result).toBe('12345678901234567890123');
      });

      it('should return unchanged for invalid length (25 chars)', () => {
        const input = '1234567890123456789012345';
        const result = normalizeNoteId(input);
        expect(result).toBe('1234567890123456789012345');
      });

      it('should return unchanged for invalid length (27 chars)', () => {
        const input = '123456789012345678901234567';
        const result = normalizeNoteId(input);
        expect(result).toBe('123456789012345678901234567');
      });

      it('should return unchanged for invalid EntityId format (missing dashes)', () => {
        const input = '550e8400e29b41d4a716446655440000';
        const result = normalizeNoteId(input);
        expect(result).toBe('550e8400e29b41d4a716446655440000');
      });

      it('should return unchanged for malformed EntityId (wrong dash positions)', () => {
        const input = '550e84-00e29b-41d4a-716-446655440000';
        const result = normalizeNoteId(input);
        expect(result).toBe('550e84-00e29b-41d4a-716-446655440000');
      });
    });

    describe('Edge cases', () => {
      it('should handle ID with only numbers and dashes (36 chars)', () => {
        const input = '12345678-1234-1234-1234-123456789012';
        const result = normalizeNoteId(input);
        expect(result).toBe('12345678-1234-1234-1234-123456789012');
      });

      it('should handle whitespace-only input', () => {
        const input = '   ';
        const result = normalizeNoteId(input);
        expect(result).toBe('   ');
      });

      it('should not trim whitespace', () => {
        const input = ' 550e8400-e29b-41d4-a716-446655440000 ';
        const result = normalizeNoteId(input);
        expect(result).toBe(' 550e8400-e29b-41d4-a716-446655440000 ');
      });
    });
  });
});
