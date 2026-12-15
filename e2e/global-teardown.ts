import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { BACKEND_DB } from './tests/helpers/backend-db';

const dockerByPlatform: Partial<Record<NodeJS.Platform, string>> = {
  linux: '/usr/bin/docker',
  darwin: '/Applications/Docker.app/Contents/Resources/bin/docker',
  win32: 'C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe',
};

export default function globalTeardown() {
  const dockerBin = process.env.E2E_DOCKER_BIN ?? dockerByPlatform[process.platform];
  if (!dockerBin || !isAbsolute(dockerBin)) {
    throw new Error('Set E2E_DOCKER_BIN to the absolute path of your Docker executable.');
  }

  try {
    execFileSync(dockerBin, ['rm', '-f', 'e2e-mailpit'], { stdio: 'ignore' });
  } catch {
    // The test container may already have stopped or a separate Mailpit may have been reused.
  }

  // The backend is still running (Playwright stops it after this teardown), with the database and its WAL files open
  for (const file of [BACKEND_DB, `${BACKEND_DB}-wal`, `${BACKEND_DB}-shm`]) {
    try {
      rmSync(file, { force: true });
    } catch {
      // Windows refuses to delete an open file: it stays in the temporary folder.
    }
  }
}