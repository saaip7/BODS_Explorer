# BODS Explorer — Technical Architecture

| Item | Value |
| --- | --- |
| Revision | 0.7 |
| Status | v0.1.3 experimental editor; v0.1.4 initial user trial satisfactory; v0.2.0 catalog artifacts supplied; v0.2.1 build supplied; v0.2.2 unified workspace approved. Full acceptance pending |
| Product scope | `PRD.md` revision 0.7 |
| XML evidence | `BODS_XML_SPEC.md` |
| Developer instructions | `AGENTS.md` |
| Host contract | `VSCODE_EXTENSION_SPEC.md` |
| Catalog contract | `METADATA_CATALOG_SPEC.md` revision 2.1 |
| Workspace contract | `WORKSPACE_DESIGN_SPEC.md` revision 1.0 |

## 1. Architecture objective

Build a small, offline application that previews exported SAP Data Services XML. Optimize for accurate visual inspection, not for recreating the BODS runtime or implementing a general ETL language. The first usable release is read-only (P0). Limited mapping replacement and Save As belong to the separately gated P1 extension.

Development uses Node.js on the personal laptop. The production artifact is one self-contained HTML file for an approved corporate browser. No Node.js, server, database, SAP connection, AI API, authentication, or external assets are required at runtime. Corporate approval and actual managed-browser testing are still required. The v0.1.4 VS Code Desktop host has been tried by the user with satisfactory initial feedback. Preserve the shared core, standalone artifact and release gates. v0.2.0 established portable metadata JSON save/load in the standalone HTML; v0.2.1 adds active reference resolution, validation and approved context preparation; there is still no database server or separate end-user runtime.

### v0.1.3 implementation

The experimental editor checks the entire document against the element, attribute and property rules in `src/bods/exportPolicy.ts`. It scans for sensitive content, checks for unresolved table mappings, and rejects unknown configuration. The same policy runs on each transaction and on the reparsed candidate. File and field diagnostics contain safe descriptions. Direct replacement is available through Edit Mapping on eligible files including reopened copies. Only the synthetic trial uses a SHA-256 check to enable additional literal forms.

`src/bods/tableMappings.ts` verifies the Query-to-table relationship against resolved edges and the complete ordered schema. A direct correction can replace a verified rtrim_blanks wrapper. The transaction updates the bound table UI mapping, rechecks bindings on the reparsed copy and restores that metadata in the comparison copy. Missing Query nullability can be checked against the explicit constraint of a sole verified destination without adding an XML attribute.

For restricted inputs with verified mappings and no database datastore definition, a preview updates only the in-memory display model. The preview has no XML writer. Save As independently rechecks the export policy before serialization.

Drafts and applied changes are keyed by Data Flow ID, Query node ID and field ordinal. Apply and download rebuild the document from the original, derive the narrow expression tree using DOM methods, serialize, reparse and check all modified representations. The verifier restores only those expected leaf changes in a temporary copy and compares the complete DOM with the original using isEqualNode. Resetting every field returns to the original bytes. A browser download gets a new filename. The host holds no writable handle to the input file.

## 2. Decisions and technology stack

| Layer | Choice | Rationale |
| --- | --- | --- |
| Development | Node.js LTS, npm, lockfile | Standard tooling; development only |
| Language | TypeScript, strict mode | Typed XML model and reference resolution |
| UI | React, plain CSS, Lucide | Minimal dependencies; familiar desktop layout |
| Build | Vite | Development server and static bundle |
| Graph | React canvas with SVG connectors in this build | Zoom, pan, fit, selection and visual repositioning |
| Layout | Local ranked layout in this build | Deterministic TB and LR placement with a fallback for cycles |
| XML | DOMParser, XMLSerializer (P1) | Native browser APIs; preserve original bytes |
| State | React hooks/reducer | No external state library initially |
| Test | Vitest, DOM test environment, browser smoke tests | Test pure parser independently of React |
| Packaging | `vite-plugin-singlefile` or verified equivalent; private VSIX | Independent offline deliverables |
| Catalog persistence (v0.2.0) | Versioned portable JSON, browser File API and Blob/download, in-memory Map indexes | Explicit save/reopen; no database or automatic filesystem access |

Pin compatible dependency versions at setup and commit the lockfile. Do not add Tailwind, shadcn, ELK, Zustand, CodeMirror, Electron/Tauri, database, worker or backend by default. Add dependencies only to solve a demonstrated problem. Package versions are intentionally not specified here; confirm compatible versions during setup.

React Flow and Dagre were the initially requested stack. The v0.1.3 implementation notes report that the development workspace could not reach the npm registry and had neither package in its local caches. The canvas and layout consume a library-independent graph, allowing the requested libraries to be introduced once the packages are available. Tests use Node's test runner and jsdom from the existing lockfile.

## 3. System boundaries

