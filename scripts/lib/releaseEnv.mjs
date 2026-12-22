// Checks of the release variables (scripts/release-check.mjs, docs/SIGNATURE.md). Pure functions:
// they receive the environment and return what to say, never the value of a variable.
import { createHash, createPublicKey, verify } from 'node:crypto';

/** One line of the report. `level`: `ok`, `warn` (the release goes on) or `error`. */
const line = (level, text) => ({ level, text });

const isSet = (env, name) => !!env[name]?.trim();

/** The useful line of a minisign file (`tauri signer` encodes the whole file in base64). */
function minisignLine(text) {
  const plain = text.includes('untrusted comment:')
    ? text
    : Buffer.from(text.trim(), 'base64').toString('utf8');
  if (!plain.startsWith('untrusted comment:')) return null;
  return Buffer.from(plain.split('\n')[1] ?? '', 'base64');
}

/** Public key of `tauri signer generate`: `{ id, key }`, or `null` when it is not one. */
export function readPublicKey(text) {
  const raw = minisignLine(text ?? '');
  if (raw?.length !== 42 || raw.subarray(0, 2).toString() !== 'Ed') return null;
  return { id: raw.subarray(2, 10), key: raw.subarray(10) };
}

/** Whether `signature` (content of a `.sig`) of `data` was made with the pair of `publicKey`. */
export function signedBy(publicKey, signature, data) {
  const pub = readPublicKey(publicKey);
  const raw = minisignLine(signature);
  if (!pub || raw?.length !== 74 || !raw.subarray(2, 10).equals(pub.id)) return false;
  // `ED`: signature of the BLAKE2b digest of the file; `Ed` (old format): of the file itself.
  const message =
    raw.subarray(0, 2).toString() === 'ED' ? createHash('blake2b512').update(data).digest() : data;
  // Ed25519 key in the DER envelope that Node expects.
  const der = Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), pub.key]);
  const key = createPublicKey({ key: der, format: 'der', type: 'spki' });
  return verify(null, message, key, raw.subarray(10));
}

/** Variables of the update signature, on every system. */
export function checkUpdateKey(env) {
  const out = [];
  if (!isSet(env, 'BAKU_UPDATE_PUBKEY'))
    out.push(
      line('error', 'BAKU_UPDATE_PUBKEY is not set: the release build will refuse to start.'),
    );
  else if (!readPublicKey(env.BAKU_UPDATE_PUBKEY))
    out.push(line('error', 'BAKU_UPDATE_PUBKEY is not the content of the `.key.pub` file.'));
  else out.push(line('ok', 'BAKU_UPDATE_PUBKEY is a public key of `tauri signer`.'));
  if (!isSet(env, 'TAURI_SIGNING_PRIVATE_KEY'))
    out.push(line('error', 'TAURI_SIGNING_PRIVATE_KEY is not set: nothing could be signed.'));
  // An empty password is allowed (key made without one), an absent one makes the signer ask.
  if (env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD === undefined)
    out.push(line('error', 'TAURI_SIGNING_PRIVATE_KEY_PASSWORD is not set.'));
  return out;
}

const API_KEY = ['APPLE_API_ISSUER', 'APPLE_API_KEY', 'APPLE_API_KEY_PATH'];
const APPLE_ID = ['APPLE_ID', 'APPLE_PASSWORD', 'APPLE_TEAM_ID'];

/** Which credentials the notarisation will use: `api-key`, `apple-id` or `null`. */
export function notarisation(env) {
  if (API_KEY.every((name) => isSet(env, name))) return 'api-key';
  if (APPLE_ID.every((name) => isSet(env, name))) return 'apple-id';
  return null;
}

/**
 * Variables of the macOS signature and notarisation. `identities`: output of
 * `security find-identity -v -p codesigning`; `keyFile`: whether the `.p8` file exists.
 */
export function checkApple(env, { identities, keyFile }) {
  const out = [];
  const identity = env.APPLE_SIGNING_IDENTITY?.trim();
  if (!identity)
    out.push(
      line('error', 'APPLE_SIGNING_IDENTITY is not set: macOS would block the application.'),
    );
  else if (!identity.startsWith('Developer ID Application:'))
    out.push(
      line(
        'error',
        'APPLE_SIGNING_IDENTITY is not a "Developer ID Application: …" certificate (the only kind accepted outside the App Store).',
      ),
    );
  else if (!identities.includes(`"${identity}"`))
    out.push(
      line('error', 'APPLE_SIGNING_IDENTITY: no valid certificate of that name in the keychain.'),
    );
  else out.push(line('ok', 'The Developer ID Application certificate is in the keychain.'));

  const mode = notarisation(env);
  if (!mode) {
    const missing = (names) => names.filter((name) => !isSet(env, name)).join(', ');
    const started = API_KEY.some((name) => isSet(env, name)) ? API_KEY : APPLE_ID;
    out.push(
      line(
        'error',
        API_KEY.concat(APPLE_ID).some((name) => isSet(env, name))
          ? `Notarisation: ${missing(started)} not set.`
          : `Notarisation: set ${API_KEY.join(', ')} (or ${APPLE_ID.join(', ')}).`,
      ),
    );
  } else if (mode === 'api-key' && !keyFile)
    out.push(line('error', 'APPLE_API_KEY_PATH: this file does not exist.'));
  else out.push(line('ok', `Notarisation: every variable is set (${mode}).`));
  return out;
}
