import { currencyCode } from '../utils/currency';
import { createHash, randomUUID } from 'node:crypto';
import { commitSyncBatch, getAuthenticatedEmployee, getOne } from '../../api/_db.js';
import { clientIp, findLicense, isBackupLicenseActive, rateLimit } from '../../api/_security.js';
import { createJournalEntry } from '../utils/accountingCore.js';

const isManager = (employee: any) => ['مدير عام','ADMIN','OWNER','SUPER_ADMIN'].includes(String(employee?.role || '').trim().toUpperCase());
const canDraft = (employee: any) => {
  const p = employee?.permissions;
  return isManager(employee)
    || (Array.isArray(p) ? p.includes('canPostAccountingJournal') : p?.canPostAccountingJournal === true);
};
const canPost = (employee: any) => { const p = employee?.permissions; return isManager(employee) || (Array.isArray(p) ? p.includes('canPostAccountingJournal') : p?.canPostAccountingJournal === true); };

export default async function handler(req: any, res: any) {
  try {
    if (!['GET','POST'].includes(req.method)) return res.status(405).json({ code:'METHOD_NOT_ALLOWED' });
    const licenseKey = String(req.headers['x-license-key'] || '').trim();
    if (!licenseKey) return res.status(401).json({ code:'LICENSE_REQUIRED' });
    rateLimit('accounting-journals:' + clientIp(req), 90, 60_000);
    const license = await findLicense(licenseKey);
    if (!isBackupLicenseActive(license)) return res.status(403).json({ code:'LICENSE_INVALID' });
    const bearer = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i)?.[1] || '';
    if (!bearer) return res.status(401).json({ code:'EMPLOYEE_SESSION_REQUIRED' });
    const tenant = String(license.tenantId);
    const employee = await getAuthenticatedEmployee(tenant, createHash('sha256').update(bearer).digest('hex'));
    if (!employee) return res.status(401).json({ code:'EMPLOYEE_SESSION_INVALID' });
    const actorId = String(employee.id || '');
    const actorName = String(employee.name || employee.employeeName || employee.username || 'المستخدم').slice(0,120);
    const draftRow = await getOne(tenant, 'accountingJournalDrafts');
    const drafts: any[] = Array.isArray(draftRow?.data) ? draftRow!.data as any[] : [];
    if (req.method === 'GET') return res.status(200).json({ drafts: drafts.filter(d => d.createdById === actorId || isManager(employee)) });
    if (!canDraft(employee)) return res.status(403).json({ code:'ACCOUNTING_DRAFT_FORBIDDEN' });
    const body = req.body || {};
    const action = String(body.action || '');
    const draftId = String(body.draftId || '');
    const nextDrafts = [...drafts];
    const accountsRow = await getOne(tenant, 'accountingAccounts');
    const periodsRow = await getOne(tenant, 'accountingPeriods');
    const entriesRow = await getOne(tenant, 'accountingJournalEntries');
    const accounts: any[] = Array.isArray(accountsRow?.data) ? accountsRow!.data as any[] : [];
    const periods: any[] = Array.isArray(periodsRow?.data) ? periodsRow!.data as any[] : [];
    const entries: any[] = Array.isArray(entriesRow?.data) ? entriesRow!.data as any[] : [];
    const operations: any[] = [];
    let responseDraft: any;
    let responseJournalEntry: any = null;

    if (action === 'create') {
      const { date, memo, debitAccountId, creditAccountId, amount, branchId = 'MAIN' } = body;
      // العملة من الطلب، وإلا من عملة فترات/حسابات المحل، مش EGP مثبتة.
      const currency = currencyCode(body.currency || periods[0]?.currency || accounts[0]?.currency);
      const value = Number(amount);
      const parsedDate = typeof date === 'string' ? new Date(date + 'T00:00:00.000Z') : new Date(NaN);
      const dateOk = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(parsedDate.getTime()) && parsedDate.toISOString().slice(0,10) === date;
      const period = periods.find(p => p.tenantId === tenant && p.branchId === branchId && String(p.currency).toUpperCase() === String(currency).toUpperCase() && p.status === 'open' && date >= p.startDate && date <= p.endDate);
      const debit = accounts.find(a => a.id === debitAccountId && a.tenantId === tenant && a.branchId === branchId && a.active);
      const credit = accounts.find(a => a.id === creditAccountId && a.tenantId === tenant && a.branchId === branchId && a.active);
      if (!dateOk || !String(memo || '').trim() || !Number.isFinite(value) || value <= 0 || Math.round(value*100)!==value*100 || !debit || !credit || debit.id === credit.id || !period) {
        return res.status(400).json({ code:'ACCOUNTING_DRAFT_INVALID', error:'راجع التاريخ والبيان والمبلغ والحسابات والفترة المفتوحة.' });
      }
      const requestId = String(body.requestId || randomUUID());
      const id = 'DRAFT:' + createHash('sha256').update(tenant + ':' + actorId + ':' + requestId).digest('hex').slice(0,32);
      const replay = drafts.find(d => d.id === id);
      if (replay) return res.status(200).json({ success:true, draft:replay, idempotentReplay:true });
      responseDraft = { id, tenantId:tenant, branchId, currency, date, periodId:period.id, memo:String(memo).trim().slice(0,500), lines:[{accountId:debit.id,debit:value,credit:0},{accountId:credit.id,debit:0,credit:value}], status:'draft', createdAt:new Date().toISOString(), createdById:actorId, createdBy:actorName };
      nextDrafts.unshift(responseDraft);
    } else {
      const index = nextDrafts.findIndex(d => d.id === draftId);
      if (index < 0) return res.status(404).json({ code:'ACCOUNTING_DRAFT_NOT_FOUND' });
      const current = nextDrafts[index];
      if (action === 'submit') {
        if (current.createdById !== actorId && !isManager(employee)) return res.status(403).json({ code:'ACCOUNTING_DRAFT_OWNER_ONLY' });
        if (current.status !== 'draft') return res.status(409).json({ code:'ACCOUNTING_DRAFT_STATE_INVALID' });
        responseDraft = { ...current, status:'pending_approval', submittedAt:new Date().toISOString() };
        nextDrafts[index] = responseDraft;
      } else if (action === 'approve') {
        if (!isManager(employee)) return res.status(403).json({ code:'ACCOUNTING_MANAGER_APPROVAL_REQUIRED' });
        if (current.status !== 'pending_approval' || current.createdById === actorId) return res.status(409).json({ code:'ACCOUNTING_APPROVAL_SEPARATION_REQUIRED', error:'اعتماد المدير يتطلب أن يكون المعتمد مختلفاً عن منشئ القيد.' });
        responseDraft = { ...current, status:'approved', approvedAt:new Date().toISOString(), approvedById:actorId, approvedBy:actorName };
        nextDrafts[index] = responseDraft;
      } else if (action === 'post') {
        if (!canPost(employee)) return res.status(403).json({ code:'ACCOUNTING_POST_FORBIDDEN' });
        if (current.status !== 'approved' || current.createdById === current.approvedById) return res.status(409).json({ code:'ACCOUNTING_DRAFT_NOT_APPROVED' });
        if (entries.some(e => e.source?.type === 'manual.journal' && e.source?.id === current.id)) return res.status(409).json({ code:'ACCOUNTING_DRAFT_ALREADY_POSTED' });
        const result = createJournalEntry({
          tenantId:tenant, branchId:current.branchId, currency:current.currency,
          postingId:'manual:' + current.id, source:{ type:'manual.journal', id:current.id },
          date:current.date, periodId:current.periodId, memo:current.memo, lines:current.lines,
          createdAt:new Date().toISOString(), createdBy:actorName,
        }, accounts, periods, entries);
        if (result.error || !result.entry) return res.status(400).json({ code:'ACCOUNTING_POST_VALIDATION_FAILED', detail:result.error });
        responseJournalEntry = result.entry;
        responseDraft = { ...current, status:'posted', postedAt:new Date().toISOString(), postedById:actorId, postedBy:actorName, journalEntryId:result.entry.id };
        nextDrafts[index] = responseDraft;
        operations.push({ resource:'accountingJournalEntries', data:[...entries, result.entry], baseVersion:Number(entriesRow?.version || 0) });
      } else return res.status(400).json({ code:'ACCOUNTING_ACTION_INVALID' });
    }

    operations.unshift({ resource:'accountingJournalDrafts', data:nextDrafts, baseVersion:Number(draftRow?.version || 0) });
    const idempotencyKey = String(body.idempotencyKey || (action === 'create' && body.requestId ? 'journal-create:' + String(body.requestId) : createHash('sha256').update(tenant + ':' + action + ':' + (responseDraft?.id || draftId) + ':' + (responseDraft?.status || '')).digest('hex')));
    const requestHash = createHash('sha256').update(JSON.stringify(operations)).digest('hex');
    const committed = await commitSyncBatch(tenant, idempotencyKey, requestHash, operations);
    if (committed?.conflict) return res.status(409).json({ code:'VERSION_CONFLICT', resource:committed.resource });
    return res.status(200).json({ success:true, draft:responseDraft, journalEntry:responseJournalEntry, versions:committed?.versions || {} });
  } catch (error) {
    console.error('[MALVIA_ACCOUNTING_JOURNAL_WORKFLOW]', error);
    return res.status(500).json({ code:'ACCOUNTING_WORKFLOW_INTERNAL', error:'تعذر تنفيذ العملية المحاسبية على الخادم.' });
  }
}
