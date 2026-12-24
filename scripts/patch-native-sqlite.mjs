import { readFile, writeFile } from 'node:fs/promises';
const pkg = JSON.parse(
  await readFile('node_modules/@capacitor-community/sqlite/package.json', 'utf8'),
);
if (pkg.version !== '8.1.1')
  throw new Error('Review native lifecycle patch before upgrading SQLite plugin.');
const base =
  'node_modules/@capacitor-community/sqlite/android/src/main/java/com/getcapacitor/community/database/sqlite/';
const path = base + 'CapacitorSQLite.java';
let native = await readFile(path, 'utf8');
native = native.replace(
  '    private void closeAllConnections() throws Exception {',
  '    public void closeAllConnections() throws Exception {',
);
const start = native.indexOf('    public void closeConnection(String dbName, Boolean readonly)');
const end = native.indexOf('    public void getFromHTTPRequest', start);
if (start < 0 || end < 0) throw new Error('SQLite closeConnection contract changed');
let closing = native.slice(start, end);
if (!closing.includes('// Money: rollback unfinished transaction'))
  closing = closing.replace(
    '                    db.close();',
    '                    // Money: rollback unfinished transaction on its owning bridge thread.\n                    if (db.inTransaction()) db.rollbackTransaction();\n                    db.close();',
  );
native = native.slice(0, start) + closing + native.slice(end);
await writeFile(path, native);
const pluginPath = base + 'CapacitorSQLitePlugin.java';
let plugin = await readFile(pluginPath, 'utf8');
const oldStart = plugin.indexOf('    // Money lifecycle fix:');
if (oldStart >= 0) {
  const oldEnd = plugin.indexOf('    private static final String TAG', oldStart);
  if (oldEnd < 0) throw new Error('SQLite owned patch boundary changed');
  plugin = plugin.slice(0, oldStart) + plugin.slice(oldEnd);
}
const header = 'public class CapacitorSQLitePlugin extends Plugin {';
const patch = `${header}
    // Money lifecycle fix: asynchronous owner-thread cleanup; no Android main-thread wait.
    private static volatile java.util.concurrent.CompletableFuture<Void> moneyPendingClose = java.util.concurrent.CompletableFuture.completedFuture(null);
    private java.util.concurrent.CompletableFuture<Void> moneyPreviousClose = java.util.concurrent.CompletableFuture.completedFuture(null);
    @Override
    protected void handleOnDestroy() {
        java.util.concurrent.CompletableFuture<Void> closing = new java.util.concurrent.CompletableFuture<>();
        moneyPendingClose = closing;
        getBridge().execute(() -> {
            try { if (implementation != null) implementation.closeAllConnections(); closing.complete(null); }
            catch (Exception error) { closing.completeExceptionally(error); }
        });
        super.handleOnDestroy();
    }

`;
if (!plugin.includes(header)) throw new Error('SQLite plugin class changed');
plugin = plugin.replace(header, patch);
plugin = plugin.replace(
  '    public void load() {\n',
  '    public void load() {\n        moneyPreviousClose = moneyPendingClose;\n',
);
// Idempotent replacement: remove earlier owned load/open statements before adding current ones.
plugin = plugin.replace(
  /( {8}moneyPreviousClose = moneyPendingClose;\n){2,}/g,
  '        moneyPreviousClose = moneyPendingClose;\n',
);
const open = '    public void open(PluginCall call) {';
const gate = `${open}
        try { moneyPreviousClose.get(30, java.util.concurrent.TimeUnit.SECONDS); }
        catch (Exception error) { call.reject("SQLite previous Activity cleanup did not finish; close and reopen the app. Data was preserved."); return; }
`;
if (!plugin.includes('moneyPreviousClose.get(30,')) {
  if (!plugin.includes(open)) throw new Error('SQLite plugin open contract changed');
  plugin = plugin.replace(open, gate);
}
await writeFile(pluginPath, plugin);
console.log('Verified SQLite asynchronous lifecycle cleanup and rollback patch.');

// A save must not reach SQLite until its retry operation ID is durable on disk.
const preferencesPackage = JSON.parse(
  await readFile('node_modules/@capacitor/preferences/package.json', 'utf8'),
);
if (preferencesPackage.version !== '8.0.1')
  throw new Error('Review durable draft patch before upgrading Preferences.');
const preferencesBase =
  'node_modules/@capacitor/preferences/android/src/main/java/com/capacitorjs/plugins/preferences/';
const preferencesPath = preferencesBase + 'Preferences.java';
let preferences = await readFile(preferencesPath, 'utf8');
if (!preferences.includes('public boolean setDurably(')) {
  const signature = '    public void set(String key, String value) {';
  if (!preferences.includes(signature)) throw new Error('Preferences set contract changed');
  preferences = preferences.replace(
    signature,
    '    public boolean setDurably(String key, String value) {\n        return preferences.edit().putString(key, value).commit();\n    }\n\n' +
      signature,
  );
  await writeFile(preferencesPath, preferences);
}
const preferencesPluginPath = preferencesBase + 'PreferencesPlugin.java';
let preferencesPlugin = await readFile(preferencesPluginPath, 'utf8');
if (!preferencesPlugin.includes('preferences.setDurably(key, value)')) {
  const setter = '        preferences.set(key, value);';
  if (!preferencesPlugin.includes(setter))
    throw new Error('Preferences plugin set contract changed');
  preferencesPlugin = preferencesPlugin.replace(
    setter,
    `        // Money: await durable operation ID before any financial transaction.
        if (key.startsWith("money-draft")) {
            if (!preferences.setDurably(key, value)) { call.reject("Draft could not be committed to device storage"); return; }
        } else {
            preferences.set(key, value);
        }`,
  );
  await writeFile(preferencesPluginPath, preferencesPlugin);
}
console.log('Verified durable Android draft acknowledgement patch.');
