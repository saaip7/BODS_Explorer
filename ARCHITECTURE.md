# BODS Explorer — Technical Architecture

| Item | Value |
| --- | --- |
| Revision | 0.3 |
| Status | v0.1.3 offline viewer with experimental direct mapping corrections. Native and managed-browser verification pending |
| Product scope | `PRD.md` revision 0.3 |
| XML evidence | `BODS_XML_SPEC.md` |
| Developer instructions | `AGENTS.md` |

## 1. Architecture objective

Build a small, browser-only application that previews exported SAP Data Services XML. Optimize for accurate visual inspection, not for recreating the BODS runtime or implementing a general ETL language. The first usable release is read-only (P0). Limited mapping replacement and Save As belong to the separately gated P1 extension.

Development uses Node.js on the personal laptop. The production artifact is one self-contained HTML file for an approved corporate browser. No Node.js, server, database, SAP connection, AI API, authentication, or external assets are required at runtime. Corporate approval and actual managed-browser testing are still required. The optional VS Code Desktop host is deferred until after the standalone MVP; it must reuse the core and must not change the initial runtime or release gates.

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
| Packaging | `vite-plugin-singlefile` or verified equivalent | Single offline HTML deliverable |

Pin compatible dependency versions at setup and commit the lockfile. Do not add Tailwind, shadcn, ELK, Zustand, CodeMirror, Electron/Tauri, database, worker or backend by default. Add dependencies only to solve a demonstrated problem. Package versions are intentionally not specified here; confirm compatible versions during setup.

React Flow and Dagre are the requested stack. The current workspace cannot reach the npm registry and has neither package in its local caches. The canvas and layout consume a library-independent graph, allowing the requested libraries to be introduced once the packages are available. Tests use Node's test runner and jsdom from the existing lockfile.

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

All processing through Save As stays in the browser. Native BODS validation is manual and external. No input XML is shipped with the application. No expressions, scripts, SQL, file paths or connection parameters are executed or automatically followed.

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

This is a suggested initial structure, not a requirement to create empty files for later milestones. Start with parse, types, a simple explorer and tests. Split modules only when useful. Keep XML logic independent of React and React Flow. Avoid global singletons and unnecessary abstraction layers. Keep file picking, byte reading and download/save operations at the browser host boundary; pass bytes and callbacks to the shared app. Do not directly couple reusable canvas/inspector components or parser modules to browser file pickers, downloads or VS Code APIs. Use simple functions/props; no second host, extension scaffold, monorepo or generalized plugin interface during MVP.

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

Use DOM APIs to retrieve direct children and decoded attribute values. Do not interpolate untrusted strings into CSS selectors, HTML or JavaScript. Never inject XML into live document DOM. A reasonable configurable file-size guard may be introduced if profiling warrants it; do not silently truncate. Clear workspace on close/reload. No autosave, analytics or localStorage.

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

Use React state or a reducer for workspace, selected object/node/field, selected Query tab, search and graph viewport. Object selection drives the displayed view. Job/Workflow: top-to-bottom; dataflow: left-to-right; optional orientation toggle. Render only the active graph and selected inspector. Node drag changes positions in view state, not XML. Disable connect/delete/reconnect interactions. Search local indexes and route matches to the correct object. Support keyboard focus and Enter; status bar shows file/version, warnings, read-only or dirty status. Do not implement persistent project tabs or multi-file workspaces in MVP.

## 8. P1 limited mapping editing and release criteria

P1 is not a general expression compiler. Permit replacement of an existing Query output expression only when source field, projection, UI metadata and any required duplicate representation are verified, and the edit category has passed native BODS testing. Initially direct qualified column references, string/numeric constants and NULL are candidates; other expressions view-only. No field rename, type change, join/filter edit, loader edit or topology change.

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

Treat XML and its text as untrusted. Render text with React escaping, never `dangerouslySetInnerHTML`; no eval, dynamic code execution, network access, opening referenced paths, remote fonts or external images. Use an allowlist for metadata presentation; exclude database configuration, credential payloads, endpoints, user IDs, file paths, loader pre/post SQL and sensitive literals. Do not offer a raw XML pane or unsafe copy action by default. If expression/script sensitivity cannot be determined, withhold the affected text and indicate why. Local offline does not equal corporate approval. Use approved sanitized fixtures only on personal devices; avoid actual exports in Git, prompts, builds or test logs. Do not implement bypasses for managed policies.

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

Use npm scripts for `dev`, `build`, `test` (non-watch for CI) and typechecking. Integrate the existing four Markdown files into the scaffold, not overwrite them. Run `npm run build`, verify dist contains one HTML file with embedded JS/CSS/icons and no external assets, and open directly under `file://` in Edge/Chrome with network disabled. Inspect network activity (no attempted remote requests), file input, navigation, copy fallback and P1 download when enabled. Test actual corporate browser with IT approval, do not assume local scripts, downloads or clipboard are allowed. Dev server on localhost is not required at runtime. Build from clean source using `npm ci` and lockfile; distribute only reviewed artifact via approved channel.

### 11.1 Deferred deployment option — VS Code Desktop (proposed v0.1.4)

This is a later host for the same application, not a second product. The initial standalone HTML deliverable and all P0/P1 acceptance tests remain mandatory. Do not install VS Code extension dependencies or implement this section before the approved extension milestone.

Proposed minimal design:

