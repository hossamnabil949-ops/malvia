import { getOne, putIfVersion } from './_db.js';
import { ApiError, sendError } from './_security.js';
import { requireOwnerSession, handleOwnerAuth } from './_ownerAuth.js';

import { createHash, timingSafeEqual } from 'node:crypto';

function bridgeText(value: unknown, max = 180) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}
function bridgeTokenMatches(expected: string, supplied: string) {
  if (!expected || !supplied) return false;
  const a = createHash('sha256').update(expected).digest();
  const b = createHash('sha256').update(supplied).digest();
  return timingSafeEqual(a, b);
}
function bridgeSummary(license: any) {
  const key = bridgeText(license?.licenseKey || license?.key, 300).toUpperCase();
  const licenseRef = bridgeText(license?.id || license?.licenseId || license?.license_id, 160) ||
    (key ? 'lic_' + createHash('sha256').update(key).digest('hex').slice(0, 32) : '');
  const tenantRef = bridgeText(license?.tenant || license?.tenantId || license?.tenant_id, 160);
  const status = bridgeText(license?.status || license?.state, 50).toLowerCase();
  const expiry = bridgeText(license?.expiresAt || license?.expiryDate || license?.expiry || license?.endDate || license?.validUntil, 50);
  const expiryTime = expiry ? Date.parse(expiry) : NaN;
  const suspended = license?.active === false || license?.suspended === true ||
    ['suspended', 'disabled', 'blocked', 'موقوف', 'معلق', 'معلق مؤقتاً', 'معلق مؤقتا', 'غير نشط'].includes(status);
  if (!licenseRef || !tenantRef) return null;
  return {
    licenseRef,
    tenantRef,
    shopName: bridgeText(license?.shopName || license?.name || license?.businessName || license?.storeName, 180),
    ownerName: bridgeText(license?.ownerName || license?.owner || license?.managerName, 180),
    city: bridgeText(license?.city || license?.governorate, 100),
    plan: bridgeText(license?.planName || license?.plan || license?.packageName, 100),
    status: suspended ? 'suspended' : Number.isFinite(expiryTime) && expiryTime < Date.now() ? 'expired' : 'active',
    expiry,
  };
}

export default async function handler(req: any, res: any) {
  try {
    if (String(req.query?.auth || '') === 'control-plane-validate') {
      res.setHeader('Cache-Control', 'no-store, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (req.method !== 'POST') return res.status(405).json({ ok: false, code: 'METHOD_NOT_ALLOWED' });
      const expected = process.env.MALVIA_CONTROL_PLANE_READ_TOKEN || '';
      const supplied = String(req.headers?.['x-malvia-control-plane-token'] || '');
      if (!bridgeTokenMatches(expected, supplied)) return res.status(401).json({ ok: false, code: 'BRIDGE_UNAUTHORIZED' });
      if (String(req.body?.action || '') !== 'validate') return res.status(405).json({ ok: false, code: 'VALIDATION_ONLY' });
      const licenseKey = bridgeText(req.body?.licenseKey, 512).toUpperCase();
      if (!licenseKey) return res.status(400).json({ ok: false, code: 'LICENSE_REQUIRED' });
      const cur = await getOne('_registry', 'licenses');
      const licenses = Array.isArray(cur?.data) ? cur.data : [];
      const matched = licenses.find((item: any) => {
        const storedKey = bridgeText(item?.licenseKey || item?.key, 512).toUpperCase();
        return storedKey && bridgeTokenMatches(storedKey, licenseKey);
      });
      const summary = matched ? bridgeSummary(matched) : null;
      if (!summary) return res.status(404).json({ ok: false, code: 'LICENSE_NOT_FOUND' });
      return res.status(200).json({
        ok: true,
        mode: 'validate-only',
        summary,
        fingerprint: createHash('sha256').update(licenseKey).digest('hex'),
        alreadyBound: false,
      });
    }
    if (String(req.query?.auth || '') === 'control-plane-readonly') {
      res.setHeader('Cache-Control', 'no-store, max-age=0');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (req.method !== 'GET') return res.status(405).json({ ok: false, code: 'METHOD_NOT_ALLOWED' });
      const expected = process.env.MALVIA_CONTROL_PLANE_READ_TOKEN || '';
      const supplied = String(req.headers?.['x-malvia-control-plane-token'] || '');
      if (!bridgeTokenMatches(expected, supplied)) return res.status(401).json({ ok: false, code: 'BRIDGE_UNAUTHORIZED' });
      const cur = await getOne('_registry', 'licenses');
      const licenses = Array.isArray(cur?.data) ? cur.data : [];
      const summaries = licenses.map(bridgeSummary).filter(Boolean);
      return res.status(200).json({
        ok: true,
        mode: 'read-only',
        source: 'production-license-registry',
        version: Number(cur?.version || 0),
        licenseCount: summaries.length,
        licenses: summaries,
      });
    }
    if (String(req.query?.auth || '') === 'owner') return await handleOwnerAuth(req, res);
    if (req.method !== 'GET' && req.method !== 'POST') throw new ApiError('METHOD_NOT_ALLOWED');
    await requireOwnerSession(req);
    if (req.method === 'POST') {
      const origin = String(req.headers?.origin || ''), host = String(req.headers?.host || '');
      if (!origin || !host || new URL(origin).host.toLowerCase() !== host.toLowerCase()) throw new ApiError('ADMIN_UNAUTHORIZED');
    }
    if (req.method === 'GET') {
      const cur = await getOne('_registry', 'licenses');
      return res.status(200).json({ licenses: cur?.data || [], version: cur?.version || 0 });
    }
    const { licenses, baseVersion } = req.body || {};
    if (!Array.isArray(licenses)) throw new ApiError('INVALID_BODY');
    const v = await putIfVersion('_registry', 'licenses', licenses, Number(baseVersion) || 0);
    if (v === null) return res.status(409).json({ conflict: true });
    return res.status(200).json({ version: v });
  } catch (e: any) {
    if (e?.message === 'OWNER_UNAUTHORIZED') return res.status(401).json({ code: 'OWNER_UNAUTHORIZED', error: 'يلزم تسجيل الدخول إلى لوحة المالك.' });
    if (e?.message === 'OWNER_ORIGIN_INVALID') return res.status(403).json({ code: 'OWNER_ORIGIN_INVALID', error: 'الطلب غير مسموح من هذا المصدر.' });
    if (e?.message === 'RATE_LIMITED') return res.status(429).json({ code: 'RATE_LIMITED', error: 'محاولات كثيرة، حاول بعد قليل.' });
    return sendError(res, e);
  }
}