```mermaid
flowchart TD
    F[User-selected local XML] --> L[Read bytes and safe parse]
    L --> D[Original bytes + XML DOM]
    D --> I[Definition and port indexes]
    I --> M[Derived typed view model]
    M --> T[Object explorer]
    M --> C[Graph layout and canvas]
    M --> Q[Query and node inspectors]
    M --> W[Diagnostics]
    Q -->|P1 supported edit only| E[Transactional DOM patch]
    D --> E
    E --> V[Semantic diff + reparse + export policy]
    V -->|Pass| X[Save As new XML]
    X --> B[Authorized native BODS validation outside app]
```

All standalone processing through Save As stays in the browser. VS Code uses its own extension host and Webview for preview only; HTML catalog file IO uses explicit browser file selection and download. No catalog persistence in the extension. Native BODS validation is manual and external. No input XML is shipped with the application. No expressions, scripts, SQL, file paths or connection parameters are executed or automatically followed.

## 4. Repository layout

```text
bods-explorer/
  PRD.md
  ARCHITECTURE.md
  BODS_XML_SPEC.md
  AGENTS.md
  README.md
  package.json
  package-lock.json
  vite.config.ts
  tsconfig.json
  index.html
  .gitignore
  src/
    main.tsx
    App.tsx
    styles.css
    bods/
      types.ts
      parse.ts          # safe XML ingress and inventory
      resolve.ts        # object calls, node ports, table metadata
      query.ts          # field/projection pairing and clauses
      diagnostics.ts    # safe messages and codes
      edit.ts           # P1 only
      export.ts         # P1 only
    components/
      ObjectExplorer.tsx
      FlowCanvas.tsx
      QueryInspector.tsx
      NodeInspector.tsx
    layout.ts           # graph presentation adapter
  tests/
    fixtures/           # synthetic or approved sanitized XML only
    parse.test.ts
    resolve.test.ts
    query.test.ts
    offline/            # smoke-test instructions or automated harness
  dist/                 # generated, not source controlled by default
```

This is a suggested initial structure, not a requirement to create empty files for later milestones. Start with parse, types, a simple explorer and tests. Split modules only when useful. Keep XML logic independent of React and React Flow. Avoid global singletons and unnecessary abstraction layers. Keep file picking, byte reading and download/save operations at the browser host boundary; pass bytes and callbacks to the shared app. Do not directly couple reusable canvas/inspector components or parser modules to browser file pickers, downloads or VS Code APIs. Use simple functions/props. The existing extension is now the second host; do not create a third host, monorepo or generalized plugin interface for the catalog. Inspect the actual source tree and extend it rather than re-scaffolding.

## 5. Domain model and identity

The following TypeScript interfaces are conceptual contracts, not implementation code. Fields may be refined without changing PRD scope.

```ts
type ObjectKind = 'project' | 'job' | 'workflow' | 'dataflow' |
  'table' | 'fileFormat' | 'datastore' | 'function' | 'unknown';
type NodeKind = 'source' | 'query' | 'merge' | 'dbTarget' |
  'fileTarget' | 'unknown';
type Resolution = 'resolved' | 'missing' | 'ambiguous' | 'unsupported';
interface XmlRef { path: readonly number[] } // child element indices from root
interface Definition {
  id: string; kind: ObjectKind; name: string; xml: XmlRef;
}
interface CallRef {
  id: string; callerId: string; type: string; name: string;
  xml: XmlRef; status: Resolution; calleeId?: string;
}
interface Port { id: string; nodeId: string; name: string; xml: XmlRef }
interface FlowNode {
  id: string; flowId: string; kind: NodeKind; tag: string;
  label: string; xml: XmlRef; inputs: Port[]; outputs: Port[];
}
interface FlowEdge {
  id: string; source: string; target: string;
  sourcePortId: string; targetPortId: string; evidence: XmlRef;
}
interface FieldType {
  datatype?: string; size?: number; precision?: number;
  scale?: number; nullable?: boolean;
}
interface FieldMapping {
  id: string; name: string; type: FieldType; ordinal: number;
  field: XmlRef; projection?: XmlRef; uiMapping?: XmlRef;
  expression?: string; uiText?: string; editable: boolean;
  reason?: string;
}
interface InputSchema {
  portId: string; alias?: string; status: Resolution;
  fields?: FieldMapping[]; inferred?: boolean;
}
interface QueryModel {
  nodeId: string; inputs: InputSchema[]; outputs: FieldMapping[];
  clauses: Clause[];
}
interface Clause {
  kind: 'SELECT' | 'FROM' | 'WHERE' | 'GROUP BY' | 'ORDER BY' | 'Advanced';
  state: 'present' | 'absent' | 'unsupported';
  text?: string; xml?: XmlRef[];
}
interface Diagnostic {
  severity: 'error' | 'warning' | 'info'; code: string;
  objectId?: string; message: string;
}
```

