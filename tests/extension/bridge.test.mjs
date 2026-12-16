import { test } from 'node:test';
import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { JSDOM, VirtualConsole } from 'jsdom';

function event() {
  const listeners = new Set();
  return {
    subscribe(fn) { listeners.add(fn); return { dispose: () => listeners.delete(fn) }; },
    emit(data) { for (const fn of listeners) fn(data); },
    listeners,
  };
}

function makeEditor(name, text) {
  return {
    document: {
      uri: { scheme: 'file', toString: () => name }, languageId: 'xml', fileName: name, version: 1,
      text, getText() { return this.text; }, offsetAt: offset => offset, positionAt: offset => offset,
    },
    selection: { active: 0 }, viewColumn: 1, jumps: [],
    setDecorations(type, ranges) { this.ranges = ranges; },
    revealRange(range) { this.jumps.push(range); },
  };
}

test('compiled host with simulated VS Code editors and real bundled preview', async () => {
  const text = readFileSync(new URL('../fixtures/reference-only.xml', import.meta.url), 'utf8');
  const a = makeEditor('a.xml', text);
  const b = makeEditor('b.xml', text.replaceAll('QR_NAMES', 'QR_OTHER'));
  const selection = event();
  const changes = event();
  const close = event();
  const panels = [];
  const errors = [];
  const messages = [];
  let open;
  const api = {
    ViewColumn: { Beside: -2 }, TextEditorRevealType: { InCenterIfOutsideViewport: 2 },
    ThemeColor: class {}, Range: class { constructor(start, end) { this.start = start; this.end = end; } },
    env: {}, commands: { registerCommand(id, fn) { assert.equal(id, 'bodsExplorer.openPreviewToSide'); open = fn; return { dispose() {} }; } },
    workspace: { isTrusted: true, onDidChangeTextDocument: changes.subscribe, onDidCloseTextDocument: close.subscribe },
    window: {
      activeTextEditor: a, visibleTextEditors: [a, b], onDidChangeTextEditorSelection: selection.subscribe,
      createTextEditorDecorationType: () => ({ dispose() {} }),
      showErrorMessage: message => errors.push(message),
      createWebviewPanel(type, title, options, settings) {
        assert.deepEqual(options, { viewColumn: -2, preserveFocus: true });
        assert.deepEqual(settings.localResourceRoots, []);
        const incoming = event();
        const dispose = event();
        let win;
        const panel = {
          visible: true, onDidChangeViewState: event().subscribe,
          get doc() { return win.document; }, reveal(column, preserve) { assert.ok(preserve); },
          onDidDispose: dispose.subscribe, dispose() { dispose.emit(); win.close(); },
          incoming,
          webview: {
            onDidReceiveMessage: incoming.subscribe,
            postMessage(data) { win.dispatchEvent(new win.MessageEvent('message', { data })); },
            set html(html) {
              assert.match(html, /default-src 'none'/);
              assert.doesNotMatch(html, /<script[^>]+src=|unsafe-eval|Save As XML|Edit Mapping|JB_CATALOG|Open XML/);
              const console = new VirtualConsole();
              console.on('jsdomError', e => errors.push(e.message));
              console.on('error', e => errors.push(String(e)));
              const dom = new JSDOM(html, { runScripts: 'dangerously', virtualConsole: console,
                beforeParse(browser) {
                  browser.TextEncoder = TextEncoder;
                  browser.TextDecoder = TextDecoder;
                  browser.document.addEventListener('DOMContentLoaded', () => {
                    browser.document.body.className = panels.length === 1 ? 'vscode-dark' : 'vscode-light';
                  });
                  Object.defineProperty(browser, 'innerWidth', { value: panels.length === 1 ? 510 : 1200 });
                  browser.acquireVsCodeApi = () => ({ postMessage: data => {
                    messages.push(data);
                    queueMicrotask(() => incoming.emit(data));
                  } });
                },
              });
              win = dom.window;
            },
          },
        };
        panels.push(panel);
        return panel;
      },
    },
  };
  const subscriptions = [];
  const require = createRequire(import.meta.url);
  const originalLoad = Module._load;
  try {
    Module._load = function (name, ...args) {
      return name === 'vscode' ? api : originalLoad.call(this, name, ...args);
    };
    require(resolve(process.env.BODS_EXTENSION_PATH || 'extension', 'out/extension.cjs')).activate({ subscriptions });
  } finally { Module._load = originalLoad; }
  async function until(predicate) {
    for (let i = 0; i < 100; i++) {
      assert.deepEqual(errors, []);
      if (predicate()) return;
      await delay(20);
    }
    assert.fail('Timed out waiting for ' + predicate.toString());
  }
  function cursor(editor, at) {
    editor.selection.active = editor.document.text.indexOf(at);
    assert.ok(editor.selection.active >= 0);
    selection.emit({ textEditor: editor });
  }
  function edit(editor, updated) {
    editor.document.text = updated;
    editor.document.version++;
    editor.selection.active = 0;
    changes.emit({ document: editor.document, contentChanges: [{}] });
  }
  try {
    const other = makeEditor('other.xml', '<ordinary/>');
    api.window.activeTextEditor = other;
    open();
    assert.match(errors.pop(), /DataIntegratorExport/);
    api.window.activeTextEditor = a;
    open();
    open();
    assert.equal(panels.length, 1);
    const { doc } = panels[0];
    const button = name => [...doc.querySelectorAll('button')].find(b => b.textContent.trim() === name);
    const heading = () => doc.querySelector('main h2')?.textContent;
    await until(() => heading() === 'JB_CATALOG');
    assert.equal(doc.querySelector('input[type=file],textarea'), null);
    cursor(a, '<DICallStep');
    await until(() => doc.querySelector('.canvas-node[aria-pressed=true]'));
    cursor(a, '<DIDatabaseTableSource');
    await until(() => heading() === 'DF_CATALOG' && doc.querySelector('.canvas-node[aria-pressed=true] strong')?.textContent === 'ITEMS');
    cursor(a, '<DIQuery');
    await until(() => doc.querySelector('.canvas-node[aria-pressed=true] strong')?.textContent === 'QR_NAMES');
    const initialZoom = doc.querySelector('.zoom-value').textContent;
    doc.querySelector('[aria-label="Zoom in"]').click();
    await until(() => doc.querySelector('.zoom-value').textContent !== initialZoom);
    const zoom = doc.querySelector('.zoom-value').textContent;
    assert.equal(a.jumps.length, 0);
    const node = [...doc.querySelectorAll('.canvas-node')].find(n => n.textContent.includes('LISTING'));
    node.click();
    await until(() => a.ranges[0]?.start === text.indexOf('<DIDatabaseTableTarget'));
    assert.equal(a.selection.active, text.indexOf('<DIQuery'));
    cursor(a, 'name="CLEAN_NAME"');
    await until(() => heading() === 'QR_NAMES' && doc.querySelector('.expression')?.textContent === 'rtrim_blanks(ITEM.SHORT_NAME)');
    button('DISPLAY_NAME').click();
    await until(() => a.ranges[0]?.start === text.indexOf('<DIExpression') && doc.querySelector('.expression')?.textContent === 'ITEM.SHORT_NAME');
    button('Reveal UI mapping').click();
    await until(() => a.ranges[0]?.start === text.indexOf('<DIAttribute name='));
    cursor(a, '<DIWhere>');
    await until(() => doc.querySelector('.expression')?.textContent.includes('<>'));
    button('ORDER BY').click();
    await until(() => a.ranges[0]?.start === text.indexOf('<DIOrderBys>'));
    cursor(a, '<DIDatabaseTableTarget');
    await until(() => heading() === 'DF_CATALOG' && doc.querySelector('.zoom-value')?.textContent === zoom);
    cursor(a, '<DIColumn name="FULL_NAME"');
    await until(() => heading() === 'ITEMS' && doc.querySelector('main tr[data-selected]')?.textContent.includes('FULL_NAME'));
    button('SHORT_NAME').click();
    await until(() => a.ranges[0]?.start === text.indexOf('<DIColumn'));
    doc.querySelector('input[type=checkbox]').click();
    cursor(a, '<DIJob');
    await delay(50);
    assert.equal(heading(), 'ITEMS');
    button('Reveal in XML').click();
    await until(() => a.ranges[0]?.start === text.indexOf('<DIColumn'));
    const stale = messages.filter(m => m.type === 'reveal').at(-1);
    api.window.activeTextEditor = b;
    open();
    await until(() => panels[1].doc.querySelector('main h2'));
    cursor(b, '<DIExpression');
    await until(() => panels[1].doc.querySelector('main h2').textContent === 'QR_OTHER');
    panels[1].incoming.emit(stale);
    assert.equal(b.jumps.length, 0);
    const jumps = a.jumps.length;
    edit(a, '<broken>');
    panels[0].incoming.emit(stale);
    await until(() => doc.querySelector('.sync-status')?.textContent.includes('Invalid XML'));
    assert.equal(heading(), 'ITEMS');
    assert.equal(button('Reveal in XML').disabled, true);
    edit(a, text);
    const updated = text.replace('<DIJob', '\r\n\r\n<DIJob').replaceAll('ITEM.SHORT_NAME', 'ITEM.FULL_NAME');
    edit(a, updated);
    await until(() => !doc.querySelector('.sync-status') && heading() === 'ITEMS');
    panels[0].incoming.emit(stale);
    assert.equal(a.jumps.length, jumps);
    button('Reveal in XML').click();
    await until(() => a.ranges[0]?.start === updated.indexOf('<DIColumn'));
    doc.querySelector('input[type=checkbox]').click();
    cursor(a, '<DIDatabaseTableTarget');
    cursor(a, '<DIExpression');
    await until(() => doc.querySelector('.expression')?.textContent === 'ITEM.FULL_NAME');

    const extended = readFileSync(new URL('../fixtures/extended-viewer.xml', import.meta.url), 'utf8');
    edit(a, extended);
    await until(() => heading() === 'JB_EXTENDED');
    cursor(a, 'UPDATE LAB.SCRIPT_REVIEW');
    await until(() => doc.querySelector('.canvas-node[aria-pressed=true] strong')?.textContent === 'Else task');
    const canvas = name => [...doc.querySelectorAll('.canvas-node')].find(node => node.querySelector('strong')?.textContent === name);
    const doubleClick = node => node.dispatchEvent(new doc.defaultView.MouseEvent('dblclick', { bubbles: true }));
    const scriptStart = extended.lastIndexOf('<DIScript>', extended.indexOf('UPDATE LAB.SCRIPT_REVIEW'));
    canvas('Else task').click();
    await until(() => a.ranges[0]?.start === scriptStart && doc.querySelector('.inspector-panel .script-code'));
    doubleClick(canvas('Else task'));
    await until(() => heading() === 'Else task' && doc.querySelector('main .script-code'));
    const scriptLines = [
      '$count = 3;',
      String.raw`  sql('DS_SYNTHETIC', 'UPDATE LAB.SCRIPT_REVIEW SET STATUS = \'DONE\'');`,
      '',
      "  print('A&B <script>globalThis.scriptSourceExecuted = true;</script>');",
      '  raise_exception($count);',
    ];
    assert.deepEqual([...doc.querySelectorAll('main .script-line code')].map(line => line.textContent), scriptLines);
    assert.equal(doc.querySelector('main .script-code script'), null);
    assert.equal(doc.defaultView.scriptSourceExecuted, undefined);
    let copied;
    Object.defineProperty(doc.defaultView.navigator, 'clipboard', { value: { async writeText(text) { copied = text; } } });
    doc.querySelector('main .script-code').closest('.extended-inspector').querySelector('button').click();
    await until(() => copied === scriptLines.join('\r\n'));
    cursor(a, '<DIScriptFunction');
    await until(() => heading() === 'FN_EXTENDED' && doc.querySelector('main .script-line code')?.textContent === 'return $arg;');
    cursor(a, '<DITransformCall name="Merge"');
    await until(() => heading() === 'DF_EXTENDED' && canvas('MERGED')?.getAttribute('aria-pressed') === 'true');
    doubleClick(canvas('MERGED'));
    await until(() => heading() === 'MERGED' && doc.querySelector('main').textContent.includes('Derived from matching input schemas'));
    assert.equal(a.ranges[0]?.start, extended.indexOf('<DITransformCall name="Merge"'));
    assert.match(doc.querySelector('main').textContent, /LEFT · resolved.*RIGHT · resolved/);
    cursor(a, '<DITransformCall name="Pivot"');
    await until(() => heading() === 'DF_EXTENDED' && canvas('Pivot')?.getAttribute('aria-pressed') === 'true');
    doubleClick(canvas('Pivot'));
    await until(() => heading() === 'Pivot' && doc.querySelector('main').textContent.includes('Pivot configuration'));

    const transforms = readFileSync(new URL('../fixtures/sql-case-viewer.xml', import.meta.url), 'utf8');
    edit(a, transforms);
    await until(() => heading() === 'DF_SQL_MERGE' && doc.querySelectorAll('main [data-annotation]').length === 1);
    cursor(a, 'Keep all five inputs');
    await until(() => doc.querySelector('[data-annotation][aria-pressed=true]') && doc.querySelector('.inspector-panel .annotation-text'));
    const note = doc.querySelector('main [data-annotation]');
    note.click();
    await until(() => a.ranges[0]?.start === transforms.indexOf('<DIAnnotation name="Review note"'));
    assert.equal(doc.querySelector('.inspector-panel .annotation-text').textContent, 'Review & confirm.\r\n  Keep all five inputs < 1 day old.');
    button('Hide annotations').click();
    await until(() => !doc.querySelector('main [data-annotation]'));

    cursor(a, 'database_type="PostgreSQL"');
    await until(() => heading() === 'SQL_ONE' && doc.querySelector('main .sql-configuration select')?.value === '1');
    button('Copy SQL').click();
    await until(() => copied === "SELECT ITEM_ID, 'N' AS FLAG\n  FROM LAB.ITEMS");
    button('Reveal SQL configuration').click();
    await until(() => a.ranges[0]?.start === transforms.indexOf('<SQLText database_type="PostgreSQL"'));
    const sqlColumn = transforms.indexOf('<DIElement name="FLAG"', transforms.indexOf('<DISchema name="ONE"'));
    a.selection.active = sqlColumn;
    selection.emit({ textEditor: a });
    await until(() => doc.querySelector('main .sql-inspector tr[data-selected]')?.textContent.includes('FLAG'));
    doc.querySelector('main .sql-inspector tr[data-selected] button').click();
    await until(() => a.ranges[0]?.start === sqlColumn);
    doc.querySelector('[aria-label="Back to parent object"]').click();
    await until(() => heading() === 'DF_SQL_MERGE' && button('Show annotations'));
    assert.equal(doc.querySelectorAll('main [data-edge]').length, 7);

    cursor(a, '<DIDataflow name="DF_CASE_ROUTING"');
    await until(() => heading() === 'DF_CASE_ROUTING' && doc.querySelectorAll('main [data-annotation]').length === 3);
    assert.deepEqual([...doc.querySelectorAll('main .edge-port-label')].map(edge => edge.textContent), ['Case_CREATE', 'Case_EXTEND', 'Case_DROPPED']);
    assert.equal(doc.querySelectorAll('main [data-output-port]').length, 3);
    cursor(a, 'name="Case_EXTEND" value=');
    await until(() => heading() === 'Case Operation' && doc.querySelector('main .case-branch[data-highlighted=true]')?.textContent.includes('EXTEND'));
    const activeBranch = doc.querySelector('main .case-branch[data-highlighted=true]');
    activeBranch.querySelector('button').click();
    await until(() => a.ranges[0]?.start === transforms.indexOf('<DISwitch label="EXTEND"'));
    assert.equal(doc.querySelector('main .case-default').parentElement.textContent, 'DROPPEDDefault');
    [...doc.querySelectorAll('main .case-inspector button')].find(item => item.textContent === 'Schema').click();
    await until(() => doc.querySelector('main .case-inspector').textContent.includes('Derived branch schema'));

    const variables = text.replace('</DIJob>', `<DIVariables><DIElement name="$FLAG" datatype="VARCHAR" size="3" paramType="GLOBAL"/></DIVariables>
      <DIAttributes><DIAttribute name="job_GV_$FLAG" value="'OLD'"/></DIAttributes></DIJob>`);
    edit(a, variables);
    await until(() => heading() === 'JB_CATALOG' && button('Variables & Parameters (1)'));
    button('Variables & Parameters (1)').click();
    await until(() => doc.querySelector('main .job-variable-value')?.textContent === 'OLD');
    button('Copy value').click();
    await until(() => copied === 'OLD');
    button('Reveal default').click();
    await until(() => a.ranges[0]?.start === variables.indexOf('<DIAttribute name="job_GV_$FLAG"'));
    button('Control Flow').click();
    await until(() => doc.querySelector('main .canvas'));
    cursor(a, '<DIElement name="$FLAG"');
    await until(() => doc.querySelector('.job-variables tr[data-selected]')?.textContent.includes('$FLAG'));
    button('$FLAG').click();
    await until(() => a.ranges[0]?.start === variables.indexOf('<DIElement name="$FLAG"'));
    edit(a, variables.replace("'OLD'", "'NEW'"));
    await until(() => doc.querySelector('main .job-variable-value')?.textContent === 'NEW');
    assert.equal(doc.querySelector('main .job-variables input, main .job-variables textarea'), null);
    close.emit(a.document);
    assert.equal(selection.listeners.size, 1);
    close.emit(b.document);
    assert.equal(selection.listeners.size + changes.listeners.size + close.listeners.size, 0);
    assert.deepEqual(errors, []);
  } finally {
    for (const subscription of subscriptions) subscription.dispose();
  }
});
