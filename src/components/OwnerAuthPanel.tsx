import React, { useEffect, useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';

type Props = { onAuthenticated: () => void };
export const OwnerAuthPanel: React.FC<Props> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<'loading' | 'login' | 'bootstrap' | 'setup' | 'recovery'>('loading');
  const [pin, setPin] = useState('');
  const [code, setCode] = useState('');
  const [bootstrapToken, setBootstrapToken] = useState('');
  const [recoveryAvailable, setRecoveryAvailable] = useState(false);
  const [recoveryToken, setRecoveryToken] = useState('');
  const [secret, setSecret] = useState('');
  const [setupCode, setSetupCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch('/api/registry?auth=owner', { credentials: 'include' })
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        if (data?.authenticated) { onAuthenticated(); return; }
        setRecoveryAvailable(data?.recoveryAvailable === true); setMode(data?.bootstrapAvailable ? 'bootstrap' : 'login');
      })
      .catch(() => { setError('تعذر الاتصال بخدمة دخول المالك.'); setMode('login'); });
  }, []);

  const post = async (body: Record<string, string>) => {
    const response = await fetch('/api/registry?auth=owner', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data?.error || 'تعذر إتمام العملية.');
    return data;
  };
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      if (mode === 'bootstrap') {
        const data = await post({ action: 'bootstrap', bootstrapToken, pin });
        setSecret(String(data.totpSecret || '')); setBootstrapToken(''); setPin(''); setMode('setup');
      } else if (mode === 'recovery') {
        const data = await post({ action: 'recover', recoveryToken, newPin: pin });
        setSecret(String(data.totpSecret || '')); setRecoveryToken(''); setPin(''); setMode('setup');
      } else if (mode === 'setup') {
        await post({ action: 'confirm-setup', code: setupCode }); setSecret(''); onAuthenticated();
      } else {
        await post({ action: 'login', pin, code }); setPin(''); setCode(''); onAuthenticated();
      }
    } catch (e: any) { setError(String(e?.message || 'تعذر إتمام العملية.')); }
    finally { setBusy(false); }
  };
  if (mode === 'loading') return <div className="flex-1 flex items-center justify-center text-neutral-400 text-sm">جارٍ التحقق من جلسة المالك...</div>;
  return <div className="p-8 sm:p-12 flex flex-col items-center justify-center text-center space-y-4 flex-1">
    <div className="w-16 h-16 rounded-3xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">{mode === 'setup' ? <ShieldCheck className="w-8 h-8" /> : <Lock className="w-8 h-8" />}</div>
    <div className="max-w-md space-y-1.5"><h3 className="text-lg font-black text-white">{mode === 'bootstrap' ? 'إعداد دخول المالك لأول مرة' : mode === 'recovery' ? 'استعادة دخول المالك (Preview)' : mode === 'setup' ? 'إعادة ربط Authenticator' : 'دخول لوحة مالك MALVIA'}</h3><p className="text-xs text-neutral-400">PIN إداري + رمز متغير من تطبيق Authenticator، والتحقق يتم على الخادم.</p></div>
    <form onSubmit={submit} className="w-full max-w-sm space-y-3 pt-2">
      {mode === 'recovery' && <input value={recoveryToken} onChange={e => setRecoveryToken(e.target.value)} type="password" autoComplete="off" placeholder="رمز الاستعادة المخصص لـ Preview" className="w-full h-11 px-3 rounded-xl bg-surface-2 border border-neutral-700 text-white" />}
      {mode === 'bootstrap' && <input value={bootstrapToken} onChange={e => setBootstrapToken(e.target.value)} type="password" autoComplete="off" placeholder="رمز التهيئة المخصص لـ Preview" className="w-full h-11 px-3 rounded-xl bg-surface-2 border border-neutral-700 text-white" />}
      {mode !== 'setup' && <input value={pin} onChange={e => setPin(e.target.value)} type="password" autoComplete={mode === 'bootstrap' || mode === 'recovery' ? 'new-password' : 'current-password'} placeholder={mode === 'bootstrap' || mode === 'recovery' ? 'أنشئ PIN قويًا (12 خانة على الأقل)' : 'PIN المالك'} className="w-full h-12 px-3 text-center tracking-widest font-mono rounded-xl bg-surface-2 border border-neutral-700 text-white" />}
      {mode === 'login' && <input value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="رمز Authenticator المكون من 6 أرقام" className="w-full h-12 px-3 text-center tracking-[0.35em] font-mono rounded-xl bg-surface-2 border border-neutral-700 text-white" />}
      {mode === 'setup' && <><p className="text-xs text-emerald-300">أضف المفتاح إلى تطبيق Authenticator ثم أدخل الرمز الحالي لتفعيل الحساب.</p><div className="rounded-xl bg-neutral-900 border border-neutral-700 p-3 text-amber-300 font-mono text-sm break-all select-all">{secret}</div><input value={setupCode} onChange={e => setSetupCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="رمز التفعيل من التطبيق" className="w-full h-12 px-3 text-center tracking-[0.35em] font-mono rounded-xl bg-surface-2 border border-neutral-700 text-white" /></>}
      <button disabled={busy || (mode === 'bootstrap' && (!bootstrapToken || pin.length < 12)) || (mode === 'recovery' && (!recoveryToken || pin.length < 12)) || (mode === 'login' && (!pin || code.length !== 6)) || (mode === 'setup' && setupCode.length !== 6)} className="w-full py-3 rounded-xl bg-amber-500 text-neutral-950 font-black text-xs disabled:opacity-50">{busy ? 'جارٍ التحقق...' : mode === 'bootstrap' ? 'تهيئة حساب المالك' : mode === 'recovery' ? 'إعادة ضبط الدخول وربط التطبيق' : mode === 'setup' ? 'تفعيل Authenticator' : 'تسجيل الدخول الآمن'}</button>
    </form>
    {mode === 'login' && recoveryAvailable && <button type="button" onClick={() => { setError(''); setPin(''); setCode(''); setMode('recovery'); }} className="text-xs text-amber-300 underline underline-offset-4">تعذر الدخول؟ استعادة آمنة (Preview)</button>}
    {mode === 'recovery' && <p className="text-[11px] text-neutral-400 max-w-sm">هذه العملية تعمل على Preview فقط، وتلغي جلسات المالك السابقة وتعيد ربط Authenticator. رمز الاستعادة يُستخدم مرة واحدة.</p>}
    {error && <p className="text-xs text-rose-400 max-w-sm">{error}</p>}
    <span className="text-[11px] text-neutral-500 font-mono">MALVIA Secure Owner Access</span>
  </div>;
};