Workspace retains the original `File`/bytes, parsed DOM, versions, indexes, diagnostics and P1 change records. Keep it in memory. XML references use element-only paths within that specific workspace revision; never persist them as universal SAP IDs. DOM element handles may be used internally for convenience, but regenerate indexes after a committed patch. IDs must be stable for the session, not derived from an unqualified label. A call occurrence is distinct from its shared definition. Table lookup uses qualified identities (datastore, database where available, owner/schema and table); missing components do not authorize an arbitrary match. Use a unique compatible candidate only when the reference and available metadata agree; otherwise label unresolved or ambiguous. Do not expose internal connection details in display IDs or diagnostics.

## 6. File ingress and safe parsing (P0)

1. Select a single XML file via `<input type="file">`; drag/drop optional. On replacement, confirm discarding pending P1 changes.
2. Read only the selected file into memory as bytes. Support UTF-8 initially (including BOM), decode strictly, reject unsupported encoding with a clear message. Keep original bytes intact. No automatic local-path or URL reads.
3. Reject DTD/entity declarations before DOM parsing; predefined entities and numeric references remain allowed. Do not evaluate XML processing instructions, XInclude, schemas, or remote references. A conservative rejection of suspicious declaration text is acceptable initially; document false positives if any.
4. `DOMParser.parseFromString(text, 'application/xml')`; check parser errors and exact supported root `DataIntegratorExport`. Warn on untested versions, do not pretend compatibility.
5. Index only direct root children as definitions. Retain unsupported nodes in DOM. Never use a global descendant query to count definitions or direct graph nodes.
6. Derive safe display data, build resolver indexes, expose diagnostics. On parse failure retain previous valid workspace or reset to a clearly empty state; never partially replace it.

Use DOM APIs to retrieve direct children and decoded attribute values. Do not interpolate untrusted strings into CSS selectors, HTML or JavaScript. Never inject XML into live document DOM. A reasonable configurable file-size guard may be introduced if profiling warrants it; do not silently truncate. Clear working XML on close/reload. No autosave, analytics or localStorage. Explicit metadata catalog persistence is separate and follows §11.2; never persist the raw document or working edits.

## 7. Resolution and rendering (P0)

### 7.1 Object explorer / control flow

Index by exact object kind and name with duplicate detection. Parse direct `DISteps`, preserving nested blocks; map `DICallStep` to a definition only if uniquely resolved. Preserve order within observed sequential blocks. For Try/Catch show the error branch separately; never flatten it into the success sequence. Unknown control blocks are visible but their execution semantics are not inferred. Project membership needs an evidenced XML fixture before specialized rendering is claimed. Do not invent Projects/Workflows for direct Job→Data Flow files. Show unattached objects under a standalone group. Prevent recursive expansion of cycles with path-local visited sets; shared objects may appear in different branches.

### 7.2 Data flow graph

Use two passes for each `DIDataflow/DITransforms`:

- First pass: create nodes for every direct transform and register each supported output port by exact local name. Include generic unknown-node placeholders.
- Second pass: read explicit input references using the patterns in `BODS_XML_SPEC.md`; resolve each against the owning flow's output index. Create an edge only for a unique match. For absent/duplicate ports record a diagnostic and retain the unresolved input in the inspector.

Use separate port IDs even when names repeat. Never match across dataflows, wire by XML order or treat a lookup expression as a canvas edge. A node appearing after its consumer must resolve normally. Edges retain evidence for debugging without exposing raw secrets. Detect cycles and avoid assuming DAG layout can solve every graph. Layout only resolved graph, using a deterministic fallback grid for problematic cases; display the warning. Keep viewport/layout separate from XML state.

### 7.3 Query and metadata inspection

Read ordered `DISchema/DIElement` and positionally pair with direct `DISelect/DIProjection/DIExpression` only for verified matching shapes/counts. Preserve both UI mapping text and executable expression text; expose discrepancies clearly. If counts disagree, show independent lists and disable editing; do not guess pairings. For Schema In, resolve upstream output schemas or table metadata. Merge output in the primary file lacks explicit fields: mark missing, or later derive a clearly labeled inferred schema only from verified compatible inputs. Do not silently use guessed columns to authorize edits.

Show FROM names, original WHERE expressions, ordered sort expressions/directions, projection fields and represented SELECT settings. GROUP BY / explicit JOIN support requires additional verified samples. Distinguish absent from unsupported. Long expressions wrap or scroll. Copy only permitted expression text, with clipboard fallback for `file://` restrictions. Inspect safe reader/loader and file-format metadata, never path/SQL/connection configuration. See XML spec for exact paths and known limits.

### 7.4 UI state

Use React state or a reducer for workspace, selected object/node/field, selected Query tab, search and graph viewport. Object selection drives the displayed view. Job/Workflow: top-to-bottom; dataflow: left-to-right; optional orientation toggle. Render only the active graph and selected inspector. Node drag changes positions in view state, not XML. Disable connect/delete/reconnect interactions. Search local indexes and route matches to the correct object. Support keyboard focus and Enter; status bar shows file/version, warnings, read-only or dirty status. Do not implement persistent working XML tabs or a full multi-document editor in v0.2.0. Catalog records are separate from current-document UI state.

