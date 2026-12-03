import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, ShieldCheck, RefreshCw } from 'lucide-react';
import { scanDataIntegrity, type IntegrityInput, type IntegrityIssue } from '../utils/dataIntegrity';
import { buildAccountingRepairPreview } from '../utils/accountingRepairPreview';

interface Props extends IntegrityInput { isGeneralManager: boolean }
const severityLabel: Record<IntegrityIssue['severity'], string> = {
  critical: 'حرج', warning: 'يحتاج مراجعة', info: 'معلومة',
};
const severityClass: Record<IntegrityIssue['severity'], string> = {
  critical: 'border-red-500/40 bg-red-500/10 text-red-300',
  warning: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  info: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
};
export const DataIntegrityPanel: React.FC<Props> = ({ isGeneralManager, ...data }) => {
  const [expandedRepairId, setExpandedRepairId] = useState<string | null>(null);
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
  if (!isGeneralManager) return <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-5 text-sm text-amber-200">مركز سلامة البيانات متاح للمدير العام فقط.</div>;
  return <section className="space-y-5" dir="rtl">
    <div className="rounded-3xl border border-neutral-700 bg-surface-2 p-5 space-y-3">
      <div className="flex items-center gap-3">
        <ShieldCheck className="w-7 h-7 text-emerald-400" />
        <div><h3 className="font-black text-white">مركز سلامة البيانات والمحاسبة</h3><p className="text-xs text-neutral-400">فحص محلي للبيانات المحمّلة على هذا الجهاز — دون تعديل أي سجل.</p></div>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-xl bg-neutral-900/70 p-3"><b className="block text-xl text-red-300">{critical}</b><span className="text-[11px] text-neutral-400">حالات حرجة</span></div>
        <div className="rounded-xl bg-neutral-900/70 p-3"><b className="block text-xl text-amber-300">{warnings}</b><span className="text-[11px] text-neutral-400">تحتاج مراجعة</span></div>
        <div className="rounded-xl bg-neutral-900/70 p-3"><b className="block text-xl text-white">{issues.length}</b><span className="text-[11px] text-neutral-400">نتائج الفحص</span></div>
      </div>
      <p className="text-xs text-neutral-400">الفحص الحالي يكتشف التعارضات الأساسية في المعرّفات والحركات البنكية والقيود والتحصيلات والمخزون. لا يصحح القيم المالية تلقائيًا.</p>
    </div>
    {repairPreview && <section className="rounded-3xl border border-sky-500/30 bg-sky-500/5 p-5 space-y-3">
      <div className="flex items-center gap-2"><RefreshCw className="w-5 h-5 text-sky-300" /><h3 className="font-black text-white">معاينة الترحيل التعويضي — دون تنفيذ</h3></div>
      <p className="text-xs text-neutral-300">تُبنى القيود المقترحة داخل الذاكرة فقط من المستندات الأصلية. لا يتم حفظها أو تعديل الأرصدة أو إعادة المزامنة.</p>
      <div className="grid grid-cols-3 gap-2 text-center text-xs">
        <div className="rounded-xl bg-neutral-900/70 p-3"><b className="block text-xl text-emerald-300">{repairPreview.readyCount}</b>جاهز للمعاينة</div>
        <div className="rounded-xl bg-neutral-900/70 p-3"><b className="block text-xl text-amber-300">{repairPreview.blockedCount}</b>محجوب</div>
        <div className="rounded-xl bg-neutral-900/70 p-3"><b className="block text-xl text-white">{repairPreview.alreadyPostedCount}</b>مرحل مسبقًا</div>
      </div>
      <div className="text-xs text-neutral-300">مدين مقترح: <b className="text-white">{repairPreview.proposedDebit.toLocaleString('en-US')} ج.م</b> — دائن مقترح: <b className="text-white">{repairPreview.proposedCredit.toLocaleString('en-US')} ج.م</b></div>
      {repairPreview.items.map(item => <article key={item.sourceType + ':' + item.sourceId} className="rounded-xl border border-neutral-700 bg-neutral-900/60 p-3 text-xs space-y-1">
        <div className="flex justify-between gap-2"><b className="text-white">{item.documentNumber}</b><span className={item.status === 'ready' ? 'text-emerald-300' : item.status === 'blocked' ? 'text-amber-300' : 'text-neutral-400'}>{item.status === 'ready' ? 'جاهز' : item.status === 'blocked' ? 'محجوب للمراجعة' : 'موجود بالفعل'}</span></div>
        <div className="text-neutral-400">{item.sourceType} · {item.amount.toLocaleString('en-US')} ج.م</div>
        {item.reason && <div className="text-amber-200">سبب الحجب: {item.reason}</div>}
        {item.proposedEntry && <>
          <div className="text-neutral-400">عدد بنود القيد: {item.proposedEntry.lines.length} · القيد متوازن: {Math.abs(item.proposedEntry.lines.reduce((s,l)=>s+l.debit,0)-item.proposedEntry.lines.reduce((s,l)=>s+l.credit,0)) < 0.01 ? 'نعم' : 'لا'}</div>
          <button type="button" onClick={() => setExpandedRepairId(expandedRepairId === item.sourceType + ':' + item.sourceId ? null : item.sourceType + ':' + item.sourceId)} className="mt-2 rounded-lg border border-sky-500/50 px-3 py-2 text-xs font-bold text-sky-200">{expandedRepairId === item.sourceType + ':' + item.sourceId ? 'إخفاء تفاصيل المراجعة' : 'مراجعة تفاصيل القيد المقترح'}</button>
          {expandedRepairId === item.sourceType + ':' + item.sourceId && <div className="mt-2 space-y-1 rounded-lg border border-neutral-700 bg-neutral-950/70 p-3">
            <div className="mb-2 font-bold text-white">تفاصيل للقراءة فقط — {item.proposedEntry.memo}</div>
            {item.proposedEntry.lines.map((line,index) => <div key={line.accountId + ':' + index} className="flex flex-wrap justify-between gap-2 border-b border-neutral-800 py-2 text-neutral-300"><span>{data.accountingAccounts?.find(account => account.id === line.accountId)?.code || line.accountId} — {data.accountingAccounts?.find(account => account.id === line.accountId)?.name || 'حساب غير معروف'}</span><span>مدين: {line.debit.toLocaleString('en-US')} · دائن: {line.credit.toLocaleString('en-US')}</span></div>)}
            <div className="pt-1 text-[11px] text-amber-200">هذه معاينة غير معتمدة. لا يوجد إجراء حفظ أو ترحيل من هذه الشاشة حتى اكتمال مسار التصحيح الخادمي المستقل.</div>
          </div>}
        </>}
      </article>)}
      <p className="text-[11px] leading-5 text-amber-200">يمكن مراجعة تفاصيل القيد المقترح هنا للقراءة فقط. لم يتم تفعيل طلب الاعتماد أو الترحيل من هذه الشاشة بعد؛ لن نسمح بإنشاء مسودة من بيانات الواجهة قبل أن يعيد الخادم بناء القيد من المستند الأصلي ويتحقق من عدم وجود قيد سابق.</p>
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
      <b>ضمان الحماية:</b> فحص سلامة البيانات ومعاينة القيود للقراءة فقط. تفاصيل القيد المقترح لا تعني اعتماده. لا تُعدّل هذه الشاشة المستندات أو القيود التاريخية، ولا تسمح بالترحيل. طلب التصحيح واعتماد مدير مختلف والترحيل لن يُفعّلوا قبل اكتمال التحقق الخادمي من المستند الأصلي ومنع التكرار وتسجيل الموافقات.
    </div>
  </section>;
};
