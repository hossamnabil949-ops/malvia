import React, { useEffect, useRef, useState } from 'react';
import { BarcodeScanButton } from './BarcodeScanner';
import { cleanBarcode } from '../utils/barcodeLookup';
import { Printer, ScanBarcode, CheckCircle2, AlertCircle, Bluetooth, Usb, Wifi, Save, RotateCcw } from 'lucide-react';

type HardwarePrefs = {
  paperWidth: '58' | '80';
  autoPrint: boolean;
  copies: number;
  connection: 'browser' | 'usb' | 'network' | 'bluetooth';
};

const defaults: HardwarePrefs = { paperWidth: '80', autoPrint: false, copies: 1, connection: 'browser' };

export const HardwareSettingsPanel: React.FC<{ tenantKey: string }> = ({ tenantKey }) => {
  const storageKey = `malvia.hardware.settings.v1:${tenantKey}`;
  const [prefs, setPrefs] = useState<HardwarePrefs>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      return raw ? { ...defaults, ...JSON.parse(raw) } : defaults;
    } catch { return defaults; }
  });
  const [saved, setSaved] = useState(false);
  const [scanMode, setScanMode] = useState(false);
  const [scanValue, setScanValue] = useState('');
  const [lastScan, setLastScan] = useState('');
  const [printerMessage, setPrinterMessage] = useState('');
  const [cameraCode, setCameraCode] = useState('');

  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(prefs)); } catch { /* local storage may be unavailable */ }
    setSaved(true);
    const id = window.setTimeout(() => setSaved(false), 1400);
    return () => window.clearTimeout(id);
  }, [prefs, storageKey]);

  useEffect(() => {
    if (!scanMode) return;
    let buffer = '';
    let lastAt = 0;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const now = performance.now();
      if (now - lastAt > 90) buffer = '';
      lastAt = now;
      if (event.key === 'Enter' || event.key === 'Tab') {
        if (buffer.length >= 3) {
          event.preventDefault();
          event.stopPropagation();
          const code = cleanBarcode(buffer);
          setScanValue(code);
          setLastScan(code);
          buffer = '';
        }
        return;
      }
      if (event.key.length === 1) buffer += event.key;
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [scanMode]);

  const printTest = () => {
    const popup = window.open('', '_blank', 'width=420,height=680');
    if (!popup) {
      setPrinterMessage('المتصفح منع نافذة الطباعة. اسمح بالنوافذ المنبثقة ثم أعد الاختبار.');
      return;
    }
    const width = prefs.paperWidth === '58' ? '58mm' : '80mm';
    const copies = Math.max(1, Math.min(3, Number(prefs.copies) || 1));
    const copiesHtml = Array.from({ length: copies }, (_, index) => `
      <section class="receipt">
        <h2>MALVIA</h2><p>اختبار توصيل الطابعة</p><hr>
        <p>الورق: ${width}</p><p>التاريخ: ${new Date().toLocaleString('ar-EG')}</p>
        <p>هذه فاتورة تجريبية — ليست عملية بيع</p><hr>
        <strong>تم تجهيز نموذج الطباعة بنجاح</strong>
        <small>نسخة ${index + 1} من ${copies}</small>
      </section>`).join('');
    popup.document.write(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>MALVIA — اختبار الطابعة</title><style>
      @page{size:${width} auto;margin:3mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#111;margin:0}
      .receipt{width:${width};max-width:100%;margin:0 auto 8mm;text-align:center;font-size:12px;line-height:1.6;page-break-after:always}
      h2{font-size:22px;margin:0 0 6px}p{margin:5px 0}hr{border:0;border-top:1px dashed #555;margin:8px 0}
      small{display:block;margin-top:8px}@media screen{body{padding:12px}.receipt{border:1px dashed #aaa;padding:10px}}
    </style></head><body>${copiesHtml}<script>window.onload=function(){setTimeout(function(){window.print()},250)};<\/script></body></html>`);
    popup.document.close();
    setPrinterMessage('تم إرسال نموذج الاختبار إلى نافذة الطباعة. اختر الطابعة المتصلة بالجهاز.');
  };

  const update = <K extends keyof HardwarePrefs>(key: K, value: HardwarePrefs[K]) =>
    setPrefs(current => ({ ...current, [key]: value }));

  return (
    <div className="space-y-5" dir="rtl">
      <div className="rounded-2xl border border-neutral-800 bg-surface-2 p-5">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-11 h-11 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center"><ScanBarcode className="w-6 h-6" /></div>
          <div><h2 className="text-base font-black text-white">قارئ الباركود</h2><p className="text-xs text-neutral-400">USB HID وBluetooth HID — يعملان كلوحة مفاتيح بدون إنترنت</p></div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
          <div className="rounded-xl border border-neutral-700 p-3"><div className="flex items-center gap-2 text-sm font-bold text-white"><Usb className="w-4 h-4 text-emerald-400"/> USB</div><p className="text-xs text-neutral-400 mt-1">وصّل القارئ بالجهاز، ثم اختبر القراءة. لا يحتاج غالباً إلى تعريف.</p></div>
          <div className="rounded-xl border border-neutral-700 p-3"><div className="flex items-center gap-2 text-sm font-bold text-white"><Bluetooth className="w-4 h-4 text-sky-400"/> Bluetooth</div><p className="text-xs text-neutral-400 mt-1">اقرن القارئ من إعدادات Windows أو Android كلوحة مفاتيح Bluetooth.</p></div>
        </div>
        <div className="flex flex-wrap gap-2 mt-4">
          <button onClick={() => { setScanMode(value => !value); setScanValue(''); }} className={`px-4 py-2 rounded-xl text-xs font-bold ${scanMode ? 'bg-rose-500 text-white' : 'bg-amber-500 text-neutral-950'}`}>{scanMode ? 'إيقاف اختبار القارئ' : 'بدء اختبار قارئ USB / Bluetooth'}</button>
          <BarcodeScanButton onScan={code => { setCameraCode(code); setLastScan(code); }} label="اختبار كاميرا الجهاز" continuous={false} />
        </div>
        {scanMode && <p className="text-xs text-amber-300 mt-2">وضع الاختبار نشط. امسح أي باركود؛ سينتهي الإدخال عند Enter أو Tab.</p>}
        <div className="mt-3 rounded-xl bg-neutral-950/60 border border-neutral-800 p-3">
          <label className="block text-xs text-neutral-400 mb-1">آخر باركود تم استقباله</label>
          <div className="font-mono text-lg text-white break-all min-h-7">{lastScan || 'لم يتم استقبال قراءة بعد'}</div>
          {lastScan && <button onClick={() => { setLastScan(''); setScanValue(''); setCameraCode(''); }} className="mt-2 text-xs text-neutral-400 underline">مسح نتيجة الاختبار</button>}
        </div>
      </div>

      <div className="rounded-2xl border border-neutral-800 bg-surface-2 p-5">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-11 h-11 rounded-xl bg-sky-500/15 text-sky-400 flex items-center justify-center"><Printer className="w-6 h-6"/></div>
          <div><h2 className="text-base font-black text-white">طابعة الفواتير</h2><p className="text-xs text-neutral-400">إعدادات محلية محفوظة على هذا الجهاز وتعمل دون إنترنت</p></div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="text-xs text-neutral-300">عرض الورق
            <select value={prefs.paperWidth} onChange={e => update('paperWidth', e.target.value as '58' | '80')} className="block w-full mt-1 h-10 rounded-xl bg-neutral-950 border border-neutral-700 px-3 text-white"><option value="58">58 mm</option><option value="80">80 mm</option></select>
          </label>
          <label className="text-xs text-neutral-300">عدد نسخ الاختبار
            <select value={prefs.copies} onChange={e => update('copies', Number(e.target.value))} className="block w-full mt-1 h-10 rounded-xl bg-neutral-950 border border-neutral-700 px-3 text-white"><option value={1}>نسخة واحدة</option><option value={2}>نسختان</option><option value={3}>3 نسخ</option></select>
          </label>
          <label className="text-xs text-neutral-300 sm:col-span-2">طريقة الاتصال
            <select value={prefs.connection} onChange={e => update('connection', e.target.value as HardwarePrefs['connection'])} className="block w-full mt-1 h-10 rounded-xl bg-neutral-950 border border-neutral-700 px-3 text-white">
              <option value="browser">نافذة طباعة النظام (الأكثر توافقاً)</option><option value="usb">USB — يتطلب Print Bridge لاحقاً</option><option value="network">شبكة — يتطلب Print Bridge لاحقاً</option><option value="bluetooth">Bluetooth — يتطلب تكامل الجهاز لاحقاً</option>
            </select>
          </label>
        </div>
        <label className="flex items-start gap-2 mt-4 text-xs text-neutral-300"><input type="checkbox" checked={prefs.autoPrint} onChange={e => update('autoPrint', e.target.checked)} className="mt-0.5 accent-amber-500"/> تفضيل الطباعة التلقائية بعد البيع <span className="text-amber-300">(يحفظ التفضيل؛ تفعيل الطباعة التلقائية الفعلية يحتاج ربط دورة إتمام البيع)</span></label>
        <button onClick={printTest} className="mt-4 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-sky-500 text-neutral-950 text-xs font-black"><Printer className="w-4 h-4"/> طباعة نموذج تجريبي</button>
        {printerMessage && <p className="text-xs text-sky-300 mt-3">{printerMessage}</p>}
        <div className="mt-4 rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 text-xs text-neutral-300 leading-6">
          <strong className="text-amber-300">ملاحظة التوافق:</strong> نافذة الطباعة تعمل على Windows وAndroid حسب دعم المتصفح والطابعة. الطباعة الصامتة المباشرة عبر USB/Bluetooth/الشبكة تحتاج خدمة محلية خاصة بكل نظام؛ لا يمكن للمتصفح وحده ضمان اكتشاف كل موديلات الطابعات أو الطباعة الصامتة.
        </div>
      </div>
      <div className="flex items-center gap-2 text-xs text-neutral-400"><Save className="w-4 h-4"/>{saved ? 'تم حفظ إعدادات الجهاز محلياً' : 'يتم حفظ الإعدادات محلياً تلقائياً'} <span className="text-emerald-400"><CheckCircle2 className="inline w-3.5 h-3.5"/></span></div>
    </div>
  );
};