## 8. P1 limited mapping editing and release criteria

P1 is not a general expression compiler. Permit replacement of an existing Query output expression only when source field, projection, UI metadata and any required duplicate representation are verified, and the edit category has passed native BODS testing for normal supported use. The documented v0.1.3 experimental exception remains restricted by the existing export policy; do not broaden it. Initially direct qualified column references, string/numeric constants and NULL are candidates; other expressions view-only. No field rename, type change, join/filter edit, loader edit or topology change.

Proposed transaction:

1. Resolve selected field ID to precise DOM paths; verify current values and positional alignment. Block ambiguous or incomplete associations, unknown schema for new column references, unsupported dependent metadata and disallowed export content.
2. Parse user input with a small allowlisted grammar; no eval, SQL or general BODS parser. Validate known type, length, precision, scale and nullability. Do not conflate unknown nullability with permission to write NULL. Fail closed on unverified types or representations.
3. Clone DOM for transaction. Replace only matching `DIExpression/@expr`, structured expression child and `DIElement/DIAttributes/DIAttribute[@name='ui_mapping_text']/@value` (plus any explicitly proven dependent metadata). Do not search/replace across the whole file. Use DOM APIs for escaping and validate text/AST alignment.
4. Reparse serialized candidate, regenerate model, compare semantic tree against baseline and the intended patch whitelist. Verify node/attribute order where meaningful, text including literal whitespace, unknown nodes, and all unrelated elements. Ignore only explicitly understood lexical differences (e.g. empty element spelling or attribute order); never drop arbitrary whitespace or comments without policy. Abort on unrelated semantic change.
5. Commit candidate atomically; retain original file and before/after records. Reset reverts precisely the selected edit and rebuilds model. Failed edits leave current state intact. Warn before close/replacement when dirty.
6. Save As new filename through browser Blob/download or approved browser equivalent; never overwrite source. No-op export returns exact original bytes only when export policy permits. Modified export may normalize lexical representation; report that honestly. Reopen generated file as a test, not proof of native importability.

Export policy (PRD NFR-06) blocks modified XML containing connection definitions/prohibited configuration or unverified dependent metadata. Do not silently sanitize an import artifact. A file with no database datastore definition is not automatically safe: inspect other configuration, scripts and paths as required by the policy. If policy cannot be enforced reliably, disable export. A user can still view approved local files in P0. Authorized isolated native BODS import/validation with allowlisted dummy references is a separate release gate for each edit pattern; no production overwrite or execution.

## 9. Diagnostics and error handling

Suggested stable codes: `XML_PARSE_ERROR`, `XML_ROOT_UNSUPPORTED`, `XML_DECLARATION_PROHIBITED`, `VERSION_UNTESTED`, `OBJECT_REFERENCE_MISSING`, `OBJECT_REFERENCE_AMBIGUOUS`, `OBJECT_CYCLE`, `PORT_MISSING`, `PORT_AMBIGUOUS`, `NODE_UNSUPPORTED`, `SCHEMA_UNAVAILABLE`, `PROJECTION_COUNT_MISMATCH`, `MAPPING_TEXT_MISMATCH`, `CLAUSE_UNSUPPORTED`, `EDIT_UNSUPPORTED`, `EXPORT_POLICY_BLOCKED`, `EXPORT_DIFF_FAILED`. Distinguish hard input errors, local warnings and information. Do not include raw XML, credentials, connection identifiers, paths or sensitive values in diagnostics or console output. Use safe labels or generic object IDs. Unknown nodes must never silently disappear. No warning-free display is a guarantee of BODS validity.

## 10. Security model

Treat XML and its text as untrusted. Render text with React escaping. Forbid `dangerouslySetInnerHTML`, eval, dynamic code execution, network access, opening referenced paths, remote fonts and external images. Use an allowlist for metadata presentation that excludes database configuration, credential payloads, endpoints, user IDs, file paths, loader pre/post SQL and sensitive literals. The standalone working XML Script inspector is scoped to the decoded `ui_script_text` value from the selected file and supports copying that source. Keep protected derived statements and expressions subject to the display allowlist. Exclude script source from catalog and context data. Use approved sanitized fixtures on personal devices and keep actual exports out of Git, prompts, builds and test logs. Do not implement bypasses for managed policies.

## 11. Build and deployment

Initial setup (on approved personal development environment, after confirming dependencies):

```sh
npm create vite@latest bods-explorer -- --template react-ts
cd bods-explorer
npm install
npm install @xyflow/react @dagrejs/dagre lucide-react
npm install -D vite-plugin-singlefile vitest jsdom
```

Example proposed Vite config (verify with installed versions):

```ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
export default defineConfig({
  base: './',
  plugins: [react(), viteSingleFile()],
});
```

