import { currencyCode } from '../utils/currency';
import { createHash } from 'node:crypto';
import { commitSyncBatch, getAuthenticatedEmployee, getOne } from '../../api/_db.js';
import { clientIp, findLicense, isBackupLicenseActive, rateLimit } from '../../api/_security.js';
import { buildAccountingRepairPreview } from '../utils/accountingRepairPreview.js';
import { canApproveAccountingRepair, canCreateAccountingRepair, canPostAccountingRepair, isRepairFingerprintCurrent, isRepairManagerRole } from '../utils/accountingRepairPolicy.js';

const isManager = (employee: any) => isRepairManagerRole(employee?.role);
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const actorOf = (employee: any) => ({
  id: String(employee?.id || ''),
  name: String(employee?.name || employee?.employeeName || employee?.username || 'المستخدم').slice(0, 120),
  role: String(employee?.role || '').slice(0, 80),
});
const resources = ['invoices', 'salesReturns', 'accountingAccounts', 'accountingPeriods', 'accountingJournalEntries', 'openingBalances', 'bankAccounts'] as const;

async function loadRepairContext(tenant: string) {
  const rows = await Promise.all(resources.map(resource => getOne(tenant, resource)));
  const docs: Record<string, any> = {};
  resources.forEach((resource, index) => { docs[resource] = rows[index] || { data: [], version: 0 }; });
  const invoices = Array.isArray(docs.invoices.data) ? docs.invoices.data : [];
  const salesReturns = Array.isArray(docs.salesReturns.data) ? docs.salesReturns.data : [];
  const accountingAccounts = Array.isArray(docs.accountingAccounts.data) ? docs.accountingAccounts.data : [];
  const accountingPeriods = Array.isArray(docs.accountingPeriods.data) ? docs.accountingPeriods.data : [];
  const accountingJournalEntries = Array.isArray(docs.accountingJournalEntries.data) ? docs.accountingJournalEntries.data : [];
  const openingBalances = Array.isArray(docs.openingBalances.data) ? docs.openingBalances.data : [];
  const bankAccounts = Array.isArray(docs.bankAccounts.data) ? docs.bankAccounts.data : [];
  // العملة من بيانات المحل نفسها (الحسابات أو الفترات) مش قيمة مثبتة.
  const context = { tenantId: tenant, branchId: 'MAIN', currency: currencyCode(accountingAccounts[0]?.currency || accountingPeriods[0]?.currency) };
  const preview = buildAccountingRepairPreview({
    context, invoices, salesReturns, accountingAccounts, accountingPeriods,
    accountingJournalEntries, openingBalances, bankAccounts,
  });
  const fingerprint = hash({
    invoices: docs.invoices.data, salesReturns: docs.salesReturns.data,
    accountingAccounts: docs.accountingAccounts.data, accountingPeriods: docs.accountingPeriods.data,
    accountingJournalEntries: docs.accountingJournalEntries.data,
    openingBalances: docs.openingBalances.data, bankAccounts: docs.bankAccounts.data,
  });
  return { docs, preview, fingerprint, accountingJournalEntries };
}

