# BODS Explorer v0.1.2

Open `dist/index.html` directly in Edge or Chrome and use **Open XML** to choose a local SAP Data Services export. For a synthetic walkthrough, open `tests/fixtures/viewer.xml`, then double-click **DF_ORDERS** and **QR_ORDERS**. Use the Object Explorer to open **DS_DEMO** under Datastores and inspect its two table schemas.

The viewer includes Job and Workflow control flow, connected dataflow canvases, node and table details, and Query schema and mapping inspection. Object tabs and visual repositioning are scoped to the open file. The standalone viewer needs no server or installed runtime.

## Development

Use Node.js 22.17 or newer to build and test.

```sh
npm ci
npm run typecheck
npm test
npm run build
npm run test:offline
npm run test:browser
```

`npm run dev` starts Vite for development. The build packages only `dist/index.html`. The offline test exercises the built file in jsdom with external loading blocked. The browser test launches installed Edge over a debugging pipe, disables page networking, opens via `file://` and checks canvas, Query and table navigation plus the request log. On success it captures synthetic screenshots in `tests/offline/.profile/`. Set `BODS_BROWSER_PATH` to point to Chrome or a different Edge install.

## Scope and input

Use UTF-8 XML, with or without a BOM. The parser rejects DTD or entity declaration markers anywhere in the file, including comments and CDATA. References are resolved by their case and whitespace. The display policy protects connection configuration, script bodies, variable values, paths and recognized sensitive expressions.

Project membership, explicit JOIN and GROUP BY serialization, and unverified control constructs require further XML evidence. Multi-input FROM and supported WHERE predicates show the original references and expressions. Use approved synthetic or sanitized inputs for development. Corporate deployment requires the managed-browser acceptance in [PRD.md](PRD.md).
