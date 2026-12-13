import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { scanSource } from '../src/source/positions.ts';
import type { SourceRef } from '../src/source/positions.ts';
import { fromPreview } from '../src/source/messages.ts';
import type { HostMessage } from '../src/source/messages.ts';

const command = 'bodsExplorer.openPreviewToSide';
const panels = new Map<string, vscode.WebviewPanel>();

function template() {
  const nonce = randomBytes(20).toString('hex');
  const js = readFileSync(join(__dirname, 'preview.js'), 'utf8').replace(/<\/script/gi, '<\\/script');
  const css = readFileSync(join(__dirname, 'preview.css'), 'utf8');
  return `<!doctype html><html><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'">
    <style nonce="${nonce}">${css}</style></head>
    <body><div id="root"></div><script nonce="${nonce}">${js}</script></body></html>`;
}

function openPreview(uri?: vscode.Uri) {
  const { window, workspace } = vscode;
  const editor = uri ? window.visibleTextEditors.find(e => e.document.uri.toString() === uri.toString()) : window.activeTextEditor;
  if (!editor || !workspace.isTrusted || vscode.env.remoteName || editor.document.uri.scheme !== 'file'
    || editor.document.uri.authority || (editor.document.languageId !== 'xml' && !/\.xml$/i.test(editor.document.fileName))) {
    void window.showErrorMessage('Open a local XML file in a trusted VS Code Desktop window.');
    return;
  }
  const doc = editor.document;
  const key = doc.uri.toString();
  const existing = panels.get(key);
  if (existing) {
    existing.reveal(existing.viewColumn ?? vscode.ViewColumn.Beside, true);
    return;
  }
  const document = randomBytes(16).toString('hex');
  function scan(text: string) {
    try {
      const { refs } = scanSource(text, document, doc.version);
      if (refs[0]?.tag === 'DataIntegratorExport') return refs;
    } catch { /* Only the Webview's shared DOM parser can accept a snapshot. */ }
    return [];
  }
  const initial = scan(doc.getText());
  if (!initial.length) {
    void window.showErrorMessage('Choose well-formed BODS XML rooted at DataIntegratorExport without DTD or entity declarations.');
    return;
  }

  const panel = window.createWebviewPanel('bodsExplorer.preview', 'BODS Explorer',
    { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
    { enableScripts: true, enableCommandUris: false, localResourceRoots: [], retainContextWhenHidden: true });
  panels.set(key, panel);
  const decoration = window.createTextEditorDecorationType({
    backgroundColor: new vscode.ThemeColor('editor.wordHighlightStrongBackground'),
    border: '1px solid', borderColor: new vscode.ThemeColor('editor.focusedStackFrameHighlightBackground'),
  });
  let linked = editor;
  let refs: SourceRef[] = initial;
  let valid = false;
  let ready = false;
  let closed = false;
  let generation = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let refreshWhenVisible = false;
  function clear() {
    generation++;
    for (const visible of window.visibleTextEditors) {
      if (visible.document === doc) visible.setDecorations(decoration, []);
    }
  }
  function post(message: HostMessage) {
    if (ready && !closed) void panel.webview.postMessage(message);
  }
  function load() {
    if (closed || doc.isClosed) return;
    if (!panel.visible) {
      refreshWhenVisible = true;
      return;
    }
    refreshWhenVisible = false;
    valid = false;
    const text = doc.getText();
    if (refs[0]?.version !== doc.version) refs = scan(text);
    const name = basename(doc.fileName);
    const filename = /^[\p{L}\p{N}_ .()-]+\.xml$/iu.test(name) ? name : 'Local XML';
    post({ origin: 'editor', type: 'load', version: doc.version, document, text, filename, offset: doc.offsetAt(linked.selection.active) });
  }
  async function reveal(ref: SourceRef) {
    clear();
    const sequence = generation;
    let visible = window.visibleTextEditors.find(e => e === linked) ?? window.visibleTextEditors.find(e => e.document === doc);
    if (!visible) {
      try {
        visible = await window.showTextDocument(doc, { viewColumn: editor!.viewColumn ?? vscode.ViewColumn.One, preserveFocus: true, preview: false });
      } catch { return; }
    }
    if (closed || !valid || sequence !== generation || doc.version !== ref.version || visible.document !== doc) return;
    linked = visible;
    const range = new vscode.Range(doc.positionAt(ref.start), doc.positionAt(ref.openEnd));
    visible.setDecorations(decoration, [range]);
    visible.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
  }
  const subscriptions = [
    panel.onDidChangeViewState(() => {
      if (ready && panel.visible && refreshWhenVisible) load();
    }),
    panel.webview.onDidReceiveMessage((data: unknown) => {
      if (closed || !fromPreview(data, document, doc.version, refs.length)) return;
      if (data.type === 'ready') {
        ready = true;
        load();
      } else if (data.type === 'status') {
        valid = data.valid && refs[0]?.version === doc.version;
        if (!valid) clear();
      } else if (data.type === 'clear') clear();
      else if (valid && refs[data.id]) void reveal(refs[data.id]!);
    }),
    window.onDidChangeTextEditorSelection(event => {
      if (event.textEditor.document !== doc || closed) return;
      linked = event.textEditor;
      clear();
      if (!panel.visible) {
        refreshWhenVisible = true;
        return;
      }
      if (refs[0]?.version === doc.version) post({ origin: 'editor', document, version: doc.version, type: 'select', offset: doc.offsetAt(linked.selection.active) });
    }),
    workspace.onDidChangeTextDocument(event => {
      if (event.document !== doc || !event.contentChanges.length) return;
      clearTimeout(timer);
      clear();
      refs = [];
      valid = false;
      post({ origin: 'editor', type: 'pending', document, version: doc.version });
      timer = setTimeout(load, 300);
    }),
    workspace.onDidCloseTextDocument(document => { if (document === doc) panel.dispose(); }),
  ];
  panel.onDidDispose(() => {
    closed = true;
    clearTimeout(timer);
    clear();
    panels.delete(key);
    for (const listener of subscriptions) listener.dispose();
    decoration.dispose();
  });
  panel.webview.html = template();
}

export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(vscode.commands.registerCommand(command, openPreview), {
    dispose: () => { for (const panel of panels.values()) panel.dispose(); },
  });
}
