import { execFileSync } from 'node:child_process';
import { isAbsolute } from 'node:path';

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
}