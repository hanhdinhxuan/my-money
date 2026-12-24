import { mkdir, access, writeFile, chmod } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
const dir = join(homedir(), '.config', 'tien-cua-toi');
await mkdir(dir, { recursive: true, mode: 0o700 });
const store = join(dir, 'release.p12'),
  props = join(dir, 'signing.properties');
try {
  await access(props);
  await access(store);
  console.log('Reusing stable local release signing identity.');
} catch {
  try {
    await access(store);
    throw new Error(
      'Keystore exists without signing.properties; restore credentials rather than replacing identity.',
    );
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const password = randomBytes(32).toString('hex');
  const javaHome =
    process.env.JAVA_HOME ?? '/Applications/Android Studio.app/Contents/jbr/Contents/Home';
  const result = spawnSync(
    join(javaHome, 'bin', 'keytool'),
    [
      '-genkeypair',
      '-keystore',
      store,
      '-storetype',
      'PKCS12',
      '-storepass:env',
      'MONEY_SIGNING_PASSWORD',
      '-keypass:env',
      'MONEY_SIGNING_PASSWORD',
      '-alias',
      'tiencuatoi-release',
      '-keyalg',
      'RSA',
      '-keysize',
      '3072',
      '-validity',
      '10000',
      '-dname',
      'CN=TienCuaToi Local Release, OU=Personal, O=TienCuaToi, C=VN',
    ],
    { env: { ...process.env, MONEY_SIGNING_PASSWORD: password }, encoding: 'utf8' },
  );
  if (result.status !== 0) throw new Error('Key generation failed: ' + result.status);
  await chmod(store, 0o600);
  await writeFile(
    props,
    `storeFile=${store}\nstorePassword=${password}\nkeyAlias=tiencuatoi-release\nkeyPassword=${password}\n`,
    { mode: 0o600 },
  );
  console.log('Created stable local release identity; secrets kept outside repository.');
}
