import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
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
    await waitFor(() => within('.tree-scroll').includes('DS_DEMO'));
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

    document.querySelector('.toolbar .secondary').click();
    await waitFor(() => within('main h2') === 'Open a BODS XML export');
    assert.deepEqual(attempts, []);
    assert.deepEqual(errors, []);
  } finally {
    window.close();
  }
});
