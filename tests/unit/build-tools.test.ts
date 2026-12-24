import { it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
it('EXT-0028 REG-0028 patched tar retains Capacitor Android and future iOS template extraction', async () => {
  const require = createRequire(import.meta.url);
  const { extractTemplate } = require(
    resolve('node_modules/@capacitor/cli/dist/util/template.js'),
  ) as { extractTemplate: (source: string, destination: string) => Promise<void> };
  const dir = await mkdtemp(join(tmpdir(), 'money-capacitor-template-'));
  try {
    await extractTemplate(
      resolve('node_modules/@capacitor/cli/assets/android-template.tar.gz'),
      join(dir, 'android'),
    );
    expect(await readFile(join(dir, 'android/app/src/main/AndroidManifest.xml'), 'utf8')).toContain(
      '<manifest',
    );
    expect(await readFile(join(dir, 'android/app/build.gradle'), 'utf8')).toContain(
      'com.android.application',
    );
    await extractTemplate(
      resolve('node_modules/@capacitor/cli/assets/ios-spm-template.tar.gz'),
      join(dir, 'ios'),
    );
    expect(await readFile(join(dir, 'ios/App/App.xcodeproj/project.pbxproj'), 'utf8')).toContain(
      'PBXProject',
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
