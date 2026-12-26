// Runs in CI after `npx cap add android` / `npx cap sync android`.
// The android/ folder is generated on each build (it is in .gitignore), so the
// few things the generated project needs for in-app updates are applied here:
//   - versionCode = the GitHub run number, so every APK is newer than the last
//     and Android installs it over the old one.
//   - versionName = the release version, which the over-the-air updater also
//     reports for the web layer built into the APK.
//   - REQUEST_INSTALL_PACKAGES, so the app can open the Android installer for
//     a downloaded update.
//   - The launcher icon, splash and Arabic name from android-res/ (drawn by
//     brand-icons.mjs), in place of Capacitor's own.
// Every change is checked: a silent miss used to ship APKs with versionCode 1.
import { cpSync, existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';

const build = Number(process.env.BUILD);
const version = process.env.APP_VERSION;
if (!Number.isInteger(build) || build < 1 || !version) {
  console.error('BUILD (a whole number) and APP_VERSION must be set.');
  process.exit(1);
}

const gradlePath = 'android/app/build.gradle';
let gradle = readFileSync(gradlePath, 'utf8');
const before = gradle;
gradle = gradle
  .replace(/versionCode\s+\d+/, `versionCode ${build}`)
  .replace(/versionName\s+"[^"]*"/, `versionName "${version}"`);
if (!gradle.includes(`versionCode ${build}`) || !gradle.includes(`versionName "${version}"`)) {
  console.error(`Could not set the version in ${gradlePath}.`);
  process.exit(1);
}
// Google sign-in (@capgo/capacitor-social-login) asks for androidx.browser
// 1.9.0, which needs compileSdk 36 and a newer Android Gradle plugin than
// Capacitor 7 ships, so the APK build failed. 1.8.0 is what the course
// monitor app forces too, and it works with everything the plugin uses.
if (!gradle.includes("force 'androidx.browser:browser:1.8.0'")) {
  gradle += `\nconfigurations.all {\n    resolutionStrategy {\n        force 'androidx.browser:browser:1.8.0'\n    }\n}\n`;
}
if (gradle !== before) writeFileSync(gradlePath, gradle);

const manifestPath = 'android/app/src/main/AndroidManifest.xml';
let manifest = readFileSync(manifestPath, 'utf8');
const perm = 'android.permission.REQUEST_INSTALL_PACKAGES';
if (!manifest.includes(perm)) {
  manifest = manifest.replace('</manifest>', `    <uses-permission android:name="${perm}" />\n</manifest>`);
  writeFileSync(manifestPath, manifest);
}
if (!readFileSync(manifestPath, 'utf8').includes(perm)) {
  console.error('Could not add the install permission.');
  process.exit(1);
}

const res = 'android/app/src/main/res';
for (const dir of readdirSync(res)) {
  if (dir.startsWith('drawable')) rmSync(`${res}/${dir}/splash.png`, { force: true });
}
cpSync('android-res', res, { recursive: true });
if (existsSync(`${res}/drawable/splash.png`) || !readFileSync(`${res}/values/ic_launcher_background.xml`, 'utf8').includes('#001C5E')) {
  console.error('Could not put the app icon in place.');
  process.exit(1);
}

const plugins = readFileSync('android/capacitor.settings.gradle', 'utf8');
for (const p of ['capgo-capacitor-updater', 'capacitor-community-file-opener', 'capacitor-filesystem', 'capacitor-app']) {
  if (!plugins.includes(p)) {
    console.error(`The ${p} plugin is missing from the Android project.`);
    process.exit(1);
  }
}
console.log(`Android project ready: versionCode ${build}, versionName ${version}.`);
