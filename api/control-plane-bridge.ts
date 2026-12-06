import { timingSafeEqual } from 'node:crypto';
import { getOne } from './_db.js';

export const config = { api: { bodyParser: false } };

const BRANCH = 'preview/developer-bridge-readonly-20261206';

function authorized(req: any) {
  const expected = String(process.env.MALVIA_CONTROL_PLANE_TOKEN || '');
  const supplied = String(req.headers['x-malvia-control-plane-token'] || '');
  if (!expected || !supplied) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(supplied);
  return a.length === b.length && timingSafeEqual(a, b);
}

function safeLicense(row: any) {
  return {
    tenantId: String(row?.tenantId ?? ''),
    customerName: String(row?.customerName ?? row?.name ?? ''),
    status: String(row?.status ?? ''),
    plan: String(row?.plan ?? row?.planName ?? ''),
    expiresAt: row?.expiresAt ?? row?.expiryDate ?? row?.expiresOn ?? null,
    userLimit: Number.isFinite(Number(row?.userLimit ?? row?.maxUsers)) ? Number(row?.userLimit ?? row?.maxUsers) : null,
    branchLimit: Number.isFinite(Number(row?.branchLimit ?? row?.maxBranches)) ? Number(row?.branchLimit ?? row?.maxBranches) : null,
  };
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') return res.status(405).json({ code: 'METHOD_NOT_ALLOWED' });
  if (process.env.VERCEL_ENV !== 'preview' || process.env.VERCEL_GIT_COMMIT_REF !== BRANCH) {
    return res.status(404).json({ code: 'NOT_FOUND' });
  }
  if (!authorized(req)) return res.status(401).json({ code: 'BRIDGE_UNAUTHORIZED' });
  try {
    const current = await getOne('_registry', 'licenses');
    const licenses = Array.isArray(current?.data) ? current!.data as any[] : [];
    return res.status(200).json({
      ok: true,
      mode: 'read-only',
      product: process.env.MALVIA_PRODUCT_KEY || 'unknown',
      version: current?.version ?? 0,
      count: licenses.length,
      licenses: licenses.map(safeLicense),
    });
  } catch {
    return res.status(503).json({ ok: false, code: 'REGISTRY_UNAVAILABLE' });
  }
}
