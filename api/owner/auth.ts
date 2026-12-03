import { handleOwnerAuth } from '../_ownerAuth.js';
export default async function handler(req: any, res: any) {
  try { return await handleOwnerAuth(req, res); }
  catch (error: any) {
    const limited = error?.message === 'RATE_LIMITED';
    if (error?.message === 'OWNER_ORIGIN_INVALID') return res.status(403).json({ code: 'OWNER_ORIGIN_INVALID', error: 'الطلب غير مسموح من هذا المصدر.' });
    if (!limited) console.error('[MALVIA_OWNER_AUTH_ERROR]', { name: error?.name || 'Error', code: error?.code || 'NO_CODE' });
    return res.status(limited ? 429 : 500).json({ code: limited ? 'RATE_LIMITED' : 'INTERNAL', error: limited ? 'محاولات كثيرة، حاول بعد قليل.' : 'تعذر إتمام عملية دخول المالك.' });
  }
}
