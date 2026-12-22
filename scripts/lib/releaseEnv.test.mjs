import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  checkApple,
  checkUpdateKey,
  notarisation,
  readPublicKey,
  signedBy,
} from './releaseEnv.mjs';

const base64 = (value) => Buffer.from(value).toString('base64');

/** A key pair in the format of `tauri signer`, made for the test. */
function pair(id = '12345678') {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  const file = (comment, bytes) => base64(`untrusted comment: ${comment}\n${base64(bytes)}\n`);
  return {
    publicKey: file('minisign public key', Buffer.concat([Buffer.from(`Ed${id}`), raw])),
    sign(data) {
      const digest = createHash('blake2b512').update(data).digest();
      return file(
        'signature',
        Buffer.concat([Buffer.from(`ED${id}`), sign(null, digest, privateKey)]),
      );
    },
  };
}

const levels = (lines) => lines.map((l) => l.level);

describe('update key', () => {
  it('reads a public key, encoded or not, and refuses anything else', () => {
    const { publicKey } = pair();
    expect(readPublicKey(publicKey)?.id.toString()).toBe('12345678');
    expect(readPublicKey(Buffer.from(publicKey, 'base64').toString())).not.toBeNull();
    expect(readPublicKey('hello')).toBeNull();
    expect(readPublicKey(undefined)).toBeNull();
  });

  it('accepts the signature of its own pair only', () => {
    const [mine, other] = [pair(), pair()];
    const data = Buffer.from('baku');
    expect(signedBy(mine.publicKey, mine.sign(data), data)).toBe(true);
    expect(signedBy(mine.publicKey, other.sign(data), data)).toBe(false);
    expect(signedBy(mine.publicKey, mine.sign(data), Buffer.from('other'))).toBe(false);
  });

  it('names what is missing, never a value', () => {
    expect(levels(checkUpdateKey({}))).toEqual(['error', 'error', 'error']);
    const env = {
      BAKU_UPDATE_PUBKEY: pair().publicKey,
      TAURI_SIGNING_PRIVATE_KEY: 'private-value',
      TAURI_SIGNING_PRIVATE_KEY_PASSWORD: '',
    };
    expect(levels(checkUpdateKey(env))).toEqual(['ok']);
    const wrong = checkUpdateKey({ ...env, BAKU_UPDATE_PUBKEY: 'not-a-key' });
    expect(levels(wrong)).toEqual(['error']);
    expect(JSON.stringify(wrong)).not.toMatch(/not-a-key|private-value/);
  });
});

describe('macOS', () => {
  const identity = 'Developer ID Application: Contoso (ABCDE12345)';
  const found = { identities: `1) 0123 "${identity}"\n`, keyFile: true };
  const api = { APPLE_API_ISSUER: 'i', APPLE_API_KEY: 'k', APPLE_API_KEY_PATH: '/k.p8' };

  it('chooses the notarisation credentials', () => {
    expect(notarisation(api)).toBe('api-key');
    expect(notarisation({ APPLE_ID: 'a', APPLE_PASSWORD: 'p', APPLE_TEAM_ID: 't' })).toBe(
      'apple-id',
    );
    expect(notarisation({ APPLE_ID: 'a' })).toBeNull();
  });

  it('checks the certificate and the key file', () => {
    const env = { ...api, APPLE_SIGNING_IDENTITY: identity };
    expect(levels(checkApple(env, found))).toEqual(['ok', 'ok']);
    expect(levels(checkApple(env, { ...found, keyFile: false }))).toEqual(['ok', 'error']);
    expect(levels(checkApple(env, { ...found, identities: '' }))).toEqual(['error', 'ok']);
    const development = { ...env, APPLE_SIGNING_IDENTITY: 'Apple Development: Contoso' };
    expect(levels(checkApple(development, found))).toEqual(['error', 'ok']);
    const partial = { APPLE_SIGNING_IDENTITY: identity, APPLE_ID: 'a' };
    expect(checkApple(partial, found)[1].text).toContain('APPLE_PASSWORD, APPLE_TEAM_ID');
  });
});
