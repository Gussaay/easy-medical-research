// Which version of the app is running. CI (deploy.yml) sets both values on
// every build of main: VITE_APP_VERSION is the release (1.0.<run>) and
// VITE_BUILD the GitHub run number, which is also the APK's versionCode.
// An over-the-air update replaces the web layer, so these describe the code
// that is running now; getInstalledApk() describes the APK on the phone.
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';

export const APP_VERSION = import.meta.env.VITE_APP_VERSION || 'dev';
export const WEB_BUILD = Number(import.meta.env.VITE_BUILD) || 0;
export const IS_NATIVE = Capacitor.isNativePlatform();

/** { build, version } of the installed APK, or null on the web. */
export async function getInstalledApk() {
  if (!IS_NATIVE) return null;
  try {
    const info = await App.getInfo();
    return { build: parseInt(info.build, 10) || 0, version: info.version || '' };
  } catch {
    return null;
  }
}

// The Google Play build has versionName "<version>-play" (android-prepare.mjs
// with STORE=play). Play forbids an app installing its own APK, so that build
// sends people to Play for a new one instead.
export const PLAY_URL = 'https://play.google.com/store/apps/details?id=com.easy.research';
export const isPlayVersion = (version) => /-play$/.test(String(version || ''));
