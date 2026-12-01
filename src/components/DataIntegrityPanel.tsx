import React, { useMemo } from 'react';
import { AlertTriangle, CheckCircle2, Info, ShieldCheck, RefreshCw } from 'lucide-react';
import { scanDataIntegrity, type IntegrityInput, type IntegrityIssue } from '../utils/dataIntegrity';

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
  const issues = useMemo(() => scanDataIntegrity(data), [data]);
  const critical = issues.filter(x => x.severity === 'critical').length;
  const warnings = issues.filter(x => x.severity === 'warning').length;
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
      <b>ضمان الحماية:</b> هذا الإصدار للفحص والإظهار فقط. لا يحذف أو يعدّل أو يعيد ترحيل أي فاتورة أو حركة أو قيد. مرحلة اعتماد التصحيحات الآمنة وسجل موافقات المدير ستُفعّل بعد إضافة مسار مراجعة خادمي محمي واختباره.
    </div>
  </section>;
};
