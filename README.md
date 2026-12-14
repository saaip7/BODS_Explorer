# BODS Explorer

## VS Code Desktop v0.1.4

In VS Code Desktop 1.150.0 or a compatible newer 1.x release, open **Extensions → … → Install from VSIX…** and select `bods-explorer-0.1.4.vsix`. The extension runs locally inside VS Code. Its runtime and Webview assets are bundled or supplied by VS Code.

1. Open a local BODS XML in a trusted window with the regular text editor.
2. Run **BODS Explorer: Open Preview to the Side** from the Command Palette, XML editor toolbar or context menu.
3. Move the cursor into a mapping or object. Select a canvas node to reveal its XML opening tag. Use **Reveal in XML** to repeat a jump. A mapping row reveals its projection and **Reveal UI mapping** shows the separate metadata.
4. Turn off **Follow Cursor** to inspect the graph independently. Visual clicks still reveal source. Edit XML and use undo in the native editor. An invalid document keeps the previous graph visible and suspends jumps until recovery.

Only local files are supported. The extension checks workspace trust and rejects remote windows. Installation in a corporate environment requires approval and a compatible VS Code version.

### Build and verify the extension

From the repository root with the development dependencies installed, run the following commands.

```sh
npm run package:extension
npm run test:extension
npm test
```

The build uses TypeScript declarations from a local VS Code installation on PATH. Set `VSCODE_DTS` to a local vscode.d.ts if needed. The packaging script uses a locally installed `@vscode/vsce` when available and has a Python standard-library ZIP fallback for offline development. The VSIX contains the manifest, README, host bundle, preview script, styles, package metadata, and 256 × 256 extension icon.

Press F5 using **BODS Explorer Development Host** to launch the development copy. The automated host smoke test can also run from PowerShell with the following command.

```powershell
code --extensionDevelopmentPath="$PWD/extension" --extensionTestsPath="$PWD/tests/extension/host.cjs" --new-window
```

The CLI installed the package in an isolated VS Code 1.150.0 profile. The installed bundles passed the simulated API and DOM test. Windows denied Electron sandbox access to the VS Code installation during the live Development Host attempt. Interactive focus, layout, light/dark rendering and live offline operation still need verification in Desktop. The primary reference passed the node, edge and mapping source checks. The secondary reference was unavailable locally.

## Standalone HTML v0.1.3

Open `dist/index.html` directly in Edge or Chrome and use **Open XML** to choose a local SAP Data Services export. For a synthetic walkthrough, open `tests/fixtures/viewer.xml`, then double-click **DF_ORDERS** and **QR_ORDERS**. Use the Object Explorer to open **DS_DEMO** under Datastores and inspect its two table schemas.

The viewer includes Job and Workflow control flow, connected dataflow canvases, node and table details, and Query schema and mapping inspection. Object tabs and visual repositioning are scoped to the open file. The standalone viewer needs no server or installed runtime.

## Correct a direct mapping in your XML

Open an approved, reference-only export in the standalone HTML. Navigate through the Job and Data Flow to a Query, select an output field, and click **Edit Mapping**. This starts experimental editing for a compatible direct mapping. Select a replacement in Schema In or enter `ALIAS.COLUMN`. Click **Validate** and **Apply**. Apply or cancel any other drafts. Use **Save As XML**, review the old and new expressions, then **Download XML**. Reopen the `_modified.xml` copy to inspect or edit eligible mappings again. Import and validate the copy in an isolated SAP Designer repository. Native compatibility is pending.

The editor accepts a direct reference or the exact single-column `rtrim_blanks(ALIAS.COLUMN)` form. Choosing a direct replacement removes the trim operation. The new mapping can retain trailing spaces.

For a Query that omits nullability, the editor can check the sole destination table's column constraints when every mapping, column and ordinal agrees. Input nullability must be known. The editor keeps the original schema and synchronizes the corresponding mapping in the table metadata. Try `tests/fixtures/target-mappings.xml` and change CLEAN_NAME to ITEM.FULL_NAME to exercise this path.

If a file with verified table mappings contains protected properties and no database datastore definition, **Preview only** lets you validate, apply, review and reset eligible mappings in the in-memory viewer. Save As XML requires an approved reference-only export. Closing the file discards the preview. Use **Review Changes** to inspect the replacements before closing.

The Mapping tab explains file and field restrictions. The file check accepts recognized XML and settings, including logical datastore references. Connection definitions, paths, scripts, unknown properties, unverified loader configuration and unresolved table mapping metadata block export. Use a reference-only export with the necessary schemas included. The editor checks matching INT or sized VARCHAR fields, unique input references and consistent text and structured mappings. Other functions, predicates and ORDER BY are view-only.

For an example using the same checks as your XML, open `tests/fixtures/reference-only.xml`, then **DF_CATALOG → QR_NAMES → DISPLAY_NAME**. Change `ITEM.SHORT_NAME` to `ITEM.FULL_NAME`. The filter, sort and CLEAN_NAME expression still reference SHORT_NAME.

## Synthetic literal trial

Open the standalone HTML, then select the original `tests/fixtures/mapping-lab.xml`. Double-click **QR_FIRST**, select **ID** in Schema Out, and click **Edit Mapping**. Click **OTHER_ID** in Schema In to set the expression to `S.OTHER_ID`. Use **Validate**, **Apply**, **Save As XML**, then **Download XML**. Open the downloaded copy and inspect **QR_FIRST → ID** to verify the result. The second Query still maps its ID to `S.ID`.

The trial admits existing direct mappings and four replacement shapes. Both sides of a column mapping need known compatible INT or sized VARCHAR metadata and explicit nullability. Literal replacements are limited to integer zero, the empty string and NULL for a nullable output. Drafts and applied changes live in memory across navigation. Apply or cancel each draft before downloading. Reset Field restores the original expression. Reset All Changes asks for confirmation.

The SHA-256 digest of the original mapping-lab fixture enables the three literal replacements. Other eligible files, including downloaded copies, use direct column replacement only.

### Isolated native import trials

Obtain approval for an isolated BODS repository and the synthetic flat-file reference. First import the original fixture there and validate its Data Flow in Designer. Check that both Queries expose ID and LABEL. A baseline import failure blocks interpretation of every modified case. Import each candidate separately against that same baseline and record the Designer version, import result, field mapping, validation result and any differences in schema or graph. Keep repository identifiers and connection values out of test reports.

| Synthetic export under `tests/fixtures/` | Expected change in QR_FIRST |
| --- | --- |
| `trial-column_modified.xml` | ID reads S.OTHER_ID |
| `trial-zero_modified.xml` | ID reads integer zero |
| `trial-empty_modified.xml` | LABEL reads the empty string |
| `trial-null_modified.xml` | LABEL reads NULL |

Regenerate the four independent candidates with `node --experimental-strip-types scripts/mapping-trials.mjs`. SAP import, native validation and managed-browser acceptance are pending. The primary compatibility check passed locally. The secondary export was unavailable.

## Development

Use Node.js 22.17 or newer to build and test. In an authorized environment, set `BODS_REFERENCE_DIR` to the directory containing both documented reference exports to include their compatibility checks in `npm test`.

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