export default async function handler(req: any, res: any) {
  try {
    if (!['GET', 'POST'].includes(req.method)) return res.status(405).json({ code: 'METHOD_NOT_ALLOWED' });
    const licenseKey = String(req.headers['x-license-key'] || '').trim();
    if (!licenseKey) return res.status(401).json({ code: 'LICENSE_REQUIRED' });
    rateLimit('accounting-repairs:' + clientIp(req), 60, 60_000);
    const license = await findLicense(licenseKey);
    if (!isBackupLicenseActive(license)) return res.status(403).json({ code: 'LICENSE_INVALID' });
    const bearer = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i)?.[1] || '';
    if (!bearer) return res.status(401).json({ code: 'EMPLOYEE_SESSION_REQUIRED' });
    const tenant = String(license.tenantId);
    const employee = await getAuthenticatedEmployee(tenant, createHash('sha256').update(bearer).digest('hex'));
    if (!employee) return res.status(401).json({ code: 'EMPLOYEE_SESSION_INVALID' });
    const actor = actorOf(employee);
    const requestRow = await getOne(tenant, 'accountingRepairRequests');
    const auditRow = await getOne(tenant, 'accountingRepairAudit');
    const requests: any[] = Array.isArray(requestRow?.data) ? requestRow!.data as any[] : [];
    const audit: any[] = Array.isArray(auditRow?.data) ? auditRow!.data as any[] : [];

    if (req.method === 'GET') {
      const visible = isManager(employee) ? requests : requests.filter(item => item.createdById === actor.id);
      return res.status(200).json({ actorId: actor.id, requests: visible, audit: isManager(employee) ? audit : audit.filter(item => item.actorId === actor.id || visible.some(r => r.id === item.requestId)) });
    }
    const body = req.body || {};
    const action = String(body.action || '');
    if (action === 'create') {
      if (!canCreateAccountingRepair(employee)) return res.status(403).json({ code: 'ACCOUNTING_REPAIR_REQUEST_FORBIDDEN' });
      const sourceType = String(body.sourceType || '');
      const sourceId = String(body.sourceId || '');
      if (!['sales.invoice', 'sales.return'].includes(sourceType) || !sourceId || sourceId.length > 180) {
        return res.status(400).json({ code: 'ACCOUNTING_REPAIR_SOURCE_INVALID' });
      }
      const loaded = await loadRepairContext(tenant);
      const item = loaded.preview.items.find(candidate => candidate.sourceType === sourceType && candidate.sourceId === sourceId);
      if (!item || item.status !== 'ready' || !item.proposedEntry) {
        return res.status(409).json({ code: 'ACCOUNTING_REPAIR_NOT_READY', reason: item?.reason || item?.status || 'SOURCE_NOT_FOUND' });
      }
      const id = 'REPAIR:' + hash(tenant + ':' + sourceType + ':' + sourceId).slice(0, 32);
      const existing = requests.find(request => request.id === id);
      if (existing) return res.status(200).json({ success: true, request: existing, idempotentReplay: true });
      const now = new Date().toISOString();
      const request = {
        id, tenantId: tenant, branchId: 'MAIN', sourceType, sourceId,
        documentNumber: item.documentNumber, amount: item.amount,
        sourceFingerprint: loaded.fingerprint, proposedEntry: item.proposedEntry,
        status: 'pending_approval', createdAt: now, createdById: actor.id,
        createdBy: actor.name, createdByRole: actor.role,
      };
      const nextRequests = [request, ...requests];
      const nextAudit = [...audit, { id: id + ':REQUESTED', requestId: id, action: 'requested', actorId: actor.id, actorName: actor.name, actorRole: actor.role, at: now, fingerprint: loaded.fingerprint }];
      const operations = [
        { resource: 'accountingRepairRequests', data: nextRequests, baseVersion: Number(requestRow?.version || 0) },
        { resource: 'accountingRepairAudit', data: nextAudit, baseVersion: Number(auditRow?.version || 0) },
      ];
      const operationHash = hash(operations);
      const result = await commitSyncBatch(tenant, 'accounting-repair:create:' + id + ':' + operationHash, operationHash, operations);
      if (result?.conflict) return res.status(409).json({ code: 'ACCOUNTING_REPAIR_CONFLICT' });
      return res.status(201).json({ success: true, request, versions: result?.versions || {} });
    }

    const requestId = String(body.requestId || '');
    const index = requests.findIndex(item => item.id === requestId);
    if (index < 0) return res.status(404).json({ code: 'ACCOUNTING_REPAIR_NOT_FOUND' });
    const current = requests[index];
    if (action === 'approve') {
      if (!isManager(employee)) return res.status(403).json({ code: 'ACCOUNTING_MANAGER_APPROVAL_REQUIRED' });
      if (current.status === 'approved' && current.approvedById === actor.id) {
        return res.status(200).json({ success: true, request: current, idempotentReplay: true });
      }
      if (!canApproveAccountingRepair(current, actor)) {
        return res.status(409).json({ code: 'ACCOUNTING_APPROVAL_SEPARATION_REQUIRED' });
      }
      const loaded = await loadRepairContext(tenant);
      if (!isRepairFingerprintCurrent(current.sourceFingerprint, loaded.fingerprint)) return res.status(409).json({ code: 'ACCOUNTING_REPAIR_SOURCE_CHANGED' });
      const now = new Date().toISOString();
      const updated = { ...current, status: 'approved', approvedAt: now, approvedById: actor.id, approvedBy: actor.name, approvedByRole: actor.role };
      const nextRequests = [...requests]; nextRequests[index] = updated;
      const nextAudit = [...audit, { id: requestId + ':APPROVED', requestId, action: 'approved', actorId: actor.id, actorName: actor.name, actorRole: actor.role, at: now, fingerprint: loaded.fingerprint }];
      const operations = [
        { resource: 'accountingRepairRequests', data: nextRequests, baseVersion: Number(requestRow?.version || 0) },
        { resource: 'accountingRepairAudit', data: nextAudit, baseVersion: Number(auditRow?.version || 0) },
      ];
      const operationHash = hash(operations);
      const result = await commitSyncBatch(tenant, 'accounting-repair:approve:' + requestId + ':' + operationHash.slice(0, 16), operationHash, operations);
      if (result?.conflict) return res.status(409).json({ code: 'ACCOUNTING_REPAIR_CONFLICT' });
      return res.status(200).json({ success: true, request: updated, versions: result?.versions || {} });
    }

    if (action === 'post') {
      if (!isManager(employee)) return res.status(403).json({ code: 'ACCOUNTING_REPAIR_POST_FORBIDDEN' });
      if (current.status === 'posted') {
        const journalRow = await getOne(tenant, 'accountingJournalEntries');
        const entries = Array.isArray(journalRow?.data) ? journalRow!.data as any[] : [];
        const journalEntry = entries.find(entry => entry.id === current.journalEntryId) || null;
        if (!journalEntry) return res.status(409).json({ code: 'ACCOUNTING_REPAIR_POSTED_JOURNAL_MISSING' });
        return res.status(200).json({ success: true, request: current, journalEntry, idempotentReplay: true });
      }
      if (!canPostAccountingRepair(current, actor)) {
        return res.status(409).json({ code: 'ACCOUNTING_REPAIR_NOT_APPROVED' });
      }
      const loaded = await loadRepairContext(tenant);
      if (loaded.fingerprint !== current.sourceFingerprint) return res.status(409).json({ code: 'ACCOUNTING_REPAIR_SOURCE_CHANGED' });
      const item = loaded.preview.items.find(candidate => candidate.sourceType === current.sourceType && candidate.sourceId === current.sourceId);
      if (!item || item.status !== 'ready' || !item.proposedEntry) return res.status(409).json({ code: 'ACCOUNTING_REPAIR_NOT_READY', reason: item?.reason || item?.status || 'SOURCE_NOT_FOUND' });
      const now = new Date().toISOString();
      const entry = { ...item.proposedEntry, createdAt: now, createdBy: actor.name };
      const nextEntries = [...loaded.accountingJournalEntries, entry];
      const updated = { ...current, status: 'posted', postedAt: now, postedById: actor.id, postedBy: actor.name, journalEntryId: entry.id };
      const nextRequests = [...requests]; nextRequests[index] = updated;
      const nextAudit = [...audit, { id: requestId + ':POSTED', requestId, action: 'posted', actorId: actor.id, actorName: actor.name, actorRole: actor.role, at: now, fingerprint: loaded.fingerprint, journalEntryId: entry.id }];
      const operations: Array<{ resource: string; data: unknown; baseVersion: number; checkOnly?: boolean }> = [
        { resource: 'accountingJournalEntries', data: nextEntries, baseVersion: Number(loaded.docs.accountingJournalEntries.version || 0) },
        { resource: 'accountingRepairRequests', data: nextRequests, baseVersion: Number(requestRow?.version || 0) },
        { resource: 'accountingRepairAudit', data: nextAudit, baseVersion: Number(auditRow?.version || 0) },
        ...resources.filter(resource => resource !== 'accountingJournalEntries').map(resource => ({
          resource, data: loaded.docs[resource].data, baseVersion: Number(loaded.docs[resource].version || 0), checkOnly: true,
        })),
      ];
      const operationHash = hash(operations);
      const result = await commitSyncBatch(tenant, 'accounting-repair:post:' + requestId + ':' + operationHash.slice(0, 16), operationHash, operations);
      if (result?.conflict) return res.status(409).json({ code: 'ACCOUNTING_REPAIR_CONFLICT', resource: result.resource });
      return res.status(200).json({ success: true, request: updated, journalEntry: entry, versions: result?.versions || {} });
    }
    return res.status(400).json({ code: 'ACCOUNTING_REPAIR_ACTION_INVALID' });
  } catch (error) {
    console.error('[MALVIA_ACCOUNTING_REPAIR_WORKFLOW]', error);
    return res.status(500).json({ code: 'ACCOUNTING_REPAIR_INTERNAL', error: 'تعذر تنفيذ مسار التصحيح المحاسبي على الخادم.' });
  }
}
