import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';

const defaultEdge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const dist = new URL('../../dist/', import.meta.url);
const htmlUrl = new URL('index.html', dist);
const fixture = (name) => fileURLToPath(new URL(`../fixtures/${name}.xml`, import.meta.url));

// Chromium's debugging pipe avoids starting a localhost listener.
function debuggingPipe(browser, onEvent) {
  const pending = new Map();
  let ordinal = 0;
  let buffer = '';
  const input = browser.stdio[3];
  const output = browser.stdio[4];
  const closed = () => {
    for (const { method, reject } of pending.values()) reject(new Error(`The browser debugging pipe closed during ${method}.`));
  };
  browser.on('error', closed);
  browser.on('exit', closed);
  input.on('error', closed);
  output.setEncoding('utf8');
  output.on('data', (chunk) => {
    buffer += chunk;
    const messages = buffer.split('\0');
    buffer = messages.pop();
    for (const message of messages) {
      const event = JSON.parse(message);
      if (!event.id) {
        onEvent(event);
        continue;
      }
      const waiting = pending.get(event.id);
      if (event.error) waiting?.reject(new Error(event.error.message));
      else waiting?.resolve(event.result);
    }
  });
  return async (method, params = {}, sessionId) => {
    const id = ++ordinal;
    let timer;
    try {
      return await new Promise((resolveReply, reject) => {
        pending.set(id, { method, resolve: resolveReply, reject });
        timer = setTimeout(() => reject(new Error(`Browser command timed out: ${method}`)), 15_000);
        input.write(JSON.stringify({ id, method, params, sessionId }) + '\0');
      });
    } finally {
      clearTimeout(timer);
      pending.delete(id);
    }
  };
}

