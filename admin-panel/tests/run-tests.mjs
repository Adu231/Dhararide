import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const tempDir = join(
  process.cwd(),
  'node_modules',
  '.cache',
  `dharride-tests-${Date.now()}`
);
mkdirSync(tempDir, { recursive: true });

const testEntries = [
  {
    entry: 'tests/ratingsReviews.test.ts',
    out: join(tempDir, 'ratingsReviews.test.mjs'),
    envDefine: '{}',
  },
  {
    entry: 'tests/lowPriorityAudit.test.ts',
    out: join(tempDir, 'lowPriorityAudit.test.mjs'),
    envDefine: '{}',
  },
  {
    entry: 'tests/loginAuthProd.test.ts',
    out: join(tempDir, 'loginAuthProd.test.mjs'),
    envDefine: '{"DEV":false,"PROD":true}',
  },
  {
    entry: 'tests/loginAuthDev.test.ts',
    out: join(tempDir, 'loginAuthDev.test.mjs'),
    envDefine: '{"DEV":true,"PROD":false}',
  },
];

try {
  for (const item of testEntries) {
    await build({
      entryPoints: [item.entry],
      outfile: item.out,
      bundle: true,
      platform: 'node',
      format: 'esm',
      packages: 'external',
      jsx: 'automatic',
      define: {
        'import.meta.env': item.envDefine,
      },
    });
  }

  execFileSync(
    process.execPath,
    ['--test', ...testEntries.map((item) => item.out)],
    { stdio: 'inherit' }
  );
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
