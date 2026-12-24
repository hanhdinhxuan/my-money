import { spawnSync } from 'node:child_process';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
const target = JSON.parse(await readFile('release/version.json', 'utf8'));
const env = {
  ...process.env,
  JAVA_HOME:
    process.env.MONEY_JAVA_HOME ?? '/Applications/Android Studio.app/Contents/jbr/Contents/Home',
  ANDROID_HOME: process.env.ANDROID_HOME ?? join(homedir(), 'Library/Android/sdk'),
};
function run(cmd, args, cwd = process.cwd()) {
  const result = spawnSync(cmd, args, { cwd, env, stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
run(process.execPath, ['scripts/patch-native-sqlite.mjs']);
run(process.execPath, ['scripts/android-signing.mjs']);
run('npm', ['run', 'build']);
run('npx', ['cap', 'sync', 'android']);
run(
  './gradlew',
  [
    ':app:assembleRelease',
    '-PmoneyVersionCode=' + String(process.env.MONEY_VERSION_CODE ?? target.code),
    '-PmoneyVersionName=' + String(process.env.MONEY_VERSION_NAME ?? target.name),
    '--console=plain',
  ],
  'android',
);
await mkdir('release', { recursive: true });
const name = `tien-cua-toi-${process.env.MONEY_VERSION_NAME ?? target.name}.apk`;
await cp('android/app/build/outputs/apk/release/app-release.apk', 'release/' + name);
const bytes = await readFile('release/' + name);
await writeFile(
  'release/' + name + '.sha256',
  createHash('sha256').update(bytes).digest('hex') + '  ' + name + '\n',
);
console.log('Installable signed APK:', name);