Use npm scripts for `dev`, `build`, `test` (non-watch for CI) and typechecking. The initial scaffold instructions above are historical. For v0.2.2, use the existing repository, lockfile and packaging scripts; do not recreate the scaffold or install proposed libraries solely to match it. Run `npm run build`, verify dist contains one HTML file with embedded JS/CSS/icons and no external assets, and open directly under `file://` in Edge/Chrome with network disabled. Inspect network activity (no attempted remote requests), file input, navigation, copy fallback and P1 download when enabled. Test actual corporate browser with IT approval, do not assume local scripts, downloads or clipboard are allowed. Dev server on localhost is not required at runtime. Build from clean source using `npm ci` and lockfile; distribute only reviewed artifact via approved channel.

### 11.1 VS Code Desktop host — v0.1.4 baseline

The linked preview contract is defined in VSCODE_EXTENSION_SPEC.md. User reports an initial trial of the extension is satisfactory; the current source repository, VSIX internals and test logs were not supplied for this documentation revision. Verify implementation against that contract rather than treating the old proposed host design as current code.

- Reuse the existing read-only Webview, document-scoped message bridge, versioned source-location index, Follow Cursor and reveal actions. Manual editing remains in the native editor. No visual XML writes or export in extension mode.
- Use local bundled assets, restrictive CSP, restricted local resource roots, validated messages and document/version identity; do not follow XML paths or execute its content. Do not move browser DOMParser into the Node host unless an evidenced compatible parser is deliberately selected.
- Preserve standalone HTML and native validation gates. For future extension maintenance only, build the private offline VSIX using the existing packaging setup and tested engines.vscode; no Marketplace publication or separate end-user runtime.
- The catalog is not the document source index. Catalog objects can outlive their source document and must never claim an editor location without matching current document identity/version and verified range.

### 11.2 Local Metadata Catalog — existing v0.2.0 storage foundation

See METADATA_CATALOG_SPEC.md for the full data contract and acceptance criteria. Keep current-document parsing and source synchronization independent from the catalog. The extension stays in maintenance mode; do not add its catalog commands, storage or UI.

```mermaid
flowchart TD
  A[Explicit XML file selection] --> B[Existing safe XML parser]
  B --> C[Allowlisted metadata extractor]
  C --> D[Schema checks and import review]
  D -->|Explicit approval| E[Active in-memory catalog profile]
  E --> F[Maps and dependency indexes]
  F --> G[Catalog explorer and read-only graphs]
  E -->|Save Catalog As JSON| H[Portable validated JSON snapshot]
  H -->|Explicit open and validation| E
  J[Working XML] --> K[Existing XML viewer and limited editor]
```

No automatic path from working XML into trusted metadata. User approval is not proof of live existence, native correctness or authorization to transfer information outside the corporate environment.

**Shared core:** reuse existing safe DOM parser and resolver. Convert supported XML into plain typed JSON-safe records, not arbitrary XML-to-JSON trees. Separate extraction, identity, canonical fingerprint, import diff, schema validation and lookup from React and IO. Retain safe logical names, field order/types, control steps, graph nodes/ports/edges, supported mapping/condition text and dependencies when approved. Never serialize DOM, raw XML or unknown attributes. Release import DOMs after extraction. Existing working XML retains its separate original bytes and DOM.

**Browser host:** explicit file inputs for XML (multiple) and JSON. Optional folder selection only if supported and approved; list candidate XML files, no implicit recursion or path reads. Use a multi-file fallback. One active profile per catalog session; create/switch by opening a separate validated JSON or explicitly creating a new profile. Use safe opaque profile IDs and approved display labels, never derive identity from private connection details. No VS Code storageUri, Node filesystem APIs, required File System Access API, IndexedDB/localStorage catalog retention, service or external runtime. The same single-file HTML must open offline via file://.

**Identity:** profile + kind + exact logical identity, with datastore/owner/table and approved opaque database discriminator when necessary. Keep missing components unknown; never match ambiguous or withheld keys as wildcards. Child IDs scoped to parent definition. Separate definition and reference, preserve coverage, conflict and provenance. Hash canonical allowlisted content (not raw XML); hash is not authenticity. Use tested offline SHA-256 available in the supported browser or a small reviewed bundled implementation if needed; no runtime network dependency.

**State and storage:** immutable/revisioned in-memory snapshots with bounded explicit imports. Review is bound to profile/revision/candidate set; stale review requires re-review. Validate candidate before atomic in-memory swap, build indexes, retain current state on failure/cancel. Explicit Save Catalog As JSON validates, serializes, reparses and checks normalized equivalence before Blob download with a safe revisioned filename; never overwrite input JSON/XML through the app. Track dirty changes and last requested export revision, not a fictitious confirmed disk save. Warn on replacement/profile switch/clear/close with unexported changes (browser close warning is best effort). Explicit reload of saved file is the persistence verification. Old downloads and backups are user-managed; no silent synchronization across tabs, no background writes, no disk locking/atomic rename guarantees. Divergent revisions must be reviewed before merge. Restore validates JSON, requires trust attestation, and uses the same transaction rules. Corrupt input leaves existing state intact. Removal/clear updates active data and indexes; user must export the new snapshot and manage older copies.

