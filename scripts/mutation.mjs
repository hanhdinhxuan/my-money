import { mkdtemp, cp, symlink, readFile, writeFile, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
const mutants = [
  [
    'transfer-sign',
    'src/domain/finance.ts',
    "t.type === 'expense' || t.type === 'transfer'\n        ? -t.amount",
    "t.type === 'expense' || t.type === 'transfer'\n        ? t.amount",
  ],
  [
    'refund-bound',
    'src/domain/validate.ts',
    'refundTotals.get(original.id)! <= original.amount',
    'refundTotals.get(original.id)! < original.amount',
  ],
  [
    'double-reservation',
    'src/domain/finance.ts',
    'o.plannedAmount - obligationPaid(s, o.id)',
    'o.plannedAmount',
  ],
  [
    'available-clamp',
    'src/domain/finance.ts',
    'const available = Math.max(\n    0,',
    'const available = Math.min(\n    0,',
  ],
  ['period-end-inclusive', 'src/domain/model.ts', 'd < p.endExclusive', 'd <= p.endExclusive'],
  [
    'daily-rounding',
    'src/domain/finance.ts',
    'Math.floor(available / remainingDays)',
    'Math.ceil(available / remainingDays)',
  ],
  [
    'duplicate-operation',
    'src/application/commands.ts',
    'if (receipt) {\n        ensure(receipt.fingerprint === fingerprint',
    'if (false && receipt) {\n        ensure(receipt.fingerprint === fingerprint',
  ],
  [
    'rollback',
    'src/application/commands.ts',
    'return this.db.atomic(async (session) => {\n      const before = await session.snapshot();',
    "return (async()=>{const session=this.db as unknown as import('../infrastructure/persistence').PersistenceSession;const before=await session.snapshot();",
  ],
];
const root = process.cwd(),
  results = [],
  dir = 'artifacts/test-reports/mutation';
await mkdir(dir, { recursive: true });
// Scope is explicitly the eight financial invariants below; repository/CLI packaging
// tests run separately in test:unit, never as accidental kills inside a non-Git temp.
const temp = await mkdtemp(join(tmpdir(), 'money-mutants-'));
try {
  for (const path of ['src', 'tests', 'package.json', 'vite.config.ts'])
    await cp(resolve(root, path), join(temp, path), { recursive: true });
  await symlink(resolve(root, 'node_modules'), join(temp, 'node_modules'), 'dir');
  const run = async (name) => {
    const report = join(temp, 'report-' + name + '.json');
    const execution = spawnSync(
      process.execPath,
      [
        'node_modules/vitest/vitest.mjs',
        'run',
        'tests/unit/mutation-oracles.test.ts',
        '--reporter=json',
        '--outputFile=' + report,
      ],
      { cwd: temp, encoding: 'utf8', timeout: 60000 },
    );
    await writeFile(
      dir + '/' + name + '.log',
      (execution.stdout ?? '') + '\n' + (execution.stderr ?? ''),
    );
    let data;
    try {
      data = JSON.parse(await readFile(report, 'utf8'));
      await cp(report, dir + '/' + name + '.json');
    } catch {
      return { valid: false, exitCode: execution.status, assertions: [] };
    }
    const assertions = data.testResults.flatMap((f) => f.assertionResults ?? []);
    const valid =
      assertions.length === 8 &&
      data.numPendingTests === 0 &&
      (data.numRuntimeErrorTestSuites ?? 0) === 0 &&
      data.testResults.every((f) => (f.assertionResults ?? []).length > 0) &&
      !execution.error;
    return { valid, exitCode: execution.status, assertions };
  };
  const control = await run('unmutated-control');
  if (
    !control.valid ||
    control.exitCode !== 0 ||
    control.assertions.some((t) => t.status !== 'passed')
  )
    throw new Error('Unmutated control failed: mutation results cannot be trusted');
  for (const [name, path, from, to] of mutants) {
    const file = join(temp, path),
      original = await readFile(file, 'utf8');
    try {
      const scope =
        name === 'duplicate-operation' ? original.indexOf(' async saveTransaction(') : 0;
      const offset = original.indexOf(from, scope);
      if (offset < 0) throw new Error('Mutation target missing: ' + name);
      let source = original.slice(0, offset) + original.slice(offset).replace(from, to);
      if (name === 'rollback')
        source = source.replace('return result;\n    });\n  }', 'return result;\n    })();\n  }');
      await writeFile(file, source);
      const result = await run(name);
      const required = result.assertions.find((t) => t.fullName.startsWith('MUT-' + name + ' '));
      const killed = result.valid && result.exitCode === 1 && required?.status === 'failed';
      results.push({
        name,
        status: killed ? 'KILLED' : 'SURVIVED_OR_INVALID',
        exitCode: result.exitCode,
        validExecution: result.valid,
        requiredInvariant: required?.fullName ?? null,
        requiredStatus: required?.status ?? 'MISSING',
        mutationOffset: offset,
      });
      console.log(name, results.at(-1).status);
    } finally {
      await writeFile(file, original);
    }
  }
  await writeFile(
    dir + '/results.json',
    JSON.stringify(
      {
        runAt: new Date().toISOString(),
        unmutatedControl: 'PASS',
        scope:
          'Eight named financial invariant tests; unrelated build-tool tests excluded explicitly',
        results,
      },
      null,
      2,
    ),
  );
  if (results.some((r) => r.status !== 'KILLED')) process.exitCode = 1;
} finally {
  await rm(temp, { recursive: true, force: true });
}
