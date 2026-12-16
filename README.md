# BODS Explorer v0.2.4

The standalone working XML viewer shows canvas annotations and dedicated SQL and Case inspectors. Select a sticky note to read its complete text or use **Hide annotations** to clear the canvas. Double-click a SQL node to view and copy the original statement, switch configurations and inspect its declared output columns. Case nodes show named outgoing ports and mark defaults from the XML. The **Schema** tab distinguishes upstream fields and a derived branch schema from declared output columns.

Open `dist/index.html` directly in Edge or Chrome and use **Open XML** to choose a local SAP Data Services export. For a synthetic walkthrough, open `tests/fixtures/viewer.xml`, then double-click **DF_ORDERS** and **QR_ORDERS**. Use the Object Explorer to open **DS_DEMO** under Datastores and inspect its two table schemas.

The viewer includes Job and Workflow control flow, connected dataflow canvases, node and table details, and Query schema and mapping inspection. Object tabs and visual repositioning are scoped to the open file. The standalone viewer needs no server or installed runtime.

Open a Job and choose **Variables & Parameters** to inspect declarations and available job defaults. **Edit default** supports simple existing `VARCHAR` values. For a preview-only file, apply the change in memory and use **Copy value** to carry it into Designer. For an eligible reference-only file, use **Save As XML** to export an experimental copy for native validation.

## Inspect Scripts and transforms

Click a working XML node to see its inspector, or double-click to open its detail tab. The standalone Script tab displays the complete decoded `ui_script_text` of the opened file, including SQL, comments, and string literals. Copy Script copies that source. Structured statements are available separately and supply the default view when the XML omits source text. If a function export declares parameters, variables, or an explicit return type in a supported form, its inspector displays those declarations. Dotted control-flow links show branch membership.

The standalone viewer recognizes Merge, Pivot, Case Operation, Map Operation, Table Comparison, Key Generation, and Map CDC Operation when the export uses a named `DITransformCall`. Open a transform to see its declared ports and output schemas, resolved upstream schemas, and supported options and expressions. Merge can show matching input columns as derived metadata when it has no declared output columns.

Try the sanitized `tests/fixtures/extended-viewer.xml` fixture. See the [XML coverage and limits](docs/BODS_XML_SPEC.md#12-v023-standalone-inspection).

## Open and develop against a reference repository

1. Choose **Open Repository** and attest to your saved schemaVersion 1 JSON, or use **Manage Repository → New Catalog** to start a profile. Use **Import Metadata** to review approved XML exports.
2. Expand **Reference repository → Datastores → datastore → schema → table**. Use **Columns**, **Keys**, **Where Used**, and **Details** to browse. Projects link to their recorded Jobs, and Data Flows open their retained canvases. Repository search can jump directly to an object or column.
3. Use **Add to AI Context** from an approved reference inspector or search result. Open **Prepare AI Context** to review the exact selection and suggested dependencies before downloading an approved package.
4. Open working XML. Use **Problems** to inspect automatic reference checks and jump to a node or field. **Inspect registered definition** opens an adjacent reference tab. Return to the working XML tab to continue.
5. After authorized native validation, import the approved export. The workspace refreshes the repository and rechecks the working file. Use **Save Repository** to download a revisioned JSON snapshot.

Use **Manage Repository** for backups, restore, and clearing the active profile. Use **Open Repository** to switch profiles. Earlier downloads stay on disk. A download request leaves persistence unverified until the JSON is reopened.

### Repair older Project memberships

If a saved Project has unnamed Job references, reopen the existing JSON and import the original approved Project export into that profile. In the review, select **Use incoming** for the intended Project revision, then save a new repository file. The same process can recover supported index summaries. If a named Job is unresolved, import its approved definition separately. Missing or withheld names are preserved as unknown.

Context packages are separate JSON files. They contain a reviewed selection, coverage and known missing dependencies. Reopen a catalog snapshot to resume development in another browser session.

See the [metadata audit and acceptance results](docs/WORKSPACE_DESIGN_SPEC.md#v022-metadata-audit-and-verification) for coverage and browser limits.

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

`npm run dev` starts Vite for development. The build packages only `dist/index.html`. The offline tests exercise the built file in jsdom with external loading blocked, including catalog review, Blob contents, and JSON reopen in a fresh session at a different HTML path. The browser test opens the file in Chromium with page networking disabled and exercises XML editing, catalog selection, actual downloads, and reopen. Set `BODS_BROWSER_PATH` to point to Chrome or a different Edge install.

## Scope and input

Use UTF-8 XML, with or without a BOM. The parser rejects DTD or entity declaration markers anywhere in the file, including comments and CDATA. References resolve by their case and whitespace. The display policy protects dedicated connection configuration, declared variable values, paths, and recognized sensitive expressions outside the full local script source view. Catalog snapshots and AI context packages exclude script source.

Project membership, explicit JOIN and GROUP BY serialization, and unverified control constructs require further XML evidence. Multi-input FROM and supported WHERE predicates show the original references and expressions in XML Explorer. Use approved synthetic or sanitized inputs for development. Corporate deployment requires the managed-browser acceptance in [PRD.md](docs/PRD.md).
