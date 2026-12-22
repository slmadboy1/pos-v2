import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function hasBinary(bin) {
  const res = spawnSync(bin, ['--version'], { stdio: 'ignore' });
  return res.status === 0;
}

const hasMysqlEnv = Boolean(process.env.MYSQL_TEST_URL || process.env.MYSQL_TEST_HOST);
if (!hasMysqlEnv) {
  console.error('ERROR: Real MySQL release suite requires MYSQL_TEST_URL or MYSQL_TEST_HOST.');
  process.exit(1);
}

for (const bin of ['mysqldump', 'mysql']) {
  if (!hasBinary(bin)) {
    console.error(`ERROR: Required binary "${bin}" is not available on PATH.`);
    process.exit(1);
  }
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'razt-mysql-real-'));
const jsonReportPath = path.join(tmpDir, 'vitest-report.json');

try {
  const vitestBin = path.resolve(process.cwd(), 'node_modules', '.bin', 'vitest');
  const args = [
    'run',
    'src/__tests__/mysqlRealInnoDb.integration.test.ts',
    '--maxWorkers=1',
    '--reporter=default',
    '--reporter=json',
    `--outputFile.json=${jsonReportPath}`,
  ];

  const run = spawnSync(vitestBin, args, {
    stdio: 'inherit',
    env: {
      ...process.env,
      REQUIRE_REAL_MYSQL: 'true',
    },
  });

  if (!fs.existsSync(jsonReportPath)) {
    console.error('ERROR: Vitest JSON report was not generated.');
    process.exit(run.status || 1);
  }

  const report = JSON.parse(fs.readFileSync(jsonReportPath, 'utf8'));
  const total = Number(report.numTotalTests || 0);
  const passed = Number(report.numPassedTests || 0);
  const failed = Number(report.numFailedTests || 0);
  const skipped = Number(report.numPendingTests || 0) + Number(report.numTodoTests || 0);

  console.log('\n=== REAL MYSQL 8.x/InnoDB RELEASE GATE SUMMARY ===');
  console.log(`TOTAL:   ${total}`);
  console.log(`PASSED:  ${passed}`);
  console.log(`FAILED:  ${failed}`);
  console.log(`SKIPPED: ${skipped}`);

  if (run.status !== 0 || total === 0 || failed > 0 || skipped > 0) {
    console.error('RELEASE GATE FAILED: Real MySQL suite must run all tests with 0 failures and 0 skips.');
    process.exit(1);
  }
  console.log('RELEASE GATE PASSED: Zero failures, zero skipped real-MySQL tests.');
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
