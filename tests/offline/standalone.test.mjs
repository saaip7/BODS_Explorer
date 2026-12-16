import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { JSDOM, ResourceLoader, VirtualConsole } from 'jsdom';

const dist = new URL('../../dist/', import.meta.url);
const htmlUrl = new URL('index.html', dist);

test('the single HTML bundles its assets and handles synthetic files with external loading blocked', async () => {
  assert.deepEqual(await readdir(dist), ['index.html']);
  const html = await readFile(htmlUrl, 'utf8');
  assert.doesNotMatch(html, /JB_DEMO|JB_BRANCHES|WITHHELD_PASSWORD/);
  const attempts = [];
  const forbiddenLoad = (kind) => {
    attempts.push(kind);
    throw new Error('The offline viewer attempted external loading.');
  };
  class OfflineResources extends ResourceLoader {
    fetch() { return forbiddenLoad('resource'); }
  }
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('error', () => errors.push('console'));
  virtualConsole.on('jsdomError', () => errors.push('DOM'));

  // jsdom supports classic scripts. Run the same bundled bytes as a classic script
  // here and leave module loading and CSP enforcement to the real-browser smoke test.
  const moduleTag = /<script type="module">([\s\S]*?)<\/script>/;
  const script = html.match(moduleTag)?.[1];
  assert.ok(script);
  const testHtml = html.replace(moduleTag, '').replace('</body>', () => `<script>${script}</script></body>`);
  const { window } = new JSDOM(testHtml, {
    url: htmlUrl.href,
    runScripts: 'dangerously',
    resources: new OfflineResources(),
    virtualConsole,
    beforeParse(browser) {
      browser.TextDecoder = TextDecoder;
      browser.TextEncoder = TextEncoder;
      Object.defineProperty(browser.crypto, 'subtle', { value: { digest: (alg, data) => webcrypto.subtle.digest(alg, Buffer.from(data)) } });
      browser.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
      browser.fetch = () => forbiddenLoad('fetch');
      browser.XMLHttpRequest = class { constructor() { forbiddenLoad('xhr'); } };
      browser.WebSocket = class { constructor() { forbiddenLoad('socket'); } };
      Object.defineProperty(browser.navigator, 'onLine', { value: false });
    },
  });
  const { document } = window;
  const within = (selector) => document.querySelector(selector)?.textContent ?? '';
  const waitFor = async (predicate) => {
    for (let attempt = 0; attempt < 50; attempt++) {
      if (predicate()) return;
      await delay(20);
    }
    assert.fail('The offline document did not update as expected.');
  };
  const row = (label, event = 'click') => {
    const item = [...document.querySelectorAll('aside .tree-name')].find((element) => element.textContent === label);
    assert.ok(item, `Expected tree row ${label}`);
    item.parentElement.dispatchEvent(new window.MouseEvent(event, { bubbles: true }));
  };
  const canvasNode = (label, event = 'dblclick') => {
    const item = [...document.querySelectorAll('.canvas-node')].find((element) => element.querySelector('strong').textContent === label);
    assert.ok(item, `Expected graph node ${label}`);
    item.dispatchEvent(new window.MouseEvent(event, { bubbles: true }));
    return item;
  };
  const button = (label, scope = document) => {
    const item = [...scope.querySelectorAll('button')].find((element) => element.textContent.trim() === label || element.getAttribute('aria-label') === label);
    assert.ok(item, `Expected button ${label}`);
    item.click();
  };
  const setInput = (name, bytes) => {
    const input = document.querySelector('input[type=file]');
    const file = new window.File([bytes], name, { type: 'application/xml' });
    file.arrayBuffer = async () => Uint8Array.from(bytes).buffer;
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    input.dispatchEvent(new window.Event('change', { bubbles: true }));
  };
  const fixture = (name) => readFile(new URL(`../fixtures/${name}`, import.meta.url));

  try {
    const policy = document.querySelector('meta[http-equiv="Content-Security-Policy"]').content;
    assert.match(policy, /default-src 'none'/);
    for (const [tag, directive] of [['script', 'script-src'], ['style', 'style-src']]) {
      const source = within(tag);
      assert.ok(source);
      const hash = createHash('sha256').update(source).digest('base64');
      assert.ok(policy.includes(`${directive} 'sha256-${hash}'`));
    }
    assert.equal(document.querySelector('[src], link[href]'), null);
    await waitFor(() => within('main h2') === 'Open a BODS XML export');
    setInput('viewer.xml', await fixture('viewer.xml'));
    await waitFor(() => within('main h2') === 'JB_OFFLINE_DEMO');
    assert.equal(document.querySelectorAll('.canvas [data-edge]').length, 4);
    canvasNode('DF_ORDERS');
    await waitFor(() => within('main h2') === 'DF_ORDERS');
    assert.equal(document.querySelectorAll('.canvas-node').length, 6);
    assert.equal(document.querySelectorAll('.canvas [data-edge]').length, 6);
    assert.match(within('.object-heading'), /6 nodes · 6 edges/);
    const firstZoom = within('.zoom-value');
    button('Zoom in');
    await waitFor(() => within('.zoom-value') !== firstZoom);
    button('Fit all');
    await waitFor(() => within('.zoom-value') === firstZoom);
    const dragNode = canvasNode('ORDERS', 'click');
    const initialPosition = dragNode.style.left;
    dragNode.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, clientX: 10, clientY: 10 }));
    dragNode.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, clientX: 60, clientY: 28 }));
    dragNode.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, clientX: 60, clientY: 28 }));
    await waitFor(() => dragNode.style.left !== initialPosition);
    assert.equal(document.querySelectorAll('.canvas [data-edge]').length, 6);
    button('Auto layout');
    await waitFor(() => dragNode.style.left === initialPosition);
    button('Fullscreen');
    await waitFor(() => document.querySelector('.canvas-full'));
    button('Exit fullscreen');
    await waitFor(() => !document.querySelector('.canvas-full'));
    canvasNode('QR_ORDERS');
    await waitFor(() => within('main h2') === 'QR_ORDERS');
    assert.match(within('.mapping-editor'), /File read-only.*datastore connection/);
    assert.ok(document.querySelector('.mapping-editor button').disabled);
    assert.match(within('[aria-label="Schema In"]'), /SRC_ORDERS/);
    assert.match(within('[aria-label="Schema Out"]'), /VARCHAR\(40\)/);
    button('CUSTOMER_NAME', document.querySelector('[aria-label="Schema Out"]'));
    await waitFor(() => within('.expression') === 'rtrim_blanks(SRC_ORDERS.CUSTOMER_NAME)');
    let copied;
    document.execCommand = () => { copied = document.querySelector('.clipboard-buffer').value; return true; };
    button('Copy expression');
    await waitFor(() => copied === 'rtrim_blanks(SRC_ORDERS.CUSTOMER_NAME)');
    button('WHERE');
    await waitFor(() => within('.expression').includes('SRC_ORDERS.ORDER_ID > 0'));
    button('GROUP BY');
    await waitFor(() => within('.logic-body').includes('Not defined in XML.'));
    button('Back to parent object');
    await waitFor(() => within('main h2') === 'DF_ORDERS');
    const search = document.querySelector('input[aria-label="Search objects and fields"]');
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(search, 'CUSTOMER_NAME');
    search.dispatchEvent(new window.Event('input', { bubbles: true }));
    await waitFor(() => within('.search-results').includes('QR_ORDERS'));
    search.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await waitFor(() => within('.expression') === 'rtrim_blanks(SRC_ORDERS.CUSTOMER_NAME)');
    row('Datastores');
    await waitFor(() => within('.working-tree-scroll').includes('DS_DEMO'));
    row('DS_DEMO', 'dblclick');
    await waitFor(() => within('main h2') === 'DS_DEMO');
    assert.match(within('main'), /Tables \(2\)/);
    assert.match(within('main'), /STAGING/);
    button('ORDERS', document.querySelector('.table-group'));
    await waitFor(() => within('main h2') === 'ORDERS');
    assert.match(within('main .field-table'), /ORDER_IDINTfalsePrimary/);
    assert.ok(!document.querySelector('#root').textContent.includes('WITHHELD'));

    setInput('malformed.xml', await fixture('malformed.xml'));
    await waitFor(() => within('[role=alert]').includes('previous file is still open'));
    assert.equal(within('main h2'), 'ORDERS');
    setInput('doctype.xml', Buffer.from('<!DOCTYPE DataIntegratorExport SYSTEM "https://example.invalid/WITHHELD"><DataIntegratorExport/>'));
    await waitFor(() => within('[role=alert]').includes('prohibited DTD'));

    setInput('calls.xml', await fixture('calls.xml'));
    await waitFor(() => within('main h2') === 'JB_BRANCHES');
    button('Expand JB_BRANCHES');
    await waitFor(() => within('aside').includes('Ambiguous definition'));
    row('Try');
    await waitFor(() => document.querySelector('button[aria-label="Expand WF_DEMO"]'));
    button('Expand WF_DEMO');
    await waitFor(() => document.querySelector('button[aria-label="Expand WF_CYCLE"]'));
    button('Expand WF_CYCLE');
    await waitFor(() => within('aside').includes('Recursive call'));
    row('Catch');
    await waitFor(() => [...document.querySelectorAll('aside .tree-name')].filter((item) => item.textContent === 'DF_DEMO').length === 3);

    setInput('trial.xml', await fixture('mapping-lab.xml'));
    await waitFor(() => within('main h2') === 'DF_MAPPING_TRIAL');
    canvasNode('QR_FIRST');
    await waitFor(() => within('main h2') === 'QR_FIRST');
    button('Edit Mapping');
    await waitFor(() => document.querySelector('.mapping-editor textarea'));
    button('OTHER_ID', document.querySelector('[aria-label="Schema In"]'));
    await waitFor(() => document.querySelector('textarea').value === 'S.OTHER_ID');
    button('Validate');
    await waitFor(() => within('.mapping-editor').includes('Static validation passed'));
    button('Back to parent object');
    await waitFor(() => within('main h2') === 'DF_MAPPING_TRIAL');
    canvasNode('QR_FIRST');
    await waitFor(() => document.querySelector('textarea')?.value === 'S.OTHER_ID');
    let confirmations = 0;
    window.confirm = () => { confirmations++; return false; };
    button('Close file');
    assert.equal(confirmations, 1);
    setInput('calls.xml', await fixture('calls.xml'));
    await waitFor(() => confirmations === 2);
    assert.equal(within('main h2'), 'QR_FIRST');
    const unload = () => window.dispatchEvent(new window.Event('beforeunload', { cancelable: true }));
    assert.equal(unload(), false);
    button('Apply');
    await waitFor(() => within('.expression') === 'S.OTHER_ID');
    button('Reset Field');
    await waitFor(() => within('.expression') === 'S.ID');
    assert.equal(unload(), true);
    const apply = async () => {
      button('Edit Mapping');
      await waitFor(() => document.querySelector('textarea'));
      button('OTHER_ID', document.querySelector('[aria-label="Schema In"]'));
      await waitFor(() => document.querySelector('textarea').value === 'S.OTHER_ID');
      button('Apply');
      await waitFor(() => within('.expression') === 'S.OTHER_ID');
    };
    await apply();
    button('Reset All Changes');
    assert.equal(within('.expression'), 'S.OTHER_ID');
    window.confirm = () => true;
    button('Reset All Changes');
    await waitFor(() => within('.expression') === 'S.ID');
    await apply();
    button('Save As XML');
    await waitFor(() => document.querySelector('dialog[open]'));
    assert.match(within('dialog'), /DF_MAPPING_TRIALQR_FIRSTIDS.IDS.OTHER_ID/);
    let download;
    let blob;
    window.URL.createObjectURL = value => { blob = value; return 'blob:synthetic'; };
    window.URL.revokeObjectURL = () => {};
    window.HTMLAnchorElement.prototype.click = function () { download = this.download; };
    button('Download XML');
    await waitFor(() => !document.querySelector('dialog'));
    assert.equal(download, 'trial_modified.xml');
    assert.equal(unload(), true);
    const contents = await new Promise(resolve => {
      const reader = new window.FileReader();
      reader.onload = () => resolve(new Uint8Array(reader.result));
      reader.readAsArrayBuffer(blob);
    });
    setInput(download, contents);
    await waitFor(() => within('main h2') === 'DF_MAPPING_TRIAL');
    canvasNode('QR_FIRST');
    await waitFor(() => within('.expression') === 'S.OTHER_ID');
    assert.equal(document.querySelector('.mapping-editor button').disabled, false);
    assert.match(within('.mapping-editor'), /Replace with a direct column/);

    setInput('catalog.xml', await fixture('reference-only.xml'));
    await waitFor(() => within('main h2') === 'JB_CATALOG');
    canvasNode('DF_CATALOG');
    await waitFor(() => within('main h2') === 'DF_CATALOG');
    canvasNode('QR_NAMES');
    await waitFor(() => within('.expression') === 'ITEM.SHORT_NAME');
    button('CLEAN_NAME');
    await waitFor(() => within('.expression') === 'rtrim_blanks(ITEM.SHORT_NAME)');
    button('Edit Mapping');
    await waitFor(() => within('.mapping-editor').includes('removes rtrim_blanks'));
    button('Cancel');
    await waitFor(() => !document.querySelector('textarea'));
    button('DISPLAY_NAME');
    await waitFor(() => within('.expression') === 'ITEM.SHORT_NAME');
    button('Edit Mapping');
    await waitFor(() => !!document.querySelector('textarea'));
    button('FULL_NAME');
    await waitFor(() => document.querySelector('textarea').value === 'ITEM.FULL_NAME');
    button('Validate');
    await waitFor(() => within('.mapping-editor').includes('Static validation passed'));
    button('Apply');
    await waitFor(() => within('.expression') === 'ITEM.FULL_NAME');
    button('Save As XML');
    await waitFor(() => document.querySelector('dialog[open]'));
    assert.match(within('dialog'), /DF_CATALOGQR_NAMESDISPLAY_NAMEITEM.SHORT_NAMEITEM.FULL_NAME/);
    button('Download XML');
    await waitFor(() => download === 'catalog_modified.xml');
    const modified = await new Promise(resolve => {
      const reader = new window.FileReader();
      reader.onload = () => resolve(new Uint8Array(reader.result));
      reader.readAsArrayBuffer(blob);
    });
    setInput(download, modified);
    await waitFor(() => within('main h2') === 'JB_CATALOG');
    canvasNode('DF_CATALOG');
    await waitFor(() => within('main h2') === 'DF_CATALOG');
    canvasNode('QR_NAMES');
    await waitFor(() => within('.expression') === 'ITEM.FULL_NAME');
    assert.equal(document.querySelector('.mapping-editor button').disabled, false);
    button('WHERE');
    await waitFor(() => within('.expression') === "ITEM.SHORT_NAME <> '  '");
    button('ORDER BY');
    await waitFor(() => within('.expression') === 'ITEM.SHORT_NAME');

    setInput('extended.xml', await fixture('extended-viewer.xml'));
    await waitFor(() => within('main h2') === 'JB_EXTENDED');
    canvasNode('Setup', 'click');
    await waitFor(() => within('.inspector-panel .script-code').includes('$next'));
    button('Zoom in');
    await waitFor(() => within('.zoom-value') !== '');
    const zoom = within('.zoom-value');
    canvasNode('Setup');
    await waitFor(() => within('main h2') === 'Setup');
    const lines = [...document.querySelectorAll('main .script-line code')].map(line => line.textContent);
    assert.deepEqual(lines, ['$count = 1;', '  $next = $count + 1;']);
    button('Copy script', document.querySelector('main'));
    await waitFor(() => within('main [role=status]').includes('Copied'));
    button('Back to parent object');
    await waitFor(() => within('main h2') === 'JB_EXTENDED' && within('.zoom-value') === zoom);
    canvasNode('Derived task');
    await waitFor(() => within('main').includes('Derived statements'));
    button('Back to parent object');
    await waitFor(() => within('main h2') === 'JB_EXTENDED');
    canvasNode('Else task');
    await waitFor(() => within('main').includes('Original script text'));
    const scriptLines = [
      '$count = 3;',
      String.raw`  sql('DS_SYNTHETIC', 'UPDATE LAB.SCRIPT_REVIEW SET STATUS = \'DONE\'');`,
      '',
      "  print('A&B <script>globalThis.scriptSourceExecuted = true;</script>');",
      '  raise_exception($count);',
    ];
    assert.deepEqual([...document.querySelectorAll('main .script-line code')].map(line => line.textContent), scriptLines);
    assert.equal(document.querySelector('main details').open, false);
    assert.equal(document.querySelector('main .script-code script'), null);
    assert.equal(window.scriptSourceExecuted, undefined);
    button('Copy script', document.querySelector('main'));
    await waitFor(() => within('main [role=status]').includes('Copied'));
    // The clipboard fallback uses a textarea, which normalizes line endings to LF.
    assert.equal(copied, scriptLines.join('\n'));
    button('Back to parent object');
    await waitFor(() => within('main h2') === 'JB_EXTENDED');
    canvasNode('DF_EXTENDED');
    await waitFor(() => within('main h2') === 'DF_EXTENDED');
    canvasNode('MERGED');
    await waitFor(() => within('main').includes('Derived from matching input schemas'));
    assert.match(within('main'), /LEFT.*RIGHT/);
    button('Back to parent object');
    await waitFor(() => within('main h2') === 'DF_EXTENDED');
    canvasNode('DIUnknownTransform');
    await waitFor(() => within('main').includes('Safe configuration'));
    assert.doesNotMatch(document.body.textContent, /WITHHELD_(?:PAYLOAD|DEFAULT|PASSWORD)_MARKER/);

    setInput('sql-case.xml', await fixture('sql-case-viewer.xml'));
    await waitFor(() => within('main h2') === 'DF_SQL_MERGE');
    assert.equal(document.querySelectorAll('main [data-annotation]').length, 1);
    assert.equal(document.querySelectorAll('main [data-edge]').length, 7);
    document.querySelector('main [data-annotation]').click();
    await waitFor(() => within('.inspector-panel .annotation-text') === 'Review & confirm.\r\n  Keep all five inputs < 1 day old.');
    button('Hide annotations');
    await waitFor(() => !document.querySelector('main [data-annotation]'));
    button('Show annotations');
    await waitFor(() => document.querySelector('main [data-annotation]'));
    canvasNode('SQL_ONE');
    await waitFor(() => within('main h2') === 'SQL_ONE' && document.querySelector('main .sql-inspector'));
    button('Copy SQL', document.querySelector('main'));
    await waitFor(() => copied === "SELECT ITEM_ID, 'Y' AS FLAG\n  FROM LAB.ITEMS\n WHERE SCORE >= 5 AND SCORE < 9;  ");
    const config = document.querySelector('main .sql-configuration select');
    config.value = '1';
    config.dispatchEvent(new window.Event('change', { bubbles: true }));
    await waitFor(() => within('main .script-code').includes("'N' AS FLAG"));
    button('Output Schema', document.querySelector('main'));
    await waitFor(() => within('main').includes('ITEM_ID') && within('main').includes('FLAG'));
    button('Properties', document.querySelector('main'));
    await waitFor(() => within('main').includes('DS_SYNTHETIC') && within('main').includes('PostgreSQL'));
    button('Back to parent object');
    await waitFor(() => within('main h2') === 'DF_SQL_MERGE');
    canvasNode('MERGED');
    await waitFor(() => within('main').includes('Derived from matching input schemas'));
    row('DF_CASE_ROUTING');
    await waitFor(() => within('main h2') === 'DF_CASE_ROUTING');
    assert.equal(document.querySelectorAll('main [data-annotation]').length, 3);
    assert.deepEqual([...document.querySelectorAll('main .edge-port-label')].map(item => item.textContent), ['Case_CREATE', 'Case_EXTEND', 'Case_DROPPED']);
    assert.equal(document.querySelectorAll('main [data-output-port]').length, 3);
    canvasNode('Case Operation');
    await waitFor(() => within('main h2') === 'Case Operation' && within('main .case-default') === 'Default');
    assert.match(within('main'), /COMPARE\.SCORE < 5/);
    assert.match(within('main'), /UI condition differs/);
    button('Schema', document.querySelector('main'));
    await waitFor(() => within('main').includes('Derived branch schema') && within('main').includes('Declared without columns'));
    button('Properties', document.querySelector('main'));
    await waitFor(() => within('main').includes('Preserve_Expression_Order'));

    setInput('variables.xml', Buffer.from(`<DataIntegratorExport><DIJob name="JB_VARIABLES">
      <DIVariables><DIElement name="$FLAG" paramType="GLOBAL" datatype="VARCHAR" size="3"/></DIVariables>
      <DIAttributes><DIAttribute name="job_GV_$FLAG" value="'OLD'"/></DIAttributes>
    </DIJob></DataIntegratorExport>`));
    await waitFor(() => within('main h2') === 'JB_VARIABLES');
    button('Variables & Parameters (1)', document.querySelector('main'));
    await waitFor(() => within('.job-variable-value') === 'OLD');
    button('Edit default', document.querySelector('main'));
    await waitFor(() => document.querySelector('.job-variable-actions input'));
    const defaultInput = document.querySelector('.job-variable-actions input');
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(defaultInput, 'NEW');
    defaultInput.dispatchEvent(new window.Event('input', { bubbles: true }));
    button('Apply', document.querySelector('main'));
    await waitFor(() => within('.job-variable-value') === 'NEW');
    button('Control Flow', document.querySelector('main'));
    await waitFor(() => document.querySelector('main .canvas'));
    button('Variables & Parameters (1)', document.querySelector('main'));
    await waitFor(() => within('.job-variable-value') === 'NEW');
    button('Save As XML');
    await waitFor(() => within('dialog[open]').includes('$FLAG'));
    button('Download XML', document.querySelector('dialog'));
    await waitFor(() => download === 'variables_modified.xml');

    const inertXml = Buffer.from(`
      <?xml-stylesheet type="text/xsl" href="https://example.invalid/WITHHELD"?>
      <DataIntegratorExport>
        <script xmlns="http://www.w3.org/1999/xhtml">globalThis.executed = true</script>
        <xi:include xmlns:xi="http://www.w3.org/2001/XInclude" href="file:///WITHHELD"/>
      </DataIntegratorExport>`.trimStart());
    setInput('inert.xml', inertXml);
    await waitFor(() => within('main').includes('No supported inspector is available'));
    assert.equal(window.executed, undefined);
    assert.equal(document.querySelector('aside script, main script, iframe'), null);

    button('Close file');
    await waitFor(() => within('main h2') === 'Open a BODS XML export');
    assert.deepEqual(attempts, []);
    assert.deepEqual(errors, []);
  } finally {
    window.close();
  }
});

