import { getOne, putIfVersion } from './_db.js';
import { ApiError, sendError } from './_security.js';
import { requireOwnerSession, handleOwnerAuth } from './_ownerAuth.js';

export default async function handler(req: any, res: any) {
  try {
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
