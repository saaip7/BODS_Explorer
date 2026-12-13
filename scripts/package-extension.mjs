import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const manifest = JSON.parse(readFileSync('extension/package.json', 'utf8'));
const output = resolve(manifest.name + '-' + manifest.version + '.vsix');
const vsce = resolve('node_modules/@vscode/vsce/vsce');
if (existsSync(vsce)) {
  execFileSync(process.execPath, [vsce, 'package', '--no-dependencies', '--skip-license', '--allow-missing-repository', '-o', output],
    { cwd: 'extension', stdio: 'inherit' });
} else {
  console.log('Using offline ZIP packaging because @vscode/vsce is unavailable.');
  execFileSync('python', ['scripts/offline-vsix.py', output], { stdio: 'inherit' });
}
