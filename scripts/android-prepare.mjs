// Runs in CI after `npx cap add android` / `npx cap sync android`.
// The android/ folder is generated on each build (it is in .gitignore), so the
// few things the generated project needs for in-app updates are applied here:
//   - versionCode = the GitHub run number, so every APK is newer than the last
//     and Android installs it over the old one.
//   - versionName = the release version, which the over-the-air updater also
//     reports for the web layer built into the APK.
//   - REQUEST_INSTALL_PACKAGES, so the app can open the Android installer for
//     a downloaded update. Not in the Google Play build (STORE=play): Play
//     does not allow an app to install its own updates, so that build has
//     versionName <version>-play, no such permission, and the app sends
//     people to Play for a new APK (src/lib/appUpdate.js).
//   - Target Android 16 (API 36), which Google Play requires of every new app
//     and update since 31 Aug 2026; Capacitor 7 generates 35.
//   - The launcher icon, splash and Arabic name from android-res/ (drawn by
//     brand-icons.mjs), in place of Capacitor's own.
// Every change is checked: a silent miss used to ship APKs with versionCode 1.
import { cpSync, existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';

const build = Number(process.env.BUILD);
const play = process.env.STORE === 'play';
const version = play ? `${process.env.APP_VERSION}-play` : process.env.APP_VERSION;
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

// API 36 needs Android Gradle plugin 8.9.1 or later (it runs on the Gradle
// 8.11.1 that Capacitor 7's wrapper already uses).
const varsPath = 'android/variables.gradle';
let vars = readFileSync(varsPath, 'utf8')
  .replace(/compileSdkVersion\s*=\s*\d+/, 'compileSdkVersion = 36')
  .replace(/targetSdkVersion\s*=\s*\d+/, 'targetSdkVersion = 36');
writeFileSync(varsPath, vars);
const rootGradlePath = 'android/build.gradle';
const rootGradle = readFileSync(rootGradlePath, 'utf8').replace(/com\.android\.tools\.build:gradle:[\d.]+/, 'com.android.tools.build:gradle:8.9.1');
writeFileSync(rootGradlePath, rootGradle);
if (!vars.includes('targetSdkVersion = 36') || !vars.includes('compileSdkVersion = 36') || !rootGradle.includes('gradle:8.9.1')) {
  console.error('Could not set API 36 and the Android Gradle plugin.');
  process.exit(1);
}

const manifestPath = 'android/app/src/main/AndroidManifest.xml';
let manifest = readFileSync(manifestPath, 'utf8');
const perm = 'android.permission.REQUEST_INSTALL_PACKAGES';
const permLine = `    <uses-permission android:name="${perm}" />\n`;
if (play) {
  // The same android/ folder may have just built the APK, so take it out.
  manifest = manifest.split(permLine).join('');
  writeFileSync(manifestPath, manifest);
  if (manifest.includes(perm)) {
    console.error('Could not remove the install permission from the Play build.');
    process.exit(1);
  }
} else {
  if (!manifest.includes(perm)) {
    manifest = manifest.replace('</manifest>', `${permLine}</manifest>`);
    writeFileSync(manifestPath, manifest);
  }
  if (!readFileSync(manifestPath, 'utf8').includes(perm)) {
    console.error('Could not add the install permission.');
    process.exit(1);
  }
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
console.log(`Android project ready${play ? ' for Google Play' : ''}: versionCode ${build}, versionName ${version}, target API 36.`);