**Historical UI baseline (superseded by §11.4):** v0.2.0 retained the HTML Catalog mode alongside existing XML Explorer, with New/Open Catalog, Import XML, Review, Save Catalog As JSON, search, profile label, provenance, revision/dirty status and remove/clear/restore. Reuse canvas and inspectors through a read-only adapter from retained catalog records; graph edges only from verified stored evidence, unknown nodes/fields shown explicitly. No original XML is required to visualize stored supported dataflows or control steps. Catalog navigation opens catalog objects, not source editor lines. Never enable P1 mutation or XML export from JSON. Keep working XML and editing state separate from repository mutation. The active profile is shared across HTML modes in v0.2.1. No functional placeholder controls for unimplemented lineage.

**Suggested modules (adapt to actual repo):** `catalog/types`, `extract`, `identity`, `merge`, `index`, `schema`, browser `catalogFiles`, UI `CatalogExplorer`, `ImportReview`, `CatalogInspector`. Use existing framework and tests; no parallel application, database or required new dependency.

### 11.3 Active reference repository — v0.2.1 (retained contract)

```mermaid
flowchart TD
  A[Approved XML exports] --> B[Existing import review]
  B --> C[Active reference snapshot]
  D[Portable JSON] <-->|Explicit open / save| C
  C --> E[Scoped lookup and coverage]
  E --> F[Select and review context package]
  F --> G[Approved external AI workflow - manual]
  G --> H[Working XML - explicit open]
  H --> I[Existing parser and local resolver]
  E --> J[Deterministic validator and schema overlay]
  I --> J
  J --> K[Graph, Query inspector, issue navigation]
  K --> L[Manual correction / authorized native BODS testing]
  L -->|Approved export only| B
```

**App state and lifecycle.** Lift the existing catalog session state above the mode switch; do not create separate competing catalogs. Keep `activeProfile`, catalog revision/fingerprint, working XML identity/revision and validation results separate. Activation of an approved JSON snapshot, import/remove/clear/profile switch and working XML open or applied edit invalidate/recompute results. Index once per approved revision. Cache derived results only in memory, keyed by document revision plus active profile/revision; discard stale async results. Clear overlays when profile is unloaded. Preserve viewer tabs, zoom and edit state; no hidden repository write on validation, viewing, mode switch or context preparation. Show not checked/checking/complete/incomplete states and coverage. A new browser session needs explicit catalog open; do not promise auto-load or auto-save.

**Lookup API.** Use typed `lookup(kind, qualifiedIdentity, profileId)` returning matched record plus provenance/coverage or missing/ambiguous/conflict/unsupported. Never search all profiles or unqualified labels to establish identity. Do not treat a withheld database discriminator as a wildcard: accept a unique compatible logical tuple only where scope evidence establishes identity; otherwise report unknown. Reuse existing indexes and canonical normalized fingerprints for explicit definition comparison, distinguishing identical retained content from full XML equality. Build external-reference inventory from supported XML structures; keep local graph/alias/variable scopes separate. No fuzzy automatic rebinding or global column matching.

**Validation and fallback.** Resolve local definitions/ports first for actual document structure; independently check external references against the catalog. A new local definition may satisfy a local call but does not prove existing deployment. Compare local explicit metadata with catalog rather than overwrite it. Build a read-only schema overlay on the derived view model for missing upstream schemas, with exact source evidence, profile, revision, coverage and provenance; remove on invalidation. Never change DOM, original bytes, serialized output, native AST, edge identities or edit authorization. Inspect only supported structured expression references and verified local scopes; unknown AST/withheld text stays unverified. Type comparisons require evidenced compatible representation and constraints; unknown or complex inference is not an error. No general expression compiler. See METADATA_CATALOG_SPEC.md §11 for result/status and readiness semantics.

**Diagnostic contract (conceptual).** `ValidationIssue { code, status, severity, referenceKind, qualifiedRef, documentId, documentRevision, objectId, nodeId?, fieldId?, clause?, catalogProfileId?, catalogRevision?, matchedRecordId?, coverage?, safeMessage, suggestedAction }`. Use actual repository types. Stable issue identity is scoped to reference occurrence, not global label. Aggregate distinct reference counts and occurrence counts separately. Navigate only to verified current object/field; reveal catalog definition using its own identity. No stale editor ranges or fabricated source locations. Show explicit missing prerequisite actions: inspect trusted match, import approved metadata, correct working XML using existing tools, or create/validate in BODS outside the app.

