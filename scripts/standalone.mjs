import { createHash } from 'node:crypto';
import { readFile, readdir, unlink, writeFile } from 'node:fs/promises';

const directory = new URL('../dist/', import.meta.url);
const files = (await readdir(directory)).sort().join(' ');
if (files !== 'index.html viewer.css viewer.js') {
  throw new Error('Expected only the HTML entry and its JavaScript and CSS bundles.');
}

const htmlPath = new URL('index.html', directory);
const scriptPath = new URL('viewer.js', directory);
const stylePath = new URL('viewer.css', directory);
const [html, js, css] = await Promise.all(
  [htmlPath, scriptPath, stylePath].map((path) => readFile(path, 'utf8')),
);

const scriptTag = /<script\b[^>]*\bsrc="\.\/viewer\.js"[^>]*><\/script>/;
const styleTag = /<link\b[^>]*\bhref="\.\/viewer\.css"[^>]*>/;
if (!html.includes('<head>') || !scriptTag.test(html) || !styleTag.test(html)) {
  throw new Error('The build is missing the expected entry tags.');
}

// Hash the inline text as the HTML parser sees it.
const script = js.replace(/\r\n?/g, '\n').replace(/<\/script/gi, '<\\/script');
const style = css.replace(/\r\n?/g, '\n').replace(/<\/style/gi, '<\\/style');
const hash = (source) => `'sha256-${createHash('sha256').update(source).digest('base64')}'`;
const policy = [
  "default-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  `script-src ${hash(script)}`,
  `style-src ${hash(style)}`,
].join('; ');

const standalone = html
  .replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${policy}">`)
  .replace(scriptTag, () => `<script type="module">${script}</script>`)
  .replace(styleTag, () => `<style>${style}</style>`);

await writeFile(htmlPath, standalone);
await Promise.all([unlink(scriptPath), unlink(stylePath)]);
