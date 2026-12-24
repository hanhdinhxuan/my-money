import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
export async function versionedPwa() {
  const files = new Map<string, Buffer>();
  for (const name of [
    'index.html',
    'sw.js',
    'manifest.webmanifest',
    'icon.svg',
    'icon-192.png',
    'icon-512.png',
    ...(await readdir('dist/assets')).map((f) => 'assets/' + f),
  ])
    files.set('/' + name, await readFile('dist/' + name));
  let version = 'A',
    missing = false,
    failures = 0;
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname,
      original = (path === '/' ? '/index.html' : path).replace(/-(A|B)(\.[^.]+)$/, '$2');
    let bytes = files.get(original);
    if (!bytes || (missing && path.startsWith('/assets/') && /-B\./.test(path))) {
      if (bytes) failures++;
      res.writeHead(404);
      res.end('missing');
      return;
    }
    const ext = original.split('.').at(-1);
    res.setHeader(
      'Content-Type',
      ext === 'js'
        ? 'application/javascript'
        : ext === 'css'
          ? 'text/css'
          : ext === 'html'
            ? 'text/html'
            : ext === 'webmanifest'
              ? 'application/manifest+json'
              : ext === 'svg'
                ? 'image/svg+xml'
                : 'image/png',
    );
    res.setHeader('Cache-Control', 'no-store');
    if (original === '/sw.js' || original === '/index.html') {
      let text = bytes.toString();
      if (original === '/sw.js')
        text = text.replace(/money-shell-([^']+)/, `money-shell-$1-${version}`);
      for (const name of files.keys())
        if (name.startsWith('/assets/'))
          text = text.replaceAll(
            '.' + name,
            '.' + name.replace(/(\.[^.]+)$/, '-' + version + '$1'),
          );
      bytes = Buffer.from(text);
    }
    res.end(bytes);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing fixture server address');
  return {
    url: 'http://127.0.0.1:' + address.port,
    setVersion: (value: 'A' | 'B', broken = false) => {
      version = value;
      missing = broken;
    },
    failedRequests: () => failures,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
