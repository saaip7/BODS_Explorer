# BODS Explorer v0.2.1

Open `dist/index.html` directly in Edge or Chrome and use **Open XML** to choose a local SAP Data Services export. For a synthetic walkthrough, open `tests/fixtures/viewer.xml`, then double-click **DF_ORDERS** and **QR_ORDERS**. Use the Object Explorer to open **DS_DEMO** under Datastores and inspect its two table schemas.

The viewer includes Job and Workflow control flow, connected dataflow canvases, node and table details, and Query schema and mapping inspection. Object tabs and visual repositioning are scoped to the open file. The standalone viewer needs no server or installed runtime.

## Build and reopen a local metadata catalog

1. Open **Metadata Catalog → New Catalog** and enter an approved profile label for the environment or repository.
2. Select **Import Trusted XML** and choose one or more approved exports. Review sources, withheld content, and proposed definitions. Select conflict decisions and approve the origins, profile, and local retention before applying.
3. Search for an object or column, filter by kind or owner, and open a definition. Double-click a canvas node to open its inspector. Use **References, coverage and provenance** to follow exact links to other imported definitions.
4. Use **Save Catalog As JSON** to download a revisioned snapshot. In a fresh session use **Open Catalog JSON** and confirm its origin to access the same graphs, mappings, and metadata without the XML files.

Use **Export Backup** for a separate copy and **Restore / Merge Backup** to review changes from a backup of the same profile. Use **Open Catalog JSON** to switch profiles. Remove a definition from its details, or use **Clear Profile** to clear the active snapshot. Earlier downloads stay on disk. A download request leaves persistence unverified until the JSON is reopened.

The catalog preserves approved logical metadata and verified graph connections. It retains direct column mappings with matching structured references, safe column-to-column conditions, and supported sorting. Expressions containing literals or free-form logic are withheld. Project job references with unverified identity, unknown transform internals, and database-qualified references with protected discriminators remain visibly unresolved. Snapshots are read-only metadata and can contain confidential logical names. Keep them in approved local storage.

See [repository acceptance results](docs/METADATA_CATALOG_SPEC.md#v021-repository-acceptance-results) for verified behavior and browser limitations.

## Develop against an approved reference repository

1. Open your existing schemaVersion 1 catalog JSON in **Metadata Catalog** and confirm the profile and approved origin. The profile stays active as you switch modes and open working exports.
2. Choose **Prepare AI Context**, select approved objects, and review the suggested dependencies. Preview the exact package and approve its intended use before downloading it. Use it with separately approved templates and business rules in your authorized workflow.
3. Open the working XML. Select **Reference Checks** to filter results, navigate to a working object or Query field, and inspect the approved reference. A **Catalog reference** label identifies read-only schema metadata from that profile and revision.
4. Resolve missing prerequisites or correct the working XML. The catalog can show which references are registered in its snapshot. An absent object may still exist in the live repository.
5. After authorized native BODS validation, use **Import Trusted XML** to review a new approved export and register the changes. The working file is checked again automatically. Use **Save Catalog As JSON** for the revised repository.

Context packages are separate JSON files. They contain a reviewed selection, coverage and known missing dependencies. Reopen a catalog snapshot to resume development in another browser session.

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

Use UTF-8 XML, with or without a BOM. The parser rejects DTD or entity declaration markers anywhere in the file, including comments and CDATA. References are resolved by their case and whitespace. The display policy protects connection configuration, script bodies, variable values, paths and recognized sensitive expressions.

Project membership, explicit JOIN and GROUP BY serialization, and unverified control constructs require further XML evidence. Multi-input FROM and supported WHERE predicates show the original references and expressions in XML Explorer. Use approved synthetic or sanitized inputs for development. Corporate deployment requires the managed-browser acceptance in [PRD.md](docs/PRD.md).