test('catalog import, approval, downloads and JSON-only reopen in a fresh offline HTML session', async () => {
  const html = await readFile(htmlUrl, 'utf8');
  const moduleTag = /<script type="module">([\s\S]*?)<\/script>/;
  const script = html.match(moduleTag)?.[1];
  assert.ok(script);
  const testHtml = html.replace(moduleTag, '').replace('</body>', () => `<script>${script}</script></body>`);
  const resources = [];
  class OfflineResources extends ResourceLoader {
    fetch() { resources.push('external'); throw new Error('Unexpected external resource.'); }
  }
  const windows = [];
  function start(url) {
    const errors = [];
    const console = new VirtualConsole();
    console.on('jsdomError', error => errors.push(error.message));
    const { window } = new JSDOM(testHtml, {
      url, runScripts: 'dangerously', resources: new OfflineResources(), virtualConsole: console,
      beforeParse(browser) {
        browser.TextDecoder = TextDecoder;
        browser.TextEncoder = TextEncoder;
        browser.fetch = () => { resources.push('network'); throw new Error('Unexpected network request.'); };
        Object.defineProperty(browser.crypto, 'subtle', { value: { digest: (alg, data) => webcrypto.subtle.digest(alg, Buffer.from(data)) } });
        browser.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
        browser.HTMLDialogElement.prototype.close = function () { this.open = false; };
      },
    });
    windows.push(window);
    const { document } = window;
    const text = selector => document.querySelector(selector)?.textContent ?? '';
    const wait = async (selector, pattern) => {
      for (let i = 0; i < 150; i++) {
        if (pattern ? pattern.test(text(selector)) : document.querySelector(selector)) return;
        await delay(20);
      }
      assert.fail(`Expected ${selector} ${pattern ?? ''}. ${text('.load-error')}`);
    };
    const click = label => {
      const button = [...document.querySelectorAll('button')].find(e => e.textContent.trim() === label || e.getAttribute('aria-label') === label);
      assert.ok(button, label);
      assert.equal(button.disabled, false, label);
      button.click();
    };
    const value = (selector, next) => {
      const input = document.querySelector(selector);
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, next);
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
    };
    const select = (label, ...entries) => {
      const input = document.querySelector(`[aria-label="${label}"]`);
      const files = entries.map(([name, bytes, read = () => Uint8Array.from(bytes).buffer]) => {
        const file = new window.File([bytes], name);
        file.arrayBuffer = async () => read();
        file.text = async () => new TextDecoder().decode(bytes);
        return file;
      });
      Object.defineProperty(input, 'files', { configurable: true, value: files });
      input.dispatchEvent(new window.Event('change', { bubbles: true }));
    };
    const attest = () => document.querySelector('.catalog-attest input').click();
    const dirty = () => !window.dispatchEvent(new window.Event('beforeunload', { cancelable: true }));
    return { window, document, text, click, value, select, wait, attest, dirty, errors };
  }
  try {
    const app = start(htmlUrl.href);
    const fixture = name => readFile(new URL(`../fixtures/${name}.xml`, import.meta.url));
    const original = await fixture('reference-only');
    const split = original.toString().replace(/\s*<DITable\b[\s\S]*?<\/DITable>/g, '');
    const tables = original.toString().match(/<DITable\b[\s\S]*?<\/DITable>/g);
    const side = Buffer.from('<DataIntegratorExport>' + tables.join('') + '</DataIntegratorExport>');
    app.select('Select local XML', ['working.xml', original]);
    await app.wait('.file-link', /working.xml/);
    await app.wait('.repository-bar', /Reference checks not run/);
    await app.wait('.catalog-status', /No catalog open/);
    app.click('Manage Repository');
    await app.wait('.manage-menu');
    app.click('New Catalog');
    await app.wait('.catalog-dialog[open]');
    app.value('.catalog-dialog input:not([type=checkbox])', 'Synthetic DEV');
    app.attest();
    app.click('Create Catalog');
    await app.wait('.catalog-status', /Synthetic DEVRevision 0/);
    await delay(30);
    assert.equal(app.dirty(), true);
    let finishRead;
    const slowRead = new Promise(resolve => { finishRead = resolve; });
    app.select('Select approved XML files', ['slow.xml', original, () => slowRead]);
    await app.wait('.catalog-banner', /Reading XML/);
    app.click('Cancel Import');
    finishRead(Uint8Array.from(original).buffer);
    await app.wait('.catalog-banner', /Import cancelled/);
    assert.equal(app.document.querySelector('.catalog-dialog'), null);
    app.select('Select approved XML files', ['flow.xml', Buffer.from(split)], ['tables.xml', side]);
    await app.wait('.catalog-dialog', /tables.xml/);
    assert.equal(app.document.querySelector('.catalog-dialog .primary').disabled, true);
    app.click('Cancel');
    await app.wait('.catalog-status', /0 definitions/);
    app.select('Select approved XML files', ['flow.xml', Buffer.from(split)], ['tables.xml', side], ['broken.xml', Buffer.from('<bad')]);
    await app.wait('.catalog-dialog', /Rejected/);
    app.attest();
    app.click('Approve Selected Changes');
    await app.wait('.catalog-status', /Revision 1/);
    app.value('.repo-search input', 'DISPLAY_NAME');
    await app.wait('.catalog-results', /DISPLAY_NAME/);
    app.document.querySelector('.catalog-results button').click();
    await app.wait('.repository-object .expression', /^ITEM.SHORT_NAME$/);
    assert.equal(app.document.querySelector('.repository-object .mapping-editor'), null);
    app.click('Back to DF_CATALOG');
    await app.wait('.repository-object [data-edge]');
    assert.equal(app.document.querySelectorAll('.repository-object [data-edge]').length, 2);
    assert.equal(app.text('.file-link'), 'working.xml');
    assert.equal(app.document.querySelectorAll('.workspace-root').length, 2);
    assert.equal(app.document.querySelector('.product-modes'), null);

    let blob, filename;
    app.window.URL.createObjectURL = () => { throw new Error('Synthetic blocked download.'); };
    app.click('Save Repository');
    await app.wait('.load-error', /did not start the download/i);
    assert.doesNotMatch(app.text('.catalog-status'), /Export requested/);
    app.window.URL.createObjectURL = value => { blob = value; return 'blob:catalog-test'; };
    app.window.URL.revokeObjectURL = () => {};
    app.window.HTMLAnchorElement.prototype.click = function () { filename = this.download; };
    app.click('Save Repository');
    await app.wait('.catalog-status', /disk save unverified/);
    assert.equal(app.dirty(), true);
    const downloaded = await new Promise(resolve => {
      const reader = new app.window.FileReader();
      reader.onload = () => resolve(Buffer.from(reader.result));
      reader.readAsArrayBuffer(blob);
    });
    assert.match(filename, /^BODS_Catalog_.*_r1\.json$/);
    assert.doesNotMatch(downloaded.toString(), /<DataIntegratorExport|originalBytes|WITHHELD_PASSWORD/);
    app.click('Manage Repository');
    await app.wait('.manage-menu');
    app.click('Export Backup');
    await app.wait('.catalog-banner', /Backup download requested/);
    assert.match(filename, /_backup\.json$/);

    const moved = start(new URL('elsewhere/BODS_Explorer.html', htmlUrl).href);
    await moved.wait('.unified-grid');
    await moved.wait('.catalog-status', /No catalog open/);
    moved.select('Select catalog JSON', [filename, downloaded]);
    await moved.wait('.catalog-dialog', /Synthetic DEV/);
    moved.attest();
    moved.click('Open Approved Catalog');
    await moved.wait('.catalog-status', /Reopened snapshot/);
    assert.equal(moved.dirty(), false);
    moved.value('.repo-search input', 'DISPLAY_NAME');
    await moved.wait('.catalog-results', /DISPLAY_NAME/);
    moved.document.querySelector('.catalog-results button').click();
    await moved.wait('.repository-object .expression', /^ITEM.SHORT_NAME$/);
    moved.select('Select catalog JSON', ['invalid.json', Buffer.from('{"schemaVersion":123}')]);
    await moved.wait('.load-error', /schema version/);
    assert.match(moved.text('.catalog-status'), /Revision 1/);
    moved.window.confirm = () => true;
    moved.click('Manage Repository');
    await moved.wait('.manage-menu');
    moved.click('Clear Profile');
    await moved.wait('.catalog-status', /Revision 2.*0 definitions/);
    assert.equal(moved.document.querySelector('.repository-object'), null);
    moved.select('Select backup JSON', [filename, downloaded]);
    await moved.wait('.catalog-dialog', /Review backup merge/);
    moved.attest();
    moved.click('Approve Selected Changes');
    await moved.wait('.catalog-status', /Revision 3/);
    assert.doesNotMatch(moved.text('.catalog-status'), /· 0 definitions/);

    // Prepare context from the reopened profile before opening a working export.
    moved.click('Clear');
    await moved.wait('button[aria-label="Expand DS_EXAMPLE"]');
    moved.document.querySelector('button[aria-label="Expand DS_EXAMPLE"]').click();
    await moved.wait('button[aria-label="Expand LAB"]');
    moved.document.querySelector('button[aria-label="Expand LAB"]').click();
    await moved.wait('.repo-tree', /ITEMS/);
    moved.click('ITEMS');
    await moved.wait('.repository-columns', /SHORT_NAME.*VARCHAR/);
    moved.click('Where Used');
    await moved.wait('.repository-object', /1 resolved occurrences across 1 definitions/);
    moved.click('Add to AI Context');
    await moved.wait('.toolbar', /Prepare AI Context \(1\)/);
    moved.click('Prepare AI Context (1)');
    await moved.wait('.context-dialog[open]');
    moved.click('Preview Context JSON');
    await moved.wait('.context-json', /"packageKind": "bods-reference-context"/);
    assert.equal(moved.document.querySelector('.context-dialog .primary').disabled, true);
    let contextDownload, contextBlob;
    moved.window.URL.createObjectURL = value => { contextBlob = value; return 'blob:reference-context'; };
    moved.window.URL.revokeObjectURL = () => {};
    moved.window.HTMLAnchorElement.prototype.click = function () { contextDownload = this.download; };
    moved.attest();
    moved.click('Download Context JSON');
    await moved.wait('.context-dialog [role="status"]', /download requested/);
    assert.match(contextDownload, /^BODS_Reference_Context_r3\.json$/);
    const contextBytes = await new Promise(resolve => {
      const reader = new moved.window.FileReader();
      reader.onload = () => resolve(Buffer.from(reader.result));
      reader.readAsArrayBuffer(contextBlob);
    });
    assert.equal(JSON.parse(contextBytes).definitions.length, 1);
    assert.doesNotMatch(contextBytes.toString(), /<DataIntegratorExport|WITHHELD_PASSWORD/);
    moved.click('Close context');
    moved.select('Select catalog JSON', [contextDownload, contextBytes]);
    await moved.wait('.load-error', /reference context package/);
    assert.match(moved.text('.catalog-status'), /Revision 3/);

    moved.select('Select local XML', ['working.xml', Buffer.from(split)]);
    await moved.wait('.repository-bar', /Synthetic DEV.*Revision 3.*check results/);
    moved.document.querySelector('.problems-drawer header button').click();
    await moved.wait('.reference-issues', /not registered/);
    moved.value('.reference-issues input', 'ITEM.SHORT_NAME');
    await moved.wait('.reference-issues li', /ITEM.SHORT_NAME/);
    moved.document.querySelector('.reference-issues li .reference-actions button').click();
    await moved.wait('.query-workspace .reference-provenance', /Synthetic DEV.*r3/);
    assert.match(moved.text('.query-workspace'), /FULL_NAME/);
    assert.equal(moved.document.querySelector('.mapping-editor button')?.disabled, true);
    moved.click('CLEAN_NAME');
    await moved.wait('.mapping-title strong', /^CLEAN_NAME$/);
    moved.click('Inspect registered definition');
    await moved.wait('.repository-object h2', /^ITEMS$/);
    moved.click('Close reference tab ITEMS');
    const queryTab = [...moved.document.querySelectorAll('.object-tab button:first-child')]
      .find(button => button.title.startsWith('Working XML') && button.textContent.includes('QR_NAMES'));
    assert.ok(queryTab);
    queryTab.click();
    await moved.wait('.working-object:not([hidden]) .mapping-title strong', /^CLEAN_NAME$/);
    moved.document.querySelector('.problems-drawer header button').click();
    await moved.wait('.reference-issues input');
    moved.value('.reference-issues input', 'LISTING');
    await moved.wait('.reference-issues', /not registered.*LISTING/);
    moved.click('Import approved metadata');
    const prerequisites = Buffer.from('<DataIntegratorExport><DIDatabaseDatastore name="DS_EXAMPLE"/><DITable name="LISTING" owner="LAB" datastore="DS_EXAMPLE"><DIColumn name="DISPLAY_NAME" datatype="VARCHAR" size="40"/></DITable></DataIntegratorExport>');
    moved.select('Select approved XML files', ['approved-prerequisites.xml', prerequisites]);
    await moved.wait('.catalog-dialog', /approved-prerequisites/);
    moved.attest();
    moved.click('Approve Selected Changes');
    await moved.wait('.catalog-status', /Revision 4/);
    await moved.wait('.repository-bar', /Synthetic DEV.*Revision 4.*check results/);
    moved.value('.reference-issues input', 'LISTING');
    await moved.wait('.reference-issues li', /matched.*LISTING/);
    moved.click('Open reference record');
    await moved.wait('.repository-object h2', /LISTING/);
    const workingQuery = [...moved.document.querySelectorAll('.object-tab button:first-child')]
      .find(button => button.title.startsWith('Working XML') && button.textContent.includes('QR_NAMES'));
    assert.ok(workingQuery);
    workingQuery.click();
    await moved.wait('.working-object:not([hidden]) .query-workspace .reference-provenance', /r4/);
    assert.equal(moved.text('.working-object .mapping-title strong'), 'CLEAN_NAME');
    moved.select('Select local XML', ['another.xml', await fixture('calls')]);
    await moved.wait('.file-link', /^another.xml$/);
    await moved.wait('.repository-bar', /Synthetic DEV.*Revision 4.*check results/);
    assert.equal(moved.text('.file-link'), 'another.xml');
    moved.click('Save Repository');
    await moved.wait('.catalog-status', /Export requested for revision 4/);
    const updated = await new Promise(resolve => {
      const reader = new moved.window.FileReader();
      reader.onload = () => resolve(Buffer.from(reader.result));
      reader.readAsArrayBuffer(contextBlob);
    });
    assert.equal(JSON.parse(updated).revision, 4);
    const reopened = start(new URL('next-session/BODS_Explorer.html', htmlUrl).href);
    await reopened.wait('.unified-grid');
    reopened.select('Select catalog JSON', [contextDownload, updated]);
    await reopened.wait('.catalog-dialog', /Revision 4/);
    reopened.attest();
    reopened.click('Open Approved Catalog');
    await reopened.wait('.catalog-status', /Revision 4.*Reopened snapshot/);
    assert.deepEqual(reopened.errors, []);
    assert.deepEqual(app.errors, []);
    assert.deepEqual(moved.errors, []);
    assert.deepEqual(resources, []);
  } finally {
    for (const window of windows) window.close();
  }
});
