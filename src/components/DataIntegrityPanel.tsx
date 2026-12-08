import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ShieldCheck, RefreshCw } from 'lucide-react';
import { scanDataIntegrity, type IntegrityInput, type IntegrityIssue } from '../utils/dataIntegrity';
import { buildAccountingRepairPreview } from '../utils/accountingRepairPreview';

interface RepairRequest {
  id: string; sourceType: string; sourceId: string; documentNumber: string;
  amount: number; status: 'pending_approval' | 'approved' | 'posted';
  createdById: string; createdBy: string; approvedById?: string; approvedBy?: string;
  postedBy?: string; journalEntryId?: string; createdAt: string;
}
interface Props extends IntegrityInput { isGeneralManager: boolean; canAccess: boolean; licenseKey?: string }
const severityLabel: Record<IntegrityIssue['severity'], string> = {
  critical: 'حرج', warning: 'يحتاج مراجعة', info: 'معلومة',
};
const severityClass: Record<IntegrityIssue['severity'], string> = {
  critical: 'border-red-500/40 bg-red-500/10 text-red-300',
  warning: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  info: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
};
const statusLabel: Record<RepairRequest['status'], string> = {
  pending_approval: 'بانتظار اعتماد مدير آخر', approved: 'معتمد — جاهز للترحيل', posted: 'تم الترحيل',
};
export const DataIntegrityPanel: React.FC<Props> = ({ isGeneralManager, canAccess, licenseKey = '', ...data }) => {
  const [expandedRepairId, setExpandedRepairId] = useState<string | null>(null);
  const [requests, setRequests] = useState<RepairRequest[]>([]);
  const [repairAudit, setRepairAudit] = useState<any[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [workflowNotice, setWorkflowNotice] = useState('');
  const [actorId, setActorId] = useState('');
  const issues = useMemo(() => scanDataIntegrity(data), [data]);
  const critical = issues.filter(x => x.severity === 'critical').length;
  const warnings = issues.filter(x => x.severity === 'warning').length;
  const repairPreview = useMemo(() => data.accountingContext && data.accountingAccounts && data.accountingPeriods
    ? buildAccountingRepairPreview({
        context: data.accountingContext,
        invoices: data.invoices || [], salesReturns: data.salesReturns || [],
        accountingAccounts: data.accountingAccounts, accountingPeriods: data.accountingPeriods,
        accountingJournalEntries: data.accountingJournalEntries || [],
        openingBalances: data.openingBalances || [], bankAccounts: data.bankAccounts || [],
      }) : null, [data]);

  const readSession = () => {
    try {
      const raw = localStorage.getItem('malvia_user_session_v1');
      const session = raw ? JSON.parse(raw) : null;
      return {
        token: String(session?.serverSessionToken || ''),
        actorId: String(session?.employeeId || session?.user?.employeeId || ''),
      };
    } catch { return { token: '', actorId: '' }; }
  };
  const workflowRequest = async (payload: any = {}, method: 'GET' | 'POST' = 'POST') => {
    const session = readSession();
    if (!licenseKey || !session.token) throw new Error('يلزم اتصال موثق بالمحل لتنفيذ مراجعة التصحيح.');
    const response = await fetch('/api/sync?workflow=accounting-repairs', {
      method, headers: { 'Content-Type': 'application/json', 'x-license-key': licenseKey, Authorization: 'Bearer ' + session.token },
      ...(method === 'POST' ? { body: JSON.stringify(payload) } : {}),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || result.code || 'تعذر تنفيذ الإجراء.');
    return result;
  };
  const refreshRequests = async () => {
    try {
      const result = await workflowRequest({}, 'GET');
      setRequests(Array.isArray(result.requests) ? result.requests : []);
      setRepairAudit(Array.isArray(result.audit) ? result.audit : []);
      setActorId(String(result.actorId || readSession().actorId));
    } catch (error: any) { setWorkflowNotice(error.message || 'تعذر تحميل طلبات التصحيح.'); }
  };
  useEffect(() => { if (canAccess) void refreshRequests(); }, [canAccess, isGeneralManager, licenseKey]);
  const runRepairAction = async (key: string, payload: any) => {
    setBusyId(key); setWorkflowNotice('');
    try {
      await workflowRequest(payload);
      await refreshRequests();
      setWorkflowNotice(payload.action === 'create' ? 'تم إرسال طلب التصحيح إلى سجل المراجعة الخادمي، وينتظر اعتماد مدير مختلف.' :
        payload.action === 'approve' ? 'تم تسجيل اعتماد المدير على الخادم. لم يتم الترحيل بعد.' :
        'تم ترحيل القيد التعويضي على الخادم بعد إعادة التحقق من المصدر ومنع التكرار.');
    } catch (error: any) { setWorkflowNotice(error.message || 'تعذر تنفيذ الإجراء.'); }
    finally { setBusyId(null); }
  };

  if (!canAccess) return <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-5 text-sm text-amber-200">مركز سلامة البيانات يتطلب صلاحية المحاسبة أو صلاحية المدير العام.</div>;
  return <section className="space-y-5" dir="rtl">
    <div className="rounded-3xl border border-neutral-700 bg-surface-2 p-5 space-y-3">
      <div className="flex items-center gap-3">
        <ShieldCheck className="w-7 h-7 text-emerald-400" />
        <div><h3 className="font-black text-white">مركز سلامة البيانات والمحاسبة</h3><p className="text-xs text-neutral-400">فحص محلي للبيانات المحمّلة، مع مسار تصحيح خادمي مستقل بطلب واعتماد منفصلين.</p></div>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-xl bg-neutral-900/70 p-3"><b className="block text-xl text-red-300">{critical}</b><span className="text-[11px] text-neutral-400">حالات حرجة</span></div>
        <div className="rounded-xl bg-neutral-900/70 p-3"><b className="block text-xl text-amber-300">{warnings}</b><span className="text-[11px] text-neutral-400">تحتاج مراجعة</span></div>
        <div className="rounded-xl bg-neutral-900/70 p-3"><b className="block text-xl text-white">{issues.length}</b><span className="text-[11px] text-neutral-400">نتائج الفحص</span></div>
      </div>
      <p className="text-xs text-neutral-400">لا يصحح الفحص المحلي القيم المالية. أي تصحيح يمر بطلب محفوظ على الخادم، واعتماد مدير آخر، ثم إعادة تحقق وترحيل ذري.</p>
    </div>
    {repairPreview && <section className="rounded-3xl border border-sky-500/30 bg-sky-500/5 p-5 space-y-3">
      <div className="flex items-center gap-2"><RefreshCw className="w-5 h-5 text-sky-300" /><h3 className="font-black text-white">مراجعة القيود التصحيحية</h3></div>
      <p className="text-xs text-neutral-300">المعاينة محلية للعرض فقط. عند إرسال الطلب، يعيد الخادم بناء القيد من المستند الأصلي ولا يستقبل بنود القيد من المتصفح.</p>
      <div className="grid grid-cols-3 gap-2 text-center text-xs">
        <div className="rounded-xl bg-neutral-900/70 p-3"><b className="block text-xl text-emerald-300">{repairPreview.readyCount}</b>جاهز للمراجعة</div>
        <div className="rounded-xl bg-neutral-900/70 p-3"><b className="block text-xl text-amber-300">{repairPreview.blockedCount}</b>محجوب</div>
        <div className="rounded-xl bg-neutral-900/70 p-3"><b className="block text-xl text-white">{repairPreview.alreadyPostedCount}</b>مرحل مسبقًا</div>
      </div>
      <div className="text-xs text-neutral-300">مدين مقترح: <b className="text-white">{repairPreview.proposedDebit.toLocaleString('en-US')} ج.م</b> — دائن مقترح: <b className="text-white">{repairPreview.proposedCredit.toLocaleString('en-US')} ج.م</b></div>
      {repairPreview.items.map(item => {
        const key = item.sourceType + ':' + item.sourceId;
        const request = requests.find(value => value.sourceType === item.sourceType && value.sourceId === item.sourceId);
        return <article key={key} className="rounded-xl border border-neutral-700 bg-neutral-900/60 p-3 text-xs space-y-2">
          <div className="flex justify-between gap-2"><b className="text-white">{item.documentNumber}</b><span className={item.status === 'ready' ? 'text-emerald-300' : item.status === 'blocked' ? 'text-amber-300' : 'text-neutral-400'}>{item.status === 'ready' ? 'جاهز' : item.status === 'blocked' ? 'محجوب للمراجعة' : 'مرحل مسبقًا'}</span></div>
          <div className="text-neutral-400">{item.sourceType} · {item.amount.toLocaleString('en-US')} ج.م</div>
          {item.reason && <div className="text-amber-200">سبب الحجب: {item.reason}</div>}
          {item.proposedEntry && <>
            <div className="text-neutral-400">عدد بنود القيد: {item.proposedEntry.lines.length} · القيد متوازن: {Math.abs(item.proposedEntry.lines.reduce((s,l)=>s+l.debit,0)-item.proposedEntry.lines.reduce((s,l)=>s+l.credit,0)) < 0.01 ? 'نعم' : 'لا'}</div>
            <button type="button" onClick={() => setExpandedRepairId(expandedRepairId === key ? null : key)} className="rounded-lg border border-sky-500/50 px-3 py-2 text-xs font-bold text-sky-200">{expandedRepairId === key ? 'إخفاء التفاصيل' : 'مراجعة تفاصيل القيد المقترح'}</button>
            {expandedRepairId === key && <div className="space-y-1 rounded-lg border border-neutral-700 bg-neutral-950/70 p-3">
              <div className="mb-2 font-bold text-white">تفاصيل للقراءة فقط — {item.proposedEntry.memo}</div>
              {item.proposedEntry.lines.map((line,index) => <div key={line.accountId + ':' + index} className="flex flex-wrap justify-between gap-2 border-b border-neutral-800 py-2 text-neutral-300"><span>{data.accountingAccounts?.find(account => account.id === line.accountId)?.code || line.accountId} — {data.accountingAccounts?.find(account => account.id === line.accountId)?.name || 'حساب غير معروف'}</span><span>مدين: {line.debit.toLocaleString('en-US')} · دائن: {line.credit.toLocaleString('en-US')}</span></div>)}
            </div>}
          </>}
          {request && <div className="rounded-lg border border-neutral-700 bg-neutral-950/60 p-3 space-y-2">
            <div className="font-bold text-sky-200">{statusLabel[request.status]}</div>
            <div className="text-neutral-400">مقدم الطلب: {request.createdBy} {request.approvedBy ? ' · المعتمد: ' + request.approvedBy : ''} {request.postedBy ? ' · المرحّل: ' + request.postedBy : ''}</div>
            {isGeneralManager && request.status === 'pending_approval' && request.createdById !== actorId && <button disabled={busyId === key} onClick={() => void runRepairAction(key, { action: 'approve', requestId: request.id })} className="rounded-lg bg-amber-600 px-3 py-2 font-bold text-white disabled:opacity-50">{busyId === key ? 'جارٍ الاعتماد...' : 'اعتماد المدير'}</button>}
            {isGeneralManager && request.status === 'approved' && <button disabled={busyId === key} onClick={() => void runRepairAction(key, { action: 'post', requestId: request.id })} className="rounded-lg bg-emerald-700 px-3 py-2 font-bold text-white disabled:opacity-50">{busyId === key ? 'جارٍ الترحيل...' : 'ترحيل القيد المعتمد'}</button>}
            {repairAudit.filter(entry => entry.requestId === request.id).map(entry => <div key={entry.id} className="text-[10px] text-neutral-500">{entry.action === 'requested' ? 'طلب التصحيح' : entry.action === 'approved' ? 'اعتماد المدير' : 'ترحيل القيد'} — {entry.actorName} — {new Date(entry.at).toLocaleString('ar-EG')}</div>)}
          </div>}
          {!request && item.status === 'ready' && <button disabled={busyId === key || !licenseKey} onClick={() => void runRepairAction(key, { action: 'create', sourceType: item.sourceType, sourceId: item.sourceId })} className="rounded-lg border border-sky-500/50 px-3 py-2 font-bold text-sky-200 disabled:opacity-50">{busyId === key ? 'جارٍ إرسال الطلب...' : 'طلب اعتماد تصحيح آمن'}</button>}
        </article>;
      })}
      {workflowNotice && <p className="rounded-lg border border-sky-500/30 bg-sky-500/10 p-3 text-xs leading-6 text-sky-100">{workflowNotice}</p>}
      <button type="button" onClick={() => void refreshRequests()} className="rounded-lg border border-neutral-600 px-3 py-2 text-xs text-neutral-300">تحديث طلبات المراجعة</button>
    </section>}
    <div className="space-y-3">
      {issues.map(item => <article key={item.id} className={`rounded-2xl border p-4 space-y-2 ${severityClass[item.severity]}`}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-sm">
            {item.severity === 'critical' ? <AlertTriangle className="w-4 h-4" /> : item.severity === 'warning' ? <RefreshCw className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
            {item.title}
          </div>
          <span className="text-[10px] font-bold whitespace-nowrap">{severityLabel[item.severity]}</span>
        </div>
        <p className="text-xs leading-6 opacity-90">{item.detail}</p>
        <div className="flex flex-wrap gap-2 text-[10px] opacity-80">
          <span>المصدر: {item.resource}</span><span>الكود: {item.code}</span>
          {item.recordIds.length > 0 && <span>السجلات: {item.recordIds.join('، ')}</span>}
        </div>
        {item.action === 'manager_review' && <p className="text-[11px] font-bold">الإجراء: مراجعة المدير قبل أي تصحيح.</p>}
      </article>)}
    </div>
    <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 text-xs leading-6 text-amber-100">
      <b>ضمان الحماية:</b> لا يتم تعديل المستند الأصلي أو حذف أو إعادة ترحيل قيد تاريخي. طلب التصحيح يعتمد على المستند الأصلي في الخادم، ويتطلب اعتماد مدير مختلف عن مقدم الطلب. عند الترحيل يعيد الخادم فحص المصدر والفترة والحسابات ووجود قيد سابق، ويحفظ القيد وسجل الموافقات ضمن معاملة واحدة. أي تعارض أو تغيير في المصدر يوقف العملية.
    </div>
  </section>;
};
