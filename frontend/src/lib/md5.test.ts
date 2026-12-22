import { describe, expect, it } from 'vitest';
import { md5Hex } from './md5';

describe('md5Hex', () => {
  it.each([
    ['', 'd41d8cd98f00b204e9800998ecf8427e'],
    ['a', '0cc175b9c0f1b6a831c399e269772661'],
    ['abc', '900150983cd24fb0d6963f7d28e17f72'],
    ['message digest', 'f96b697d7cb7938d525a2f31aaf161d0'],
    ['abcdefghijklmnopqrstuvwxyz', 'c3fcd3d76192e4007dfb496cca67e13b'],
    ['ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', 'd174ab98d277d9f5a5611c2c9f419d9f'],
    ['12345678901234567890123456789012345678901234567890123456789012345678901234567890', '57edf4a22be3c955ac49da2e2107b67a'],
    ['The quick brown fox jumps over the lazy dog, 0123456789 and then some more text to cross the 64-byte block boundary.', '3ea83d01175bdc8fed9a848a43da50f5'],
  ])('matches the RFC 1321 vector for %j', (input, expected) => {
    expect(md5Hex(input)).toBe(expected);
  });

  it('hashes UTF-8 bytes rather than UTF-16 code units', () => {
    expect(md5Hex('päss@example.com')).toBe('e563f2ff04ce64a2d944e70f8049050c');
  });
});
