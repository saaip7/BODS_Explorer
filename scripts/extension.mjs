import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { build as viteBuild } from 'vite';

// Use the API declarations shipped with the developer's VS Code installation.
function declarations() {
  if (process.env.VSCODE_DTS) return process.env.VSCODE_DTS;
  if (existsSync('node_modules/@types/vscode/index.d.ts')) return 'node_modules/@types/vscode/index.d.ts';
  const command = process.platform === 'win32' ? 'where.exe' : 'which';
  const binary = execFileSync(command, ['code'], { encoding: 'utf8' }).split(/\r?\n/)[0];
  const root = resolve(dirname(binary), '..');
  for (const dir of [root, ...readdirSync(root).filter(name => /^[a-f0-9]{10,40}$/i.test(name)).map(name => join(root, name))]) {
    const file = join(dir, 'resources/app/out/vscode-dts/vscode.d.ts');
    if (existsSync(file)) return file;
  }
  throw new Error('Set VSCODE_DTS to the local vscode.d.ts file.');
}
mkdirSync('extension/.types', { recursive: true });
copyFileSync(declarations(), 'extension/.types/vscode.d.ts');
execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'extension/tsconfig.json'], { stdio: 'inherit' });
await viteBuild({
  configFile: false, publicDir: false,
  plugins: [{
    name: 'read-only-inspectors', enforce: 'pre',
    resolveId(id) { if (id === './MappingEditor.tsx') return '\0read-only'; },
    load(id) {
      if (id === '\0read-only') return 'export const useMappings = () => null; export const MappingEditor = () => null;';
    },
  }],
  build: {
    outDir: 'extension/out', emptyOutDir: true, cssCodeSplit: false, modulePreload: false,
    rollupOptions: {
      input: 'extension/preview.tsx',
      output: { format: 'iife', inlineDynamicImports: true, entryFileNames: 'preview.js', assetFileNames: 'preview[extname]' },
    },
  },
});
await viteBuild({
  configFile: false, publicDir: false,
  build: {
    ssr: 'extension/extension.ts', outDir: 'extension/out', emptyOutDir: false,
    rollupOptions: { external: ['vscode'], output: { format: 'cjs', entryFileNames: 'extension.cjs' } },
  },
});
