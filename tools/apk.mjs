// Makes release/Panna.apk. Run with: npm run apk
import { execFileSync } from 'node:child_process'; import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
const www = 'android/app/src/main/assets/www', { version } = JSON.parse(readFileSync('package.json', 'utf8')); rmSync(www, { recursive: true, force: true }); cpSync('dist', www, { recursive: true });
execFileSync('./gradlew', ['assembleRelease', '-q'], { cwd: 'android', stdio: 'inherit', env: { ...process.env, ANDROID_HOME: process.env.ANDROID_HOME ?? `${process.env.HOME}/Library/Android/sdk` } });
const made = JSON.parse(readFileSync('android/app/build/outputs/apk/release/output-metadata.json', 'utf8')).elements[0].versionName; if (made != version) throw new Error(`The APK says version ${made}, but package.json says ${version}.`);
mkdirSync('release', { recursive: true }); copyFileSync('android/app/build/outputs/apk/release/app-release.apk', 'release/Panna.apk'); console.log(`release/Panna.apk, version ${version}, ${(statSync('release/Panna.apk').size / 2 ** 20).toFixed(1)} MB`);
