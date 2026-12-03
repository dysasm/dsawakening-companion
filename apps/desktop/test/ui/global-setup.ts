// Builds the synthetic save and records what the backend answers for it, once
// per change to the core crate: the result is cached under target/ui-fixture,
// keyed by a hash of crates/core and Cargo.lock. Nothing here is committed, so
// the recording cannot go stale.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const output = join(root, 'target', 'ui-fixture');
const saveDirectory = join(output, 'synthetic');

function files(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

function inputsHash(): string {
  const hash = createHash('sha256');
  for (const path of [...files(join(root, 'crates', 'core')), join(root, 'Cargo.lock')].sort()) {
    hash.update(relative(root, path));
    hash.update(readFileSync(path));
  }
  return hash.digest('hex');
}

function cargo(...args: string[]): void {
  execFileSync('cargo', ['run', '-q', '-p', 'dsa-core', '-j', '4', '--example', ...args], {
    cwd: root,
    stdio: ['ignore', 'ignore', 'inherit'],
  });
}

export default function setup(): void {
  const stamp = join(output, 'stamp');
  const hash = inputsHash();
  const recording = join(output, 'synthetic.json');
  if (!existsSync(recording) || !existsSync(stamp) || readFileSync(stamp, 'utf8') !== hash) {
    rmSync(output, { recursive: true, force: true });
    mkdirSync(saveDirectory, { recursive: true });
    cargo('test_save', '--', saveDirectory);
    cargo('preview_fixture', '--', join(saveDirectory, '1000_Slot1.db'), recording);
    // The save's path differs between machines; screens that show it must not.
    const fixture = JSON.parse(readFileSync(recording, 'utf8'));
    fixture.save_current.path = 'C:\\Saves\\synthetic\\1000_Slot1.db';
    writeFileSync(recording, JSON.stringify(fixture));
    writeFileSync(stamp, hash);
  }
  process.env.DSA_PREVIEW_FIXTURE = output;
}
