import React from 'react';

/**
 * Isolated entry screen for MALVIA Supermarket.
 * Deliberately does not import the Auto Parts application, tenant/license
 * services, sync services, or any Auto Parts local-storage/session code.
 */
export default function SupermarketApp() {
  return (
    <main dir="rtl" lang="ar" className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-5">
      <section className="w-full max-w-2xl rounded-3xl border border-emerald-400/20 bg-slate-900 p-8 shadow-2xl">
        <div className="mb-8 flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-400 text-xl font-black text-slate-950">M</div>
          <div>
            <p className="text-xs font-bold tracking-[0.2em] text-emerald-300">MALVIA</p>
            <h1 className="text-xl font-extrabold">SUPERMARKET</h1>
          </div>
        </div>
        <div className="rounded-2xl border border-emerald-400/20 bg-emerald-400/5 p-6">
          <p className="mb-2 text-sm font-bold text-emerald-300">بيئة مستقلة عن نظام قطع الغيار</p>
          <h2 className="mb-3 text-2xl font-extrabold">تم فصل نقطة تشغيل السوبر ماركت</h2>
          <p className="leading-8 text-slate-300">
            هذه معاينة تأسيس MALVIA Supermarket. لن يتم تحميل شاشة تفعيل أو مفتاح محل قطع الغيار،
            ولن يتم استخدام جلسات أو بيانات أو مزامنة نظام قطع الغيار في هذه البيئة.
          </p>
        </div>
        <div className="mt-6 rounded-xl bg-slate-800/80 p-4 text-sm leading-7 text-slate-300">
          <p className="font-bold text-white">حالة الدخول</p>
          <p>تسجيل الدخول غير مفعّل بعد. لن نطلب منك إدخال أي مفتاح أو بيانات محل في هذه المرحلة.</p>
        </div>
        <p className="mt-8 text-center text-xs text-slate-500">MALVIA Supermarket · Isolated Preview</p>
      </section>
    </main>
  );
}