- Bundle a small TypeScript extension host using the VS Code Extension API; register a command to open an explicitly selected local BODS XML file in a Webview. A read-only custom editor / Open With integration may be added if useful; do not register a default handler for every XML file.
- Host obtains bytes from the selected local file or explicitly selected local editor document, with a clear distinction between saved and unsaved content if both are eventually supported. Send data to the Webview using validated message types; reject nonlocal or unapproved input. Never follow references to file paths or execute XML. The shared browser DOMParser/XMLSerializer logic remains in the Webview, not the Node extension host.
- Reuse React, React Flow, Dagre, the object tree, Query inspector, XML parser, resolver and diagnostics. Use a separate Webview bundle if required by its resource loading and content security policy; do not assume the HTML bundle can be embedded verbatim. Bundle all assets locally, use restricted `localResourceRoots`, `asWebviewUri` for packaged resources, and a restrictive CSP (nonce-based scripts, no remote connections, no unsafe eval). Validate every host/Webview message and only allow necessary operations.
- The first extension is read-only: no automatic file writes, watchers, persistence of XML, raw XML panel, arbitrary filesystem access or command execution. Native VS Code text editor can be used separately for approved files. Refresh, source navigation and native editing integrations are deferred. Later mapping export must use explicit Save As to a new file, with the same semantic diff, sensitive-export policy and native BODS test gates as HTML. Never overwrite originals.
- Develop/package on the personal laptop using Node.js/npm and, when the milestone is approved, `@vscode/vsce` or an approved equivalent. Produce a privately distributed `.vsix` with all required dependencies and assets. The installed VS Code Desktop extension host supplies its runtime; no separate Node.js, npm, Python, local web server or online AI is needed on the corporate laptop. Do not assume permission to install VSIX or publish to the Marketplace.

Proposed future layout (illustrative only; retain the existing `src/` core):

```text
src/                    # shared engine and React UI
  adapters/browser.ts   # browser-specific file operations, if needed
  adapters/vscode.ts    # Webview message bridge, later
extension/              # later only
  package.json          # extension manifest and supported VS Code version
  extension.ts          # command / Webview host
  webview/              # packaged UI assets
```

Extension acceptance: confirm corporate IT approval and target VS Code Desktop version; install the reviewed VSIX offline via an approved channel; open an approved XML without external runtimes or network; verify the same node/edge counts, hierarchy and Query inspection as HTML; verify CSP, no telemetry/remote requests, no unauthorized reads/writes, sensitive metadata filtering, no XML persistence, and safe handling of malformed input. Record actual tests and known limitations. A blocked VSIX or incompatible VS Code version does not invalidate the standalone MVP. No extension implementation or packaging test has been performed.

## 12. Test architecture and performance

- Use small synthetic fixtures covering each supported shape and negative cases. Keep a reviewed expected edge list separate from resolver implementation. The primary/secondary reference counts in XML spec are compatibility targets, not a substitute for verified edge correctness. Raw references are not committed.
- Unit-test parse, exact port resolution, missing and ambiguous references, duplicate names in distinct scopes, hierarchy cycles, unknown nodes, field/projection pairing, mapping text and clauses. Test DTD/malformed/wrong-root handling, XML-escaped strings, markup injection, masked metadata and no execution.
- UI/browser tests: object tree expand/navigate, canvas selection and fit, all output fields accessible, Query tabs, long expressions, safe copying, original file unchanged. Test direct file launch with network disabled. Add P1 transaction and semantic preservation tests only when starting editor milestone.
- Proposed targets from PRD: primary file opens within 3 seconds and selected flow within 1 second on designated laptop. Record browser, machine, fixture size and timings; no benchmark has been performed. Profile before adding workers or virtualization. If necessary use lazy view-model derivation, indexed searches and active-flow rendering. Workers are optional and must work in single-file offline deployment; DOMParser is not assumed available in a worker.

## 13. Milestones / release gates

| Milestone | Deliver | Gate |
| --- | --- | --- |
| 0.1.0 | Safe import, inventory, tree, offline build | Internal checkpoint for FR-01–04 foundations |
| 0.1.1 | Resolver, graph, control flow, navigation | Internal checkpoint for graph and reference identities |
| 0.1.2 | Query, datastore, table and node inspectors, search/copy | First usable delivery. FR-01–14, 29 Queries and 1,568 fields, plus managed-browser acceptance |
| 0.1.3 | Limited editor, reset, Save As | FR-15–20; native isolated validation for each supported pattern; otherwise keep read-only |

Later work: optional VS Code Desktop packaging (0.1.4, see §11.1) after MVP; multiple-file import and more transform coverage (0.2), broader mapping editing (0.3), comparison/lineage/impact analysis (0.4), visual builder (0.5+). These are not current implementation commitments. Keep UI simple; no refactor for hypothetical future features.

## 14. Known limitations and open decisions

No native SAP import or actual browser deployment has been performed. Complete Project membership, explicit joins, GROUP BY, parallel/conditional variants, expression typing and downstream metadata synchronization remain fixture-driven investigations. Source table metadata can be missing. Layout is generated, not native Designer coordinates. Library versions, corporate approvals (including VSIX installation), deployment testing, supported edit grammar and performance must be confirmed. This architecture defines proposed choices; `PRD.md` governs product scope and `BODS_XML_SPEC.md` governs observed XML evidence. Update all affected documents/tests when changing a verified assumption.
