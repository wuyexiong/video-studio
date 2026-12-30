/**
 * electron-builder `afterPack` hook & standalone Apple Silicon ad-hoc signer.
 *
 * Signs nested frameworks, helpers, dylibs/so/node binaries inside-out with V8/Chromium
 * entitlements BEFORE signing the outer `.app` bundle, so both `--mac dir` and `--mac dmg`
 * produce AMFI-valid Apple Silicon bundles without relying solely on deprecated `--deep`.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ENTITLEMENTS_PATH = path.resolve(__dirname, '../assets/entitlements.mac.plist');

function collectMachOBinaries(dir, results = []) {
  if (!fs.existsSync(dir)) return results;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isSymbolicLink()) continue;
    if (ent.isDirectory()) {
      if (ent.name.endsWith('.app') || ent.name.endsWith('.framework')) {
        collectMachOBinaries(full, results);
        results.push({ path: full, isBundle: true });
      } else {
        collectMachOBinaries(full, results);
      }
    } else if (ent.isFile()) {
      if (/\.(dylib|node|so)$/.test(ent.name) || (fs.statSync(full).mode & 0o111) !== 0) {
        results.push({ path: full, isBundle: false });
      }
    }
  }
  return results;
}

export function signMacAppAdhoc(appPath) {
  if (process.platform !== 'darwin') return;
  if (!fs.existsSync(appPath)) {
    throw new Error(`[sign-adhoc] App bundle not found: ${appPath}`);
  }
  const hasEntitlements = fs.existsSync(ENTITLEMENTS_PATH);
  const entArgs = hasEntitlements ? ['--entitlements', ENTITLEMENTS_PATH] : [];

  const frameworksDir = path.join(appPath, 'Contents', 'Frameworks');
  const nestedItems = collectMachOBinaries(frameworksDir);
  for (const item of nestedItems) {
    try {
      const args = ['--force', '--sign', '-', ...(item.isBundle ? entArgs : []), item.path];
      execFileSync('codesign', args, { stdio: 'pipe' });
    } catch {
      // Non-Mach-O executable scripts (e.g. .sh/.js) inside Frameworks are skipped cleanly
    }
  }

  execFileSync('codesign', ['--force', '--sign', '-', ...entArgs, appPath], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', appPath], { stdio: 'inherit' });
  console.log(`[sign-adhoc] Verified inside-out ad-hoc signature for ${appPath}`);
}

export default async function afterPack(context) {
  if (process.platform !== 'darwin' || context.electronPlatformName !== 'darwin') return;
  const appName = context.packager.appInfo.productFilename;
  const appPath = path.join(context.appOutDir, `${appName}.app`);
  if (fs.existsSync(appPath)) {
    signMacAppAdhoc(appPath);
  }
}
