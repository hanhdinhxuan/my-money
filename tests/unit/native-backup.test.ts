import { beforeEach, it, expect, vi } from 'vitest';
const disk = vi.hoisted(() => ({
  files: new Map<string, string>(),
  write: vi.fn(),
  append: vi.fn(),
  rename: vi.fn(),
  remove: vi.fn(),
  permissions: vi.fn(),
}));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }));
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Documents: 'DOCUMENTS' },
  Encoding: { UTF8: 'utf8' },
  Filesystem: {
    checkPermissions: disk.permissions,
    requestPermissions: disk.permissions,
    writeFile: disk.write,
    appendFile: disk.append,
    rename: disk.rename,
    deleteFile: disk.remove,
  },
}));
import { download } from '../../src/infrastructure/backup';
beforeEach(() => {
  vi.clearAllMocks();
  disk.files.clear();
  disk.permissions.mockResolvedValue({ publicStorage: 'granted' });
  disk.write.mockImplementation(async ({ path, data }) => {
    disk.files.set(path, data);
  });
  disk.append.mockImplementation(async ({ path, data }) => {
    disk.files.set(path, (disk.files.get(path) ?? '') + data);
  });
  disk.rename.mockImplementation(async ({ from, to }) => {
    disk.files.set(to, disk.files.get(from)!);
    disk.files.delete(from);
  });
  disk.remove.mockImplementation(async ({ path }) => {
    disk.files.delete(path);
  });
});
it('REG-0108 native backup bounds bridge text chunks and preserves exact Unicode bytes', async () => {
  const raw = 'x'.repeat(65535) + '😀' + ' Việt Nam 🇻🇳'.repeat(20000);
  await download(raw, 'large.json');
  expect([...disk.files.values()]).toEqual([raw]);
  expect([...disk.files.keys()][0]).toMatch(/^TienCuaToi\/large-[0-9a-f-]{36}\.json$/);
  expect(disk.files.size).toBe(1);
  const chunks = [...disk.write.mock.calls, ...disk.append.mock.calls].map(
    ([o]) => o.data as string,
  );
  expect(chunks.length).toBeGreaterThan(1);
  for (const chunk of chunks) {
    expect(chunk.length).toBeLessThanOrEqual(65536);
    expect(new TextDecoder().decode(new TextEncoder().encode(chunk))).toBe(chunk);
  }
  expect(disk.rename).toHaveBeenCalledTimes(1);
});
it.each(['append', 'rename'] as const)(
  'REG-0108 failed native backup %s leaves previous file intact and removes partial',
  async (method) => {
    disk.files.set('TienCuaToi/large.json', 'prior backup');
    disk[method].mockRejectedValue(new Error('Synthetic native file failure'));
    await expect(download('x'.repeat(140000), 'large.json')).rejects.toMatchObject({
      code: 'storage',
      cause: expect.objectContaining({ message: 'Synthetic native file failure' }),
    });
    expect([...disk.files]).toEqual([['TienCuaToi/large.json', 'prior backup']]);
  },
);
it('REG-0105 denied native file permission never writes or announces a backup', async () => {
  disk.permissions.mockResolvedValue({ publicStorage: 'denied' });
  await expect(download('payload', 'denied.json')).rejects.toThrow('Cần cho phép');
  expect(disk.write).not.toHaveBeenCalled();
  expect(disk.files.size).toBe(0);
});
it('REG-0113 native repeated export names never overwrite an earlier backup', async () => {
  disk.files.set('TienCuaToi/large.json', 'prior backup');
  await download('first', 'large.json');
  await download('second', 'large.json');
  const names = disk.rename.mock.calls.map(([options]) => options.to as string);
  expect(new Set(names).size).toBe(2);
  for (const name of names) expect(name).toMatch(/^TienCuaToi\/large-[0-9a-f-]{36}\.json$/);
  expect(disk.files.get('TienCuaToi/large.json')).toBe('prior backup');
  expect([...disk.files.values()].sort()).toEqual(['first', 'prior backup', 'second']);
});
it('REG-0113 destructive native rename failure removes partial new output and preserves prior backup', async () => {
  disk.files.set('TienCuaToi/large.json', 'prior backup');
  disk.rename.mockImplementation(async ({ to }) => {
    disk.files.delete(to);
    disk.files.set(to, 'partial new file');
    throw new Error('Synthetic actual-library copy failure');
  });
  await expect(download('x'.repeat(140000), 'large.json')).rejects.toMatchObject({
    code: 'storage',
    cause: expect.objectContaining({ message: 'Synthetic actual-library copy failure' }),
  });
  expect([...disk.files]).toEqual([['TienCuaToi/large.json', 'prior backup']]);
});
it.each(['write', 'append', 'rename'] as const)(
  'REG-0114 native %s failure gives Vietnamese recovery guidance and preserves cause',
  async (method) => {
    const cause = Object.assign(
      new Error("'rename' not supported for the provided source and destinations."),
      { code: 'OS-PLUG-FILE-001' },
    );
    disk[method].mockRejectedValue(cause);
    disk.files.set('TienCuaToi/prior.json', 'prior backup');
    await expect(download('x'.repeat(140000), 'large.json')).rejects.toMatchObject({
      code: 'storage',
      message:
        'Chưa xuất được file backup. Kiểm tra dung lượng và quyền lưu trữ rồi thử lại. Dữ liệu trong app vẫn được giữ nguyên.',
      cause,
    });
    expect([...disk.files]).toEqual([['TienCuaToi/prior.json', 'prior backup']]);
  },
);