test('standalone HTML, repository development workflow and XML editing work offline in Chromium', { timeout: 120_000 }, async (t) => {
  assert.deepEqual(await readdir(dist), ['index.html']);
  const html = await readFile(htmlUrl, 'utf8');
  assert.match(html, /Content-Security-Policy/);
  assert.doesNotMatch(html, /<(?:script|link)\b[^>]*(?:src|href)=/i);
  assert.doesNotMatch(html, /JB_DEMO|JB_BRANCHES|WITHHELD_PASSWORD/);

  const profileDirectory = fileURLToPath(new URL('.profile/', import.meta.url));
  await mkdir(profileDirectory, { recursive: true });
  const profilePrefix = join(profileDirectory, 'browser-');
  const profile = await mkdtemp(profilePrefix);
  const browser = spawn(process.env.BODS_BROWSER_PATH || defaultEdge, [
    '--headless=new', '--disable-gpu', '--disable-background-networking', '--no-first-run',
    '--remote-debugging-pipe', `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: ['ignore', 'ignore', process.env.BODS_BROWSER_DEBUG ? 'inherit' : 'ignore', 'pipe', 'pipe'], windowsHide: true });
  const exited = once(browser, 'close').catch(() => {});
  const requests = [];
  const failures = [];
  let fileChooserOpened = false;
  const send = debuggingPipe(browser, ({ method, params }) => {
    if (method === 'Network.requestWillBeSent') requests.push(params.request.url);
    if (method === 'Page.fileChooserOpened') fileChooserOpened = true;
    if (method === 'Runtime.exceptionThrown' ||
        (method === 'Log.entryAdded' && params.entry.level === 'error') ||
        (method === 'Runtime.consoleAPICalled' && params.type === 'error')) failures.push(method);
  });

  try {
    const { product } = await send('Browser.getVersion');
    const { targetInfos } = await send('Target.getTargets');
    const { targetId } = targetInfos.find(({ type }) => type === 'page');
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const page = (method, params) => send(method, params, sessionId);
    const evaluate = async (expression) => {
      const result = await page('Runtime.evaluate', { expression, returnByValue: true, userGesture: true, awaitPromise: true });
      assert.equal(result.exceptionDetails, undefined);
      return result.result.value;
    };
    const waitFor = async (expression) => {
      for (let attempt = 0; attempt < 70; attempt++) {
        if (await evaluate(expression)) return;
        await delay(50);
      }
      assert.fail(`Browser assertion timed out: ${expression}`);
    };
    const clickRow = (label, event = 'click') => evaluate(`[...document.querySelectorAll('aside .tree-name')].find((item) => item.textContent === ${JSON.stringify(label)})?.parentElement.dispatchEvent(new MouseEvent(${JSON.stringify(event)}, { bubbles: true }))`);
    const clickNode = (label) => evaluate(`[...document.querySelectorAll('.canvas-node')].find((item) => item.querySelector('strong').textContent === ${JSON.stringify(label)})?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
    const clickButton = (label) => evaluate(`[...document.querySelectorAll('button')].find((item) => item.textContent.trim() === ${JSON.stringify(label)} || item.getAttribute('aria-label') === ${JSON.stringify(label)})?.click()`);
    const capture = async (name) => {
      const { data } = await page('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(profileDirectory, name), Buffer.from(data, 'base64'));
    };
    const setInput = async (files, selector = 'input[type=file]') => {
      const { root } = await page('DOM.getDocument');
      const { nodeId } = await page('DOM.querySelector', { nodeId: root.nodeId, selector });
      await page('DOM.setFileInputFiles', { nodeId, files });
    };

    await page('Runtime.enable');
    await page('Log.enable');
    await page('Network.enable');
    await page('Page.enable');
    await page('Page.setInterceptFileChooserDialog', { enabled: true });
    await page('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    const navigation = await page('Page.navigate', { url: htmlUrl.href });
    assert.equal(navigation.errorText, undefined);
    await waitFor('document.querySelector("h1")?.textContent === "BODS Explorer" && !navigator.onLine');
    await evaluate('document.querySelector(".toolbar .primary").click()');
    for (let attempt = 0; attempt < 20 && !fileChooserOpened; attempt++) await delay(50);
    assert.ok(fileChooserOpened, 'Open XML triggers the browser file chooser');

    await page('Emulation.setDeviceMetricsOverride', { width: 1440, height: 920, deviceScaleFactor: 1, mobile: false });
    await setInput([fixture('mapping-lab')]);
    await waitFor('document.querySelector("main h2")?.textContent === "DF_MAPPING_TRIAL"');
    await clickNode('QR_FIRST');
    await waitFor('document.querySelector(".mapping-editor button")?.disabled === false');
    await clickButton('Edit Mapping');
    await waitFor('!!document.querySelector("textarea")');
    await clickButton('OTHER_ID');
    await waitFor('document.querySelector("textarea").value === "S.OTHER_ID"');
    await clickButton('Validate');
    await waitFor('document.querySelector(".mapping-editor").innerText.includes("Static validation passed")');
    await clickButton('Apply');
    await waitFor('document.querySelector(".expression").textContent === "S.OTHER_ID"');
    await clickButton('Save As XML');
    await waitFor('!!document.querySelector("dialog[open]")');
    assert.match(await evaluate('document.querySelector("dialog").innerText'), /QR_FIRST/);
    await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: profile });
    await clickButton('Download XML');
    const downloaded = join(profile, 'mapping-lab_modified.xml');
    for (let i = 0; i < 100 && !(await readdir(profile)).includes('mapping-lab_modified.xml'); i++) await delay(50);
    await setInput([downloaded]);
    await waitFor('document.querySelector(".file-link")?.textContent === "mapping-lab_modified.xml"');
    await clickNode('QR_FIRST');
    await waitFor('document.querySelector(".expression")?.textContent === "S.OTHER_ID"');
    assert.equal(await evaluate('document.querySelector(".mapping-editor button").disabled'), false);
    await clickButton('Edit Mapping');
    await waitFor('!!document.querySelector("textarea")');
    await evaluate('document.querySelector(\'[aria-label="Schema In"] .field-select\').click()');
    await waitFor('document.querySelector("textarea").value === "S.ID"');
    await clickButton('Apply');
    await waitFor('document.querySelector(".expression").textContent === "S.ID"');
    await clickButton('Reset Field');
    await waitFor('document.querySelector(".expression").textContent === "S.OTHER_ID"');

    await setInput([fixture('viewer')]);
    await waitFor('document.querySelector("main h2")?.textContent === "JB_OFFLINE_DEMO"');
    await clickNode('DF_ORDERS');
    await waitFor('document.querySelector("main h2")?.textContent === "DF_ORDERS"');
    await waitFor('document.querySelectorAll(".canvas-node").length === 6 && document.querySelectorAll(".canvas [data-edge]").length === 6');
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".viewer-grid")).display'), 'grid');
    assert.ok(await evaluate('document.querySelector(".canvas-surface").getBoundingClientRect().height > 430'));
    await capture('viewer-dataflow.png');
    await clickNode('QR_ORDERS');
    await waitFor('document.querySelector("main h2")?.textContent === "QR_ORDERS"');
    await evaluate('[...document.querySelectorAll(".field-select")].find((item) => item.textContent === "CUSTOMER_NAME").click()');
    await waitFor('document.querySelector(".expression")?.textContent === "rtrim_blanks(SRC_ORDERS.CUSTOMER_NAME)"');
    await capture('viewer-query.png');
    await clickButton('WHERE');
    await waitFor('document.querySelector(".expression")?.textContent.includes("SRC_ORDERS.ORDER_ID > 0")');
    await clickRow('Datastores');
    await waitFor('document.querySelector(".working-tree-scroll").textContent.includes("DS_DEMO")');
    await clickRow('DS_DEMO', 'dblclick');
    await waitFor('document.querySelector("main h2")?.textContent === "DS_DEMO"');
    assert.ok(await evaluate('document.querySelector("main").textContent.includes("Tables (2)")'));
    await clickButton('ORDERS');
    await waitFor('document.querySelector("main h2")?.textContent === "ORDERS"');
    assert.ok(await evaluate('document.querySelector("main .field-table").textContent.includes("ORDER_IDINTfalsePrimary")'));
    assert.equal(await evaluate('/WITHHELD|https:\\/\\//.test(document.body.innerText)'), false);
    assert.equal(await evaluate('document.querySelector("main script, aside script, iframe, img") === null'), true);

    await setInput([fixture('malformed')]);
    await waitFor('document.querySelector("[role=alert]")?.textContent.includes("malformed XML")');
    await waitFor('document.querySelector("[role=alert]")?.textContent.includes("previous file is still open")');
    assert.equal(await evaluate('document.querySelector("main h2")?.textContent'), 'ORDERS');

    await setInput([fixture('calls')]);
    await waitFor('document.querySelector("main h2")?.textContent === "JB_BRANCHES"');
    await clickButton('Expand JB_BRANCHES');
    await waitFor('document.querySelector("aside").textContent.includes("Ambiguous definition")');
    await clickRow('Try');
    await waitFor('document.querySelector("[aria-label=\"Expand WF_DEMO\"]")');
    await clickButton('Expand WF_DEMO');
    await waitFor('document.querySelector("[aria-label=\"Expand WF_CYCLE\"]")');
    await clickButton('Expand WF_CYCLE');
    await waitFor('document.querySelector("aside").textContent.includes("Recursive call")');
    await clickRow('Catch');
    await waitFor('[...document.querySelectorAll("aside .tree-name")].filter((item) => item.textContent === "DF_DEMO").length === 3');
    await clickRow('Try');
    await waitFor('!document.querySelector("aside").textContent.includes("Recursive call")');

    await evaluate(`(() => {
      const input = document.querySelector('input[type=file]');
      const selected = new DataTransfer();
      const xml = '<?xml-stylesheet type="text/xsl" href="https://example.invalid/WITHHELD_PI"?>'
        + '<DataIntegratorExport><script xmlns="http://www.w3.org/1999/xhtml">globalThis.executed = true</script>'
        + '<xi:include xmlns:xi="http://www.w3.org/2001/XInclude" href="file:///WITHHELD_FILE"/></DataIntegratorExport>';
      selected.items.add(new File([xml], 'inert.xml', { type: 'application/xml' }));
      input.files = selected.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await waitFor('document.querySelector("main")?.textContent.includes("No supported inspector is available")');
    assert.equal(await evaluate('globalThis.executed === undefined'), true);
    assert.equal(await evaluate('!document.body.innerText.includes("WITHHELD")'), true);

    await clickButton('Close file');
    await waitFor('document.querySelector("main h2")?.textContent === "Open a BODS XML export"');
    assert.equal(await evaluate('localStorage.length + sessionStorage.length'), 0);
    assert.deepEqual(await evaluate('indexedDB.databases()'), []);
    await page('Page.reload');
    await waitFor('document.querySelector("main h2")?.textContent === "Open a BODS XML export"');

    await clickButton('Manage Repository');
    await waitFor('!!document.querySelector(".manage-menu")');
    await clickButton('New Catalog');
    const setValue = (selector, value) => evaluate(`(() => {
      const input = document.querySelector(${JSON.stringify(selector)});
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)});
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await waitFor('!!document.querySelector(".catalog-dialog[open]")');
    await setValue('.catalog-dialog input:not([type=checkbox])', 'Synthetic DEV');
    await evaluate('document.querySelector(".catalog-attest input").click()');
    await clickButton('Create Catalog');
    await waitFor('document.querySelector(".catalog-status").textContent.includes("Synthetic DEV")');
    await setInput([fixture('reference-only'), fixture('calls')], '[aria-label="Select approved XML files"]');
    await waitFor('document.querySelector(".catalog-dialog")?.textContent.includes("calls.xml")');
    await evaluate('document.querySelector(".catalog-attest input").click()');
    await clickButton('Approve Selected Changes');
    await waitFor('document.querySelector(".catalog-status").textContent.includes("Revision 1")');
    await setValue('.repo-search input', 'DF_CATALOG');
    await evaluate('[...document.querySelectorAll(".catalog-results button")].find(button => button.querySelector("strong")?.textContent === "DF_CATALOG").click()');
    await waitFor('document.querySelectorAll(".repository-object .canvas [data-edge]").length === 2');
    assert.equal(await evaluate('window.isSecureContext && !!crypto.subtle'), true);
    await clickButton('Save Repository');
    const downloadedCatalog = async () => (await readdir(profile)).find(name => /^BODS_Catalog_.*_r1\.json$/.test(name));
    for (let i = 0; i < 100 && !await downloadedCatalog(); i++) await delay(100);
    const filename = await downloadedCatalog();
    assert.ok(filename, 'Actual catalog Blob download completed');
    const catalogFile = join(profile, filename);
    const contents = await readFile(catalogFile, 'utf8');
    assert.doesNotMatch(contents, /<DataIntegratorExport|WITHHELD_PASSWORD/);
    const newHtml = join(profile, 'BODS_Explorer.html');
    await writeFile(newHtml, html);
    const relocated = pathToFileURL(newHtml).href;
    // A fresh page has no in-memory profile. The source XML stays unopened there.
    const fresh = await send('Target.createTarget', { url: 'about:blank' });
    const freshSession = await send('Target.attachToTarget', { targetId: fresh.targetId, flatten: true });
    const newPage = (method, params) => send(method, params, freshSession.sessionId);
    await newPage('Network.enable');
    await newPage('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    await newPage('Page.navigate', { url: relocated });
    const freshEval = async expression => (await newPage('Runtime.evaluate', { expression, returnByValue: true, userGesture: true })).result.value;
    const freshWait = async expression => {
      for (let i = 0; i < 100; i++) { if (await freshEval(expression)) return; await delay(50); }
      assert.fail(`Relocated offline HTML did not satisfy ${expression}`);
    };
    await freshWait('!!document.querySelector(".unified-grid") && !navigator.onLine');
    await freshWait('document.querySelector(".catalog-status").textContent.includes("No catalog open")');
    const { root } = await newPage('DOM.getDocument');
    const { nodeId } = await newPage('DOM.querySelector', { nodeId: root.nodeId, selector: '[aria-label="Select catalog JSON"]' });
    await newPage('DOM.setFileInputFiles', { nodeId, files: [catalogFile] });
    await freshWait('!!document.querySelector(".catalog-dialog[open]")');
    await freshEval('document.querySelector(".catalog-attest input").click()');
    await freshEval('document.querySelector(".catalog-dialog .primary").click()');
    await freshWait('document.querySelector(".catalog-status").textContent.includes("Reopened snapshot")');
    await freshEval('[...document.querySelectorAll("[data-repo-row]")].find(button => button.textContent.includes("Data Flows")).click()');
    await freshWait('[...document.querySelectorAll("[data-repo-row]")].some(button => button.textContent.trim() === "DF_CATALOG")');
    await freshEval('[...document.querySelectorAll("[data-repo-row]")].find(button => button.textContent.trim() === "DF_CATALOG").click()');
    await freshWait('document.querySelectorAll(".repository-object .canvas [data-edge]").length === 2');
    const clickFresh = label => freshEval(`[...document.querySelectorAll('button')].find(button => button.textContent.trim() === ${JSON.stringify(label)})?.click()`);
    const freshInput = async (selector, files) => {
      const { root: pageRoot } = await newPage('DOM.getDocument');
      const { nodeId: inputId } = await newPage('DOM.querySelector', { nodeId: pageRoot.nodeId, selector });
      await newPage('DOM.setFileInputFiles', { nodeId: inputId, files });
    };
    const captureFresh = async name => {
      await newPage('Page.enable');
      const { data } = await newPage('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(profileDirectory, name), Buffer.from(data, 'base64'));
    };
    const viewports = [[1440, 900], [1280, 800], [1024, 768]];
    for (const [width, height] of viewports) {
      await newPage('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      assert.ok(await freshEval('document.documentElement.scrollWidth <= innerWidth && document.querySelectorAll(".workspace-root").length === 2 && !document.querySelector(".product-modes")'));
      await captureFresh(`workspace-dataflow-${width}.png`);
    }
    await newPage('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await freshEval('document.querySelector(`[aria-label="Expand DS_EXAMPLE"]`).click()');
    await freshWait('!!document.querySelector(`[aria-label="Expand LAB"]`)');
    await freshEval('document.querySelector(`[aria-label="Expand LAB"]`).click()');
    await freshEval('[...document.querySelectorAll("[data-repo-row]")].find(button => button.querySelector(".tree-name")?.textContent === "ITEMS").click()');
    await freshWait('!!document.querySelector(".repository-columns")');
    await captureFresh('workspace-table.png');
    await clickFresh('Prepare AI Context');
    await freshWait('!!document.querySelector(".context-dialog[open]")');
    await freshEval('[...document.querySelectorAll(".context-results label")].find(row => row.textContent.includes("DF_CATALOG")).querySelector("input").click()');
    await clickFresh('Preview Context JSON');
    await freshWait('document.querySelector(".context-json")?.textContent.includes("bods-reference-context")');
    await captureFresh('workspace-context.png');
    await freshEval('document.querySelector(".context-dialog .catalog-attest input").click()');
    await clickFresh('Download Context JSON');
    const aiPackage = 'BODS_Reference_Context_r1.json';
    for (let i = 0; i < 100 && !(await readdir(profile)).includes(aiPackage); i++) await delay(100);
    const contextData = JSON.parse(await readFile(join(profile, aiPackage), 'utf8'));
    assert.equal(contextData.packageKind, 'bods-reference-context');
    assert.ok(contextData.definitions.some(def => def.name === 'DF_CATALOG'));
    await clickFresh('Close context');
    const workingPath = join(profile, 'rr-working.xml');
    const approvedPath = join(profile, 'rr-approved.xml');
    const example = await readFile(fixture('reference-only'), 'utf8');
    await writeFile(workingPath, example.replace(/<DITable\b[\s\S]*?<\/DITable>/g, ''));
    await writeFile(approvedPath, '<DataIntegratorExport><DIDatabaseDatastore name="DS_EXAMPLE"/><DITable name="LISTING" datastore="DS_EXAMPLE" owner="LAB"><DIColumn name="DISPLAY_NAME" datatype="VARCHAR" size="40"/></DITable></DataIntegratorExport>');
    await freshInput('[aria-label="Select local XML"]', [workingPath]);
    await freshWait('document.querySelector(".repository-bar").textContent.includes("check results")');
    await freshEval('document.querySelector(".problems-drawer header button").click()');
    await freshWait('document.querySelector(".reference-issues")?.textContent.includes("ITEM.SHORT_NAME")');
    await captureFresh('workspace-validation.png');
    await freshEval('[...document.querySelectorAll(".reference-issues li")].find(row => row.textContent.includes("ITEM.SHORT_NAME")).querySelector("button").click()');
    await freshWait('document.querySelector(".query-workspace .reference-provenance")?.textContent.includes("r1")');
    await freshInput('[aria-label="Select approved XML files"]', [approvedPath]);
    await freshWait('!!document.querySelector(".catalog-dialog[open]")');
    await captureFresh('workspace-import-review.png');
    await freshEval('document.querySelector(".catalog-attest input").click()');
    await clickFresh('Approve Selected Changes');
    await freshWait('document.querySelector(".catalog-status")?.textContent.includes("Revision 2")');
    await freshWait('document.querySelector(".query-workspace .reference-provenance")?.textContent.includes("r2")');
    await clickFresh('Save Repository');
    const revised = filename.replace('_r1.json', '_r2.json');
    for (let i = 0; i < 100 && !(await readdir(profile)).includes(revised); i++) await delay(100);
    await freshInput('[aria-label="Select catalog JSON"]', [join(profile, revised)]);
    await freshWait('!!document.querySelector(".catalog-dialog[open]")');
    await freshEval('document.querySelector(".catalog-attest input").click()');
    await freshEval('window.confirm = () => true');
    await clickFresh('Open Approved Catalog');
    await freshWait('document.querySelector(".catalog-status")?.textContent.includes("Reopened snapshot")');
    assert.ok(requests.length > 0);
    assert.ok(requests.every((url) => url === htmlUrl.href || url === relocated), 'The pages requested only the standalone HTML');
    assert.deepEqual(failures, []);
    t.diagnostic(`${product}, file://, offline, no additional page requests`);
  } finally {
    if (browser.exitCode === null && browser.signalCode === null) {
      await send('Browser.close').catch(() => browser.kill());
    }
    await exited;
    if (resolve(profile).startsWith(profilePrefix)) await rm(profile, { recursive: true, force: true, maxRetries: 3 });
  }
});