**Context builder.** Reuse approved catalog records, not working XML or raw XML export. Search/select by scoped identity and include explicit dependency closure for supported relationships only; preview added dependencies, unresolved/withheld items, coverage, size and per-record provenance. Bound traversal and prevent cycles; no expansion across profiles. Output a separate versioned minimized JSON reference package (optionally copy a reviewed compact text summary), not a catalog backup or BODS import artifact. Use allowlisted schemas, safe names and approved retained expressions only. Redact/omit unsafe data before review and final serialization; block on uncertain policy. User explicitly confirms permitted transfer; no network or AI integration. Include instructions to use exact references and mark missing items as prerequisites, not invent syntax. A package cannot be opened as trusted catalog merely because it is JSON.

**Registration.** Route approved BODS exports after native testing through existing import review, with explicit source/retention attestation and conflict choices. Working XML never auto-promotes. Provide recheck on commit, new snapshot revision and explicit Save Catalog As JSON. Actual BODS object creation, permissions and validation remain external.

**Compatibility.** Actual saved artifact has `schemaVersion: 1`, `profileId`, `profileLabel`, `revision`, `updatedAt`, `records`, `conflicts`; each record has `content`, `fingerprint`, `sources`. Preserve actual runtime contract and validate existing JSON. Do not force conceptual types in earlier docs onto saved files. Rebuild derived indexes/validation on load; do not persist results, working XML, context selection/preview state or raw source paths in the repository. Explicitly exported, authorized context packages are separate files. If a schema change is genuinely required, add explicit validated migration preserving records, trust/coverage and original file. No database, new runtime, VS Code API or network. UI refactor is limited to the approved §11.4 workspace. Proposed modules adapt to repo: `catalog/lookup`, `referenceValidation`, `schemaOverlay`, `contextPackage`, shared HTML state and issue panel. Keep common parser compatible with the extension without adding extension features.

### 11.4 Unified repository workspace — v0.2.2 (current increment)

The standalone viewer hosts one tab strip with working and reference views. The working view stays mounted when a reference tab is active. The shell owns the active repository, selected context IDs, and reference tabs. The catalog controller owns file requests, approval dialogs and snapshot transactions. Tree groups and direct-use lookups are rebuilt from validated canonical definitions and scoped occurrence indexes. Profile switches clear reference selection, and revised records invalidate affected child tabs. The original XML editor remains isolated from reference schemas.

WORKSPACE_DESIGN_SPEC.md defines exact layout, interactions and WS-01–18. Replace separate full-page mode toggles with one shared shell, not a rewrite. The approved scope is one working document and multiple reference/working-object tabs. Preserve current XML editor, viewer and validation components. Proposed module boundaries adapt to actual source: `workspace/WorkspaceShell`, `RepositoryTree`, `ObjectTabs`, `Inspector`, `ProblemsDrawer`; `catalog/treeProjection`, `catalog/relationshipIndex` and existing lookup/validation/context functions. No new UI framework required.

```text
Approved catalog snapshot (canonical typed records, existing JSON)
  -> scoped identity index + forward/reverse reference index
  -> derived tree groups + canonical record views
Working XML (original DOM/bytes + existing view model/editor)
  -> working references + validation/readonly schema overlay
Both models -> single HTML workspace -> active tab + inspector + problems
Approved imports only -> transaction -> new catalog revision -> refresh indexes/checks
```

Keep one app-level reference state; tab keys include source kind, exact scoped record or working object identity and relevant version. Track per-tab selection/viewport separately from original DOM editor state. Invalidation on profile/revision/document changes cannot silently rebind stale tabs or checks. Profile changes never modify working XML; working XML replacement preserves catalog. No automatic writes; derived tree/indexes and UI state in memory only. Explicit dirty guards for working and reference modifications. Derived group and unresolved reference are not trusted definition kinds. Use actual record IDs for context, where-used and issue navigation, not displayed labels.

Audit extraction/roundtrip first. Observed compiled v0.2.1 project branch maps `DIJobRef` to null names; authorized reference XML has direct `DIJobRef/@name` (21 references across two projects). Repair extraction subject to existing allowlist, test explicit member links/unresolved cases and document observed path. Old snapshots lack these values: require approved reimport rather than guessing. Validate table qualified identity/field order, coverage and safe expression representation, step/node/edge retention and provenance. Keep flat canonical JSON schemaVersion 1 when possible; no nesting duplicates solely for display, no automatic migration or redaction relaxation. Rebuild direct reverse reference index per approved revision; separate exact resolved occurrences, missing/ambiguous and unsupported. Direct where-used uses same resolver as validation/context. No transitive lineage.

Desktop shell uses resizable/collapsible independently scrolling panes, tree and real tabbed canvas/inspectors; keyboard and narrower viewport behavior per workspace spec. Lazy tree expansion and bounded search/where-used views; measure before adding dependencies. Keep same single-file packaging/CSP, existing browser storage rules, no catalog integration into VS Code. Acceptance requires actual built UI visual inspection with synthetic fixtures in addition to functional regression tests; report blocked browser/screenshot gates explicitly.

## 12. Test architecture and performance

