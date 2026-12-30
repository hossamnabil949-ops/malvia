import { createCipheriv, createDecipheriv, createHash, createHmac, pbkdf2Sync, randomBytes, timingSafeEqual } from 'node:crypto';
import { getOne, putIfVersion } from './_db.js';

const COOKIE = 'malvia_owner_session';
const SESSION_MS = 8 * 60 * 60 * 1000;
const ITERATIONS = 310000;
type OwnerRecord = { pinHash: string; totpSecretEnc: string; totpEnabled: boolean; createdAt: string; recoveryUsedAt?: string };
const sha = (v: string) => createHash('sha256').update(v).digest('hex');
const safeEqual = (a: string, b: string) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
function hashPin(pin: string) {
  const salt = randomBytes(16);
  return 'pbkdf2$' + ITERATIONS + '$' + salt.toString('base64') + '$' + pbkdf2Sync(pin, salt, ITERATIONS, 32, 'sha256').toString('base64');
}
function verifyPin(pin: string, encoded: string) {
  try {
    const [kind, roundsText, saltText, hashText] = encoded.split('$');
    const rounds = Number(roundsText), expected = Buffer.from(hashText || '', 'base64');
    if (kind !== 'pbkdf2' || !Number.isInteger(rounds) || rounds < 200000 || rounds > 1000000 || expected.length !== 32) return false;
    return timingSafeEqual(pbkdf2Sync(pin, Buffer.from(saltText, 'base64'), rounds, 32, 'sha256'), expected);
  } catch { return false; }
}
function encryptionKey() {
  const value = String(process.env.MALVIA_OWNER_TOTP_ENCRYPTION_KEY || '');
  if (!/^[a-f0-9]{64}$/i.test(value)) throw new Error('OWNER_ENCRYPTION_KEY_MISSING');
  return Buffer.from(value, 'hex');
}
function encryptSecret(secret: string) {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const body = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return [iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), body.toString('base64url')].join('.');
}
function decryptSecret(value: string) {
  const [iv, tag, body] = value.split('.');
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(body, 'base64url')), decipher.final()]).toString('utf8');
}
function encode32(bytes: Buffer) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = 0, value = 0, out = '';
  for (const byte of bytes) { value = (value << 8) | byte; bits += 8; while (bits >= 5) { out += alphabet[(value >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits) out += alphabet[(value << (5 - bits)) & 31]; return out;
}
function decode32(input: string) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = 0, value = 0; const out: number[] = [];
  for (const char of input.toUpperCase().replace(/=+$/g, '').replace(/\s/g, '')) { const n = alphabet.indexOf(char); if (n < 0) throw new Error('OWNER_TOTP_INVALID'); value = (value << 5) | n; bits += 5; if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
function totp(secret: string, counter: number) {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', decode32(secret)).update(msg).digest(), offset = digest[digest.length - 1] & 15;
  const n = ((digest[offset] & 127) << 24) | ((digest[offset + 1] & 255) << 16) | ((digest[offset + 2] & 255) << 8) | (digest[offset + 3] & 255);
  return String(n % 1000000).padStart(6, '0');
}
function verifyTotp(secret: string, code: string) {
  if (!/^\d{6}$/.test(code)) return false;
  const counter = Math.floor(Date.now() / 30000);
  return [-1, 0, 1].some(delta => safeEqual(totp(secret, counter + delta), code));
}
async function read<T>(key: string, fallback: T): Promise<{ data: T; version: number }> {
  const row = await getOne('_registry', key); return { data: (row?.data as T) ?? fallback, version: Number(row?.version || 0) };
}
async function write<T>(key: string, fallback: T, mutate: (v: T) => T): Promise<T> {
  for (let i = 0; i < 8; i++) { const current = await read(key, fallback); const next = mutate(current.data); if (await putIfVersion('_registry', key, next, current.version) !== null) return next; }
  throw new Error('OWNER_STORAGE_CONFLICT');
}
async function audit(action: string, metadata: Record<string, unknown> = {}) {
  await write<any[]>('_owner_audit', [], rows => [...rows, { at: new Date().toISOString(), action, metadata }].slice(-2000));
}
async function limit(key: string, max: number, windowMs: number) {
  const now = Date.now(); let blocked = false;
  await write<any[]>('_owner_rate_limits', [], rows => {
    const active = rows.filter(x => Number(x.resetAt) > now && x.key !== key);
    const old = rows.find(x => x.key === key && Number(x.resetAt) > now);
    const next = old ? { ...old, hits: Number(old.hits) + 1 } : { key, hits: 1, resetAt: now + windowMs };
    blocked = next.hits > max; return [...active, next].slice(-1000);
  });
  if (blocked) throw new Error('RATE_LIMITED');
}
function ip(req: any) { return String(req.headers?.['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown'; }
function sameOrigin(req: any) {
  const origin = String(req.headers?.origin || ''), host = String(req.headers?.host || '');
  if (!origin || !host) throw new Error('OWNER_ORIGIN_INVALID');
  const parsed = new URL(origin); if (parsed.host.toLowerCase() !== host.toLowerCase() || !['https:', 'http:'].includes(parsed.protocol)) throw new Error('OWNER_ORIGIN_INVALID');
}
function tokenFrom(req: any) {
  for (const part of String(req.headers?.cookie || '').split(';')) { const i = part.indexOf('='); if (i >= 0 && part.slice(0, i).trim() === COOKIE) { try { return decodeURIComponent(part.slice(i + 1).trim()); } catch { return ''; } } }
  return '';
}
function setCookie(res: any, token: string, age: number) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', COOKIE + '=' + encodeURIComponent(token) + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + Math.floor(age / 1000) + secure);
}
function clearCookie(res: any) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', COOKIE + '=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0' + secure);
}
async function issueSession(res: any) {
  const token = randomBytes(32).toString('base64url'), expiresAt = Date.now() + SESSION_MS;
  await write<any[]>('_owner_sessions', [], rows => [...rows.filter(x => Number(x.expiresAt) > Date.now()), { tokenHash: sha(token), createdAt: Date.now(), expiresAt }].slice(-500));
  setCookie(res, token, SESSION_MS); return new Date(expiresAt).toISOString();
}
export async function ownerSessionValid(req: any) {
  const token = tokenFrom(req); if (token.length < 40) return false;
  const sessions = (await read<any[]>('_owner_sessions', [])).data;
  return sessions.some(x => x.tokenHash === sha(token) && Number(x.expiresAt) > Date.now());
}
export async function requireOwnerSession(req: any) {
  if (!await ownerSessionValid(req)) throw new Error('OWNER_UNAUTHORIZED');
}
export async function handleOwnerAuth(req: any, res: any) {
  const addr = ip(req);
  if (req.method === 'GET') {
    const owner = (await read<OwnerRecord | null>('_owner_auth', null)).data;
    const recoveryToken = String(process.env.MALVIA_OWNER_RECOVERY_TOKEN || '');
    return res.status(200).json({ authenticated: await ownerSessionValid(req), bootstrapAvailable: !owner, recoveryAvailable: process.env.VERCEL_ENV === 'production' && !!owner && !owner.recoveryUsedAt && recoveryToken.length >= 32 && /^[a-f0-9]{64}$/i.test(String(process.env.MALVIA_OWNER_TOTP_ENCRYPTION_KEY || '')) });
  }
  if (req.method !== 'POST') return res.status(405).json({ code: 'METHOD_NOT_ALLOWED' });
  sameOrigin(req); await limit('owner-auth:' + addr, 25, 10 * 60_000);
  const action = String(req.body?.action || '');
  if (action === 'bootstrap') {
    const configured = String(process.env.MALVIA_OWNER_BOOTSTRAP_TOKEN || '');
    const supplied = String(req.body?.bootstrapToken || ''), pin = String(req.body?.pin || '');
    if (configured.length < 32 || !safeEqual(configured, supplied)) return res.status(401).json({ code: 'OWNER_BOOTSTRAP_DENIED', error: 'رمز التهيئة غير صحيح أو غير مضبوط في Preview.' });
    if (pin.length < 12 || pin.length > 128) return res.status(400).json({ code: 'OWNER_PIN_WEAK', error: 'يجب أن يتكون PIN من 12 خانة على الأقل.' });
    const current = (await read<OwnerRecord | null>('_owner_auth', null)).data;
    if (current) return res.status(409).json({ code: 'OWNER_ALREADY_CONFIGURED', error: 'تم إعداد دخول المالك بالفعل.' });
    const secret = encode32(randomBytes(20));
    const record: OwnerRecord = { pinHash: hashPin(pin), totpSecretEnc: encryptSecret(secret), totpEnabled: false, createdAt: new Date().toISOString() };
    await write<OwnerRecord | null>('_owner_auth', null, old => old || record);
    await audit('OWNER_BOOTSTRAP_STARTED');
    const uri = 'otpauth://totp/MALVIA:Owner?secret=' + secret + '&issuer=MALVIA&algorithm=SHA1&digits=6&period=30';
    return res.status(200).json({ setupRequired: true, totpSecret: secret, otpauthUri: uri });
  }

  if (action === 'recover') {
    // Production recovery is enabled only with dedicated server-side secrets and is single-use.
    if (process.env.VERCEL_ENV !== 'production') return res.status(404).json({ code: 'OWNER_RECOVERY_UNAVAILABLE', error: 'استعادة الدخول غير متاحة في هذه البيئة.' });
    const configured = String(process.env.MALVIA_OWNER_RECOVERY_TOKEN || '');
    const supplied = String(req.body?.recoveryToken || ''), newPin = String(req.body?.newPin || '');
    await limit('owner-recovery:' + addr, 3, 15 * 60_000);
    if (configured.length < 32 || !safeEqual(configured, supplied)) {
      await audit('OWNER_RECOVERY_REJECTED');
      return res.status(401).json({ code: 'OWNER_RECOVERY_DENIED', error: 'رمز الاستعادة غير صحيح أو غير مضبوط.' });
    }
    if (newPin.length < 12 || newPin.length > 128) return res.status(400).json({ code: 'OWNER_PIN_WEAK', error: 'يجب أن يتكون PIN الجديد من 12 خانة على الأقل.' });
    const current = (await read<OwnerRecord | null>('_owner_auth', null)).data;
    if (!current) return res.status(409).json({ code: 'OWNER_NOT_CONFIGURED', error: 'لا يوجد حساب مالك لاستعادته.' });
    // Use an unpredictable per-attempt marker; timestamps can collide for concurrent requests.
    const consumedAt = randomBytes(16).toString('hex');
    const secret = encode32(randomBytes(20));
    const recovered = await write<OwnerRecord | null>('_owner_auth', null, old => old && !old.recoveryUsedAt ? {
      ...old, pinHash: hashPin(newPin), totpSecretEnc: encryptSecret(secret), totpEnabled: false, recoveryUsedAt: consumedAt,
    } : old);
    if (recovered?.recoveryUsedAt !== consumedAt) return res.status(409).json({ code: 'OWNER_RECOVERY_USED', error: 'رمز الاستعادة استُخدم من قبل.' });
    await write<any[]>('_owner_sessions', [], rows => rows.map(session => ({ ...session, expiresAt: 0 })));
    await audit('OWNER_RECOVERY_COMPLETED');
    const uri = 'otpauth://totp/MALVIA:Owner?secret=' + secret + '&issuer=MALVIA&algorithm=SHA1&digits=6&period=30';
    return res.status(200).json({ setupRequired: true, totpSecret: secret, otpauthUri: uri });
  }
  if (action === 'confirm-setup') {
    const code = String(req.body?.code || ''), owner = (await read<OwnerRecord | null>('_owner_auth', null)).data;
    if (!owner || owner.totpEnabled || !verifyTotp(decryptSecret(owner.totpSecretEnc), code)) return res.status(401).json({ code: 'OWNER_TOTP_INVALID', error: 'رمز Authenticator غير صحيح.' });
    const enabled = await write<OwnerRecord | null>('_owner_auth', null, old =>
      old && !old.totpEnabled && old.totpSecretEnc === owner.totpSecretEnc ? { ...old, totpEnabled: true } : old
    );
    if (!enabled?.totpEnabled || enabled.totpSecretEnc !== owner.totpSecretEnc) {
      return res.status(409).json({ code: 'OWNER_TOTP_SETUP_STALE', error: 'تغير إعداد Authenticator أثناء التفعيل. أعد بدء الربط.' });
    }
    const expiresAt = await issueSession(res); await audit('OWNER_TOTP_ENABLED');
    return res.status(200).json({ authenticated: true, expiresAt });
  }
  if (action === 'login') {
    const pin = String(req.body?.pin || ''), code = String(req.body?.code || '');
    await limit('owner-login:' + addr, 8, 10 * 60_000);
    const owner = (await read<OwnerRecord | null>('_owner_auth', null)).data;
    const validPin = !!owner && verifyPin(pin, owner.pinHash);
    const validCode = !!owner?.totpEnabled && validPin && verifyTotp(decryptSecret(owner.totpSecretEnc), code);
    if (!validPin || !validCode) { await audit('OWNER_LOGIN_REJECTED'); return res.status(401).json({ code: 'OWNER_INVALID_CREDENTIALS', error: 'PIN أو رمز Authenticator غير صحيح.' }); }
    const expiresAt = await issueSession(res); await audit('OWNER_LOGIN_SUCCEEDED');
    return res.status(200).json({ authenticated: true, expiresAt });
  }
  if (action === 'change-pin') {
    await requireOwnerSession(req);
    await limit('owner-change-pin:' + addr, 5, 10 * 60_000);
    const oldPin = String(req.body?.oldPin || ''), newPin = String(req.body?.newPin || ''), code = String(req.body?.code || '');
    const owner = (await read<OwnerRecord | null>('_owner_auth', null)).data;
    if (!owner || !owner.totpEnabled || !verifyPin(oldPin, owner.pinHash) || !verifyTotp(decryptSecret(owner.totpSecretEnc), code)) {
      await audit('OWNER_PIN_CHANGE_REJECTED');
      return res.status(401).json({ code: 'OWNER_INVALID_CREDENTIALS', error: 'PIN الحالي أو رمز Authenticator غير صحيح.' });
    }
    if (newPin.length < 12 || newPin.length > 128 || newPin === oldPin) return res.status(400).json({ code: 'OWNER_PIN_WEAK', error: 'اختر PIN جديدًا لا يقل عن 12 خانة ويختلف عن الحالي.' });
    await write<OwnerRecord | null>('_owner_auth', null, current => current ? { ...current, pinHash: hashPin(newPin) } : current);
    await write<any[]>('_owner_sessions', [], rows => rows.map(session => ({ ...session, expiresAt: 0 })));
    const expiresAt = await issueSession(res);
    await audit('OWNER_PIN_CHANGED');
    return res.status(200).json({ ok: true, expiresAt });
  }
  if (action === 'logout') {
    const token = tokenFrom(req);
    if (token) await write<any[]>('_owner_sessions', [], rows => rows.map(x => x.tokenHash === sha(token) ? { ...x, expiresAt: 0 } : x));
    clearCookie(res); await audit('OWNER_LOGOUT'); return res.status(200).json({ ok: true });
  }
  return res.status(400).json({ code: 'OWNER_ACTION_INVALID' });
}
