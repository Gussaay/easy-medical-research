// The update popup of the Android app (src/lib/appUpdate.js does the work).
// An over-the-air update downloads quietly and is applied the next time the
// app opens, so it only shows here when someone asked for it from Settings.
// A new APK that the phone needs shows by itself, with "Later" unless the
// running web layer cannot work without it.
import { useEffect, useSyncExternalStore } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { useStore } from '../lib/store.js';
import { apkSkipped, downloadApk, getState, later, markAppReady, restartNow, startUpdateChecks, subscribe } from '../lib/appUpdate.js';

export function useAppUpdate() {
  return useSyncExternalStore(subscribe, getState);
}

export default function AppUpdate() {
  const [settings] = useStore('settings', {});
  const L = (en, ar) => (settings.lang === 'ar' ? ar : en);
  const s = useAppUpdate();
  // Runs once the app has rendered: only then is this version marked as
  // working, so an update that breaks start-up is rolled back by the updater.
  useEffect(() => { markAppReady(); startUpdateChecks(); }, []);

  const showApk = (s.status === 'apk' || (s.status === 'downloading' && s.apk && s.apkRequired)) && s.apkRequired && !s.dismissed && !apkSkipped();
  const showReady = s.status === 'ready' && !s.dismissed;
  if (!showApk && !showReady) return null;

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="dialog" aria-modal="true">
      <div className="card w-full max-w-sm space-y-3">
        {showApk ? (
          <>
            <h2 className="flex items-center gap-2 text-[17px] font-semibold">
              <Download size={20} className="text-brand-700" aria-hidden="true" /> {L('New app version', 'إصدار جديد من التطبيق')}
            </h2>
            <p className="muted text-sm">
              {s.play
                ? L('Update the app from Google Play to keep getting updates. If Play does not offer it yet, it will within a day or two. Your projects and library stay as they are.',
                  'حدِّث التطبيق من Google Play لتستمر في الحصول على التحديثات. إن لم يظهر التحديث بعد فسيظهر خلال يوم أو يومين. مشاريعك ومكتبتك تبقى كما هي.')
                : L('Download and install it to keep getting updates. Your projects and library stay as they are.',
                  'نزّله وثبّته لتستمر في الحصول على التحديثات. مشاريعك ومكتبتك تبقى كما هي.')}
            </p>
            {s.status === 'downloading' && (
              <div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-brand-100">
                  <div className="h-full bg-brand-800 transition-all" style={{ width: `${s.progress}%` }} />
                </div>
                <p className="muted mt-1 text-xs">{L(`Downloading… ${s.progress}%`, `جارٍ التنزيل… ${s.progress}%`)}</p>
              </div>
            )}
            {s.error && <p className="text-sm text-red-700">{s.error}</p>}
            {!s.play && (
              <p className="muted text-xs">
                {L('If Android asks, allow installing apps from Easy Medical Research.', 'إذا طلب أندرويد ذلك، اسمح بتثبيت التطبيقات من Easy Medical Research.')}
              </p>
            )}
            <div className="flex gap-2">
              <button type="button" className="btn-soft flex-1" onClick={later} disabled={s.status === 'downloading'}>{L('Later', 'لاحقاً')}</button>
              <button type="button" className="btn-primary flex-1" onClick={downloadApk} disabled={s.status === 'downloading'}>
                {s.play ? L('Open Google Play', 'افتح Google Play') : s.status === 'downloading' ? L('Downloading…', 'جارٍ التنزيل…') : L('Download and install', 'نزّل وثبّت')}
              </button>
            </div>
          </>
        ) : (
          <>
            <h2 className="flex items-center gap-2 text-[17px] font-semibold">
              <RefreshCw size={20} className="text-brand-700" aria-hidden="true" /> {L('Update ready', 'التحديث جاهز')}
            </h2>
            <p className="muted text-sm">
              {L(`Version ${s.otaVersion} is downloaded. It installs by itself the next time you open the app, or restart now.`,
                `الإصدار ${s.otaVersion} تم تنزيله. يُثبَّت تلقائياً عند فتح التطبيق في المرة القادمة، أو أعد التشغيل الآن.`)}
            </p>
            <div className="flex gap-2">
              <button type="button" className="btn-soft flex-1" onClick={later}>{L('Later', 'لاحقاً')}</button>
              <button type="button" className="btn-primary flex-1" onClick={restartNow}>{L('Restart now', 'أعد التشغيل الآن')}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
