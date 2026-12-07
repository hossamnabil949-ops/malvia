import { getOne } from './_db.js';
import { createHash, timingSafeEqual } from 'node:crypto';

function text(value: unknown, max = 180) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function digest(value: string) {
  return createHash('sha256').update(value).digest();
}

function safeEqual(a: string, b: string) {
  if (!a || !b) return false;
  return timingSafeEqual(digest(a), digest(b));
}

function summaryOf(license: any) {
  const key = text(license?.licenseKey || license?.key, 300).toUpperCase();
  const licenseRef = text(license?.id || license?.licenseId || license?.license_id, 160) ||
    (key ? 'lic_' + digest(key).toString('hex').slice(0, 32) : '');
  const tenantRef = text(license?.tenant || license?.tenantId || license?.tenant_id, 160);
  const status = text(license?.status || license?.state, 50).toLowerCase();
  const expiry = text(license?.expiresAt || license?.expiryDate || license?.expiry || license?.endDate || license?.validUntil, 50);
  const expiryTime = expiry ? Date.parse(expiry) : NaN;
  const suspended = license?.active === false || license?.suspended === true ||
    ['suspended', 'disabled', 'blocked', 'موقوف', 'معلق', 'معلق مؤقتاً', 'معلق مؤقتا', 'غير نشط'].includes(status);

  if (!licenseRef || !tenantRef) return null;
  return {
    licenseRef,
    tenantRef,
    shopName: text(license?.shopName || license?.name || license?.businessName || license?.storeName, 180),
    ownerName: text(license?.ownerName || license?.owner || license?.managerName, 180),
    city: text(license?.city || license?.governorate, 100),
    plan: text(license?.planName || license?.plan || license?.packageName, 100),
    status: suspended ? 'suspended' : Number.isFinite(expiryTime) && expiryTime < Date.now() ? 'expired' : 'active',
    expiry,
  };
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, code: 'METHOD_NOT_ALLOWED' });
  }

  const expected = process.env.MALVIA_CONTROL_PLANE_READ_TOKEN || '';
  const supplied = String(req.headers?.['x-malvia-control-plane-token'] || '');
  if (!safeEqual(expected, supplied)) {
    return res.status(401).json({ ok: false, code: 'BRIDGE_UNAUTHORIZED' });
  }

  const action = text(req.body?.action, 20);
  if (action !== 'validate') {
    return res.status(405).json({ ok: false, code: 'VALIDATION_ONLY' });
  }

  const licenseKey = text(req.body?.licenseKey, 512).toUpperCase();
  if (!licenseKey) {
    return res.status(400).json({ ok: false, code: 'LICENSE_REQUIRED' });
  }

  try {
    const current = await getOne('_registry', 'licenses');
    const licenses = Array.isArray(current?.data) ? current.data : [];
    const matched = licenses.find((item: any) => {
      const storedKey = text(item?.licenseKey || item?.key, 512).toUpperCase();
      return storedKey && safeEqual(storedKey, licenseKey);
    });

    const summary = matched ? summaryOf(matched) : null;
    if (!summary) {
      return res.status(404).json({ ok: false, code: 'LICENSE_NOT_FOUND' });
    }

    return res.status(200).json({
      ok: true,
      mode: 'validate-only',
      summary,
      fingerprint: digest(licenseKey).toString('hex'),
      alreadyBound: false,
    });
  } catch {
    return res.status(503).json({ ok: false, code: 'LICENSE_REGISTRY_UNAVAILABLE' });
  }
}