- Use small synthetic fixtures covering each supported shape and negative cases. Keep a reviewed expected edge list separate from resolver implementation. The primary/secondary reference counts in XML spec are compatibility targets, not a substitute for verified edge correctness. Raw references are not committed.
- Unit-test parse, exact port resolution, missing and ambiguous references, duplicate names in distinct scopes, hierarchy cycles, unknown nodes, field/projection pairing, mapping text and clauses. Test DTD/malformed/wrong-root handling, XML-escaped strings, markup injection, masked metadata and no execution.
- UI/browser tests: object tree expand/navigate, canvas selection and fit, all output fields accessible, Query tabs, long expressions, safe copying, original file unchanged. Test direct file launch with network disabled. Add P1 transaction and semantic preservation tests only when starting editor milestone.
- Proposed targets from PRD: primary file opens within 3 seconds and selected flow within 1 second on designated laptop. Record browser, machine, fixture size and timings; no benchmark has been performed. Profile before adding workers or virtualization. If necessary use lazy view-model derivation, indexed searches and active-flow rendering. Workers are optional and must work in single-file offline deployment; DOMParser is not assumed available in a worker.

### 12.1 Catalog testing

Use METADATA_CATALOG_SPEC.md acceptance tests for exact scoped identity, duplicates/conflicts, partial imports, sanitized JSON serialization, open/save/reopen across sessions and HTML locations, read-only graph reconstruction without XML, cancellation, stale review, bad JSON, removal and backup/restore. Use synthetic fixtures and authorized references only. Test actual standalone file:// HTML with networking disabled, including Blob download and re-open, and record large-export timings and managed-browser limitations. Run shared-core/linked-preview regression checks where available; do not introduce or package a new VSIX. No benchmark or test success is asserted here.

### 12.2 Repository integration testing

Execute RR-01–20 in METADATA_CATALOG_SPEC.md and retain MC regressions. Test both opening orders (XML then repository, repository then XML), multiple working files, profile/revision changes, stale/cancelled results, missing external versus new local definitions, coverage conflicts, exact alias scope, read-only overlays, existing export-policy failures, bounded context selection, sensitive-marker exclusion and explicit approved registration. Verify compatible saved schemaVersion 1 reload and offline file:// full workflow; no external AI call is needed for tests. Test from synthetic fixtures; run real approved references only in authorized environments. Record timings and actual browser results, not assumed success.

## 13. Milestones / release gates

| Milestone | Deliver | Gate |
| --- | --- | --- |
| 0.1.0 | Safe import, inventory, tree, offline build | Internal checkpoint for FR-01–04 foundations |
| 0.1.1 | Resolver, graph, control flow, navigation | Internal checkpoint for graph and reference identities |
| 0.1.2 | Query, datastore, table and node inspectors, search/copy | First usable delivery. FR-01–14, 29 Queries and 1,568 fields, plus managed-browser acceptance |
| 0.1.3 | Limited editor, reset, Save As | FR-15–20; native isolated validation for each supported pattern; otherwise keep read-only |
| 0.1.4 | Linked read-only VS Code preview | VSCODE_EXTENSION_SPEC.md; initial user trial reported, full acceptance unverified |
| 0.2.0 | Trusted local catalog (HTML-first) | Existing foundation; MC-01–16 regression |
| 0.2.1 | Repository-driven development (HTML only) | Existing build; RR-01–20 regressions |
| 0.2.2 | Unified repository workspace and direct where-used | WS-01–18 + RR/MC regressions |
| 0.2.3 | Extended object and transform inspection | Standalone working XML projection |
| 0.2.4 | Data Flow annotations and SQL and Case inspectors | Synthetic fixtures, local XML compatibility and standalone regression |

The v0.2.4 working inspection projection registers SQL schemas and Case switch ports in the existing two-pass resolver. Annotations use their own per-flow data and layout. SQL uses the Script viewer's read-only code component. Case schema derivation is confined to its inspector. The base model for the repository, mapping transactions and XML export retains its existing scope. Further repository work, broader mapping editing, lineage and visual building remain deferred.

## 14. Known limitations and open decisions

Native SAP import and managed-browser acceptance are not evidenced in the supplied documents. User reports initial VS Code extension usage is satisfactory; full acceptance and actual repository implementation are not independently verified in this revision. The supplied v0.2.0 JSON demonstrates saved metadata; full import/save/reopen, graph, security, performance and managed-browser acceptance are unverified. Repository integration and context/validation tests are pending implementation. Browser download completion and arbitrary file access are not guaranteed; explicit reopen is required to verify persistence. Complete Project membership, explicit joins, GROUP BY, parallel/conditional variants, expression typing and downstream metadata synchronization remain fixture-driven investigations. Source table metadata can be missing. Layout is generated, not native Designer coordinates. Library versions, corporate approvals (including VSIX installation), deployment testing, supported edit grammar and performance must be confirmed. This architecture defines proposed choices; `PRD.md` governs product scope and `BODS_XML_SPEC.md` governs observed XML evidence. Update all affected documents/tests when changing a verified assumption.
