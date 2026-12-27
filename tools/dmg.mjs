// Makes release/Panna-<version>-mac-apple-silicon.dmg from release/Panna.app. Run with: npm run dmg
import { execFileSync as run } from 'node:child_process'; import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, symlinkSync } from 'node:fs';
const { version } = JSON.parse(readFileSync('package.json', 'utf8')), dir = 'release/.dmg', out = `release/Panna-${version}-mac-apple-silicon.dmg`;
const has = run('defaults', ['read', `${process.cwd()}/release/Panna.app/Contents/Info.plist`, 'CFBundleShortVersionString'], { encoding: 'utf8' }).trim(); if (has != version) throw new Error(`Panna.app is version ${has}, but package.json says ${version}. Run npm run mac first.`);
rmSync(dir, { recursive: true, force: true }); rmSync(out, { force: true }); mkdirSync(`${dir}/Licences`, { recursive: true }); run('ditto', ['release/Panna.app', `${dir}/Panna.app`]); symlinkSync('/Applications', `${dir}/Applications`);
for (const f of ['LICENSE', 'NOTICE', 'THIRD_PARTY_NOTICES.md']) cpSync(f, `${dir}/Licences/${f}`); if (!existsSync('node_modules/electron/dist/LICENSES.chromium.html')) run('node', ['node_modules/electron/install.js'], { stdio: 'inherit' }); // a fresh copy has not fetched Electron yet
cpSync('node_modules/electron/dist/LICENSES.chromium.html', `${dir}/Licences/LICENSES.chromium.html`);
run('hdiutil', ['create', '-volname', 'Panna', '-srcfolder', dir, '-fs', 'HFS+', '-format', 'UDZO', '-imagekey', 'zlib-level=9', '-quiet', out]); rmSync(dir, { recursive: true, force: true });
console.log(`${out}, ${(statSync(out).size / 2 ** 20).toFixed(1)} MB`);
