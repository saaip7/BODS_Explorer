# BODS Explorer — Local Metadata Catalog

| Item | Value |
| --- | --- |
| Specification revision | 1.1 — 13 December 2026 (HTML-first; supersedes 1.0) |
| Current implementation target | v0.2.0 |
| Status | Standalone catalog implemented. See the acceptance results below for pending live-browser checks |
| Host | Existing standalone HTML application, offline via file:// |
| Companion documents | PRD.md rev 0.5, ARCHITECTURE.md rev 0.5, AGENTS.md, BODS_XML_SPEC.md, VSCODE_EXTENSION_SPEC.md |

## 1. Purpose

BODS Explorer currently inspects individual exported XML documents. The user reports that the v0.1.4 VS Code extension is satisfactory in initial use; extensive testing remains outstanding. The next goal is persistent knowledge of approved BODS object definitions in the standalone HTML application. The catalog supports global metadata search, browsing actual retained ETL flows, cross-export dependency navigation, and future working-XML validation, where-used analysis and lineage. Reducing AI hallucinations is one benefit, not the sole purpose. VS Code remains a lightweight linked preview, with no catalog changes in v0.2.0.

The catalog stores metadata, not business data or a runnable copy of the repository. It represents imported snapshots: it cannot independently prove that an object still exists in a live BODS repository, that an export is authentic, or that generated XML will import/execute correctly. User attestation is the trust source. Native BODS validation remains required for XML changes.

## 2. Scope and roadmap

| Version | Deliverable | Scope |
| --- | --- | --- |
| **0.2.0** | **Local Metadata Catalog MVP** | Explicit trusted import, normalized XML-to-JSON extraction, portable JSON save/load, browse/search, retained visual models, exact catalog dependency lookup, import review, backup/restore/removal |
| 0.2.1 | Cross-file resolution and catalog-based validation | Enrich working XML with exact approved missing metadata, clearly label provenance; check references with coverage-aware diagnostics |
| 0.2.2 | Where-used and object dependencies | HTML reverse dependency search and direct/transitive object relationship views |
| 0.2.3 | AI reference context export | Selected, minimized, approved sanitized metadata packages |
| 0.3+ | Advanced features | Expression editing, comparison, lineage, impact analysis and eventually visual creation |

Only v0.2.0 is authorized by this specification. Its internal checkpoints are not separate user-facing releases. Do not implement working-XML catalog fallback, future validators, reverse dependency analysis, autocomplete or AI export yet. No SAP/SQL connectivity, actual data rows, database server, AI runtime, automatic synchronization with BODS, multi-user access, visual XML editing or XML generation. Extend the existing standalone HTML without replacing the viewer/editor; preserve VS Code preview in maintenance mode. Do not deliver a new VSIX. Catalog backup is an internal portable metadata format, not a BODS XML export or AI prompt package.

## 3. User workflow

1. Open the standalone HTML directly in the approved browser and switch to **Metadata Catalog**. Choose **New Catalog** (safe environment/repository profile label and opaque ID) or **Open Catalog JSON** (explicitly select a previously saved snapshot). One active profile at a time; no automatic discovery of local files.
2. Choose **Import Trusted XML**. Select one or multiple approved local BODS XML exports using the browser file picker. Optional folder selection may list XML candidates if supported by the browser and allowed by policy; use multi-file selection as the guaranteed fallback. No implicit recursion, watch or registration of the XML already open in the viewer.
3. Parse and normalize selected files. Show actual definitions, references, omitted/withheld/unsupported data, coverage, duplicate/conflict groups and proposed changes. Use approved source labels only. Invalid files are identified separately; never silently import them.
4. Explicitly approve the destination profile, source provenance, authorized local retention and selected changes. Commit the reviewed records as one validated in-memory update. Show new/identical/changed/rejected counts. Nothing is written to disk automatically.
5. Browse definitions, search object/field names, open supported graph and inspector views reconstructed from catalog records, and follow exact dependencies within the profile. Original XML is not required for catalog viewing; graph details that could not be retained stay unavailable.
6. Choose **Save Catalog As JSON**. Validate and download a versioned, metadata-only snapshot with a new filename. The browser handles the save dialog/download destination. Keep the downloaded file in an approved local folder. Display active revision and last requested export revision; verify persistence by reopening the actual file. Do not claim a download is confirmed on disk.
7. On a later session or after replacing/updating the HTML file, use **Open Catalog JSON** to load the snapshot; validate schema, content and source attestation before activation. No browser origin storage is needed. Warn before discarding unsaved catalog changes or switching profile; working XML edit warnings remain separate.
8. Import newer approved XML later and review conflicts. Missing definitions in later partial exports do not delete existing ones. Export the updated JSON, keep an earlier snapshot as backup if authorized, or restore/merge an approved backup with review. Remove selected definitions or clear the active profile with confirmation. All existing downloaded files and original XML remain unchanged.

Example user-managed layout (not mandatory; no automatic path access):

```text
BODS Explorer/
  BODS_Explorer.html
  catalog/
    DEV_Catalog_r1.json
    DEV_Catalog_r2.json
    TEST_Catalog_r1.json
```

The same HTML can explicitly open any authorized compatible catalog. JSON is a portable metadata snapshot, not a native BODS XML import file or a lossless XML representation.

## 4. Interface

Reuse current HTML UI components and layout conventions. Add an explicit Metadata Catalog mode alongside XML Explorer; keep the current XML viewer/editor and its open tabs intact. No new VS Code view or command. Do not add functional-looking future Validation/Dependencies tabs until implemented.

```text
+------------------------------------------------------------------+
| BODS Metadata Catalog   DEMO_DEV   New/Open   Import XML   Save As |
| Search objects / columns ...           Last approved import ...  |
+-----------------------+------------------------------------------+
| Projects              | Selected object: qualified logical name  |
| Jobs                  | Definition / References / Provenance      |
| Workflows             |                                          |
| Data Flows            | Fields, types, mapping details if safe    |
| Datastores            | Related objects and resolution state      |
|   Logical datastore   | Coverage, conflict, withheld information  |
|     Owner / schema    |                                          |
|       Tables          | Open linked catalog definition            |
| File formats          |                                          |
| Functions             |                                          |
| Other / unresolved    |                                          |
+-----------------------+------------------------------------------+
| Definitions / references | Revision | Unsaved / export requested  |
+------------------------------------------------------------------+
```

- Keep profile selection visible; switching profiles changes catalog data, never the open XML. Do not search across profiles by default.
- Search object type/name, qualified table name and available column names; filters by kind, schema, definition/reference and conflict status. Search may be case-insensitive for convenience; identity matching is exact and independent of search.
- Expand Datastore → owner/schema → table → columns, and Project → Job → Workflow/Data Flow where evidenced. Provide standalone groups for unattached objects. Distinct call sites and reused definitions are not duplicates. Avoid recursive cycle expansion.
- Detail view shows meaningful contents: table schema, call steps, flow nodes/edges, Query fields and safely retained mappings/clauses, dependencies, provenance and availability. Reuse existing read-only canvas and inspectors for supported Data Flows and control structures from retained JSON records, including actual recorded edges. A structured list is a fallback only for unsupported/withheld graph details; an inventory alone does not meet acceptance. No raw XML reconstruction or mapping editor from catalog records.
- Distinguish `Available`, `Reference only`, `Unknown/withheld`, `Unsupported`, `Conflict`, and `Missing in this profile` for browsing. These are not validation verdicts.
- Imported catalog records do not have a guaranteed live source location. Do not jump to stale line numbers or automatically open stored paths. Catalog navigation opens the catalog definition instead. The existing VS Code editor-to-visual navigation is independent and unchanged.
- Empty state, import progress/cancel, clear errors, confirmation dialogs, keyboard access, existing supported themes and narrow window layout. Do not display a success state for a failed commit.

## 5. Metadata extraction and coverage

Use existing verified parser semantics and XML paths from BODS_XML_SPEC.md. Read direct root definitions; never promote references or nested expression children to standalone objects. Preserve only allowlisted structured fields; do not copy raw attributes or XML subtrees.

| Kind | Persist when safe and actually present | Do not infer / persist |
| --- | --- | --- |
| Project (`DIProject`) | Logical name, explicit membership refs | Execution order from membership, invented jobs |
| Job / Workflow | Name, typed calls/steps, nesting, declared variable names and types when approved | Script bodies, sensitive defaults, unknown branch semantics |
| Data Flow | Name, supported nodes, ports, resolved local edge evidence, dependency refs | Edges by element order, guessed links, native coordinates |
| Query (scoped child) | Ordered field/type metadata, input aliases, safe mapping text and verified clause/structured reference summaries when approved | Unverified pairings, executable expressions, sensitive literals |
| Database datastore | Approved logical name, safe type/category, associated table identities | Connection configuration, database/server names, credential payloads |
| Table | Approved datastore, owner/schema, logical table name, ordered columns, datatype/length/precision/scale/nullability, evidenced keys | Actual rows, invented columns, unapproved descriptions/identifiers |
| File format / Excel definition | Approved logical name, safe schema/format type, approved delimiter/header metadata when verified | Physical paths, file contents, credentials |
| Custom function | Approved name, evidenced safe parameter and return-type metadata, references | Raw function/script body, inferred return type |
| Other objects | Approved logical identity, type tag, safe references if supported | Unsupported internals, raw subtree |

Descriptions, mapping expressions, WHERE text, variable values and other free-form text may contain sensitive literals, SQL or identifiers. Default to withholding unreviewed free-form content. Allow safe structured direct references to be retained using the existing verified parser; present other eligible expression text for explicit approval under the retention policy. Retain only explicitly approved content that passes the allowlist/redaction policy; if safety cannot be established, omit the content and record availability as withheld. Do not persist raw scripts, raw SQL, paths, raw connection metadata or secrets even in otherwise trusted exports. A missing/withheld expression must not appear empty or complete. Safe structure can still be browsed. Never execute any of it.

Coverage is per definition and field group: `complete` (explicitly evidenced/attested for the supported scope), `partial`, `unknown`, `withheld`, `unsupported`. Default unknown where there is insufficient evidence. A table may have complete column names but incomplete key or nullability metadata; record separately. Counts, a successful parse, or a single export do not establish repository-wide completeness. Record import scope and whether definitions are explicitly present; no negative proof from reference-only records. Any future completeness attestation must be scope-specific and cannot override parser evidence of omissions/conflicts.

## 6. Identity, dependencies and trust

- Catalog is scoped to an explicitly selected environment/repository profile, independent of the HTML location or browser origin. A profile ID is a safe opaque identifier with an approved display label. Profile assignment is intentional; do not derive environment identity from endpoint/credential values.
- Named definitions: `(profileId, kind, exact logical name)` with additional approved scope components when required by evidenced format. Table: `(profileId, datastore, databaseDiscriminator?, owner/schema, table)`; database component may be an approved opaque discriminator rather than a private database name. If a database component is needed to distinguish candidates and is missing/withheld, do not choose arbitrarily. Use collision-safe tuples rather than concatenation with ambiguous separators. Never store sensitive raw identifiers solely to make matching easier.
- Query/node/column: identity scoped to owning definition, using evidenced names, paths or ordinal when appropriate. These are snapshot-local structural IDs, not permanent SAP IDs. A renamed or reordered child may not match the old child; do not invent stable lineage. No cross-file match by ordinal alone.
- Separate `Definition` from `Reference`. Reference records carry type, scope, known identity and resolution status; unresolved stubs never count as a trusted definition. A Data Flow call can point to an imported definition, but it does not create one.
- Resolve exact compatible candidates within one profile. Missing components are unknown, not wildcards; use the existing safe uniqueness rules only when evidence establishes compatibility. Preserve ambiguous and conflict states. Do not resolve by fuzzy similarity, bare table name or case folding. Search suggestions may be non-binding. Do not automatically modify working XML, graph edges or P1 edit eligibility.
- Trust requires explicit approved-import confirmation and safe provenance. Generated/working XML remains untrusted even if it is well formed. An approved newly created object may be registered after authorized native review, via the same explicit import process. Do not provide a one-click promotion of the current unvalidated XML. Backup restoration requires user confirmation of origin and profile; a serialized `trusted` flag or hash alone is not authority.

## 7. Proposed JSON contract

Use TypeScript strict and validate runtime JSON with small explicit validators or existing compatible tooling. This is a conceptual contract, not a required literal implementation. Use discriminated per-kind schemas, including nested field allowlists, rather than a generic arbitrary metadata bag.

```ts
type Coverage = 'complete' | 'partial' | 'unknown' | 'withheld' | 'unsupported';
type Kind = 'project' | 'job' | 'workflow' | 'dataflow' | 'datastore' |
  'table' | 'fileFormat' | 'function' | 'other';
interface CatalogIdentity {
  profileId: string;
  kind: Kind;
  parts: readonly string[]; // validated kind-specific tuple; safe values only
}
interface Provenance {
  importId: string;
  sourceLabel: string; // approved basename or opaque label, not absolute path
  importedAt: string; // ISO timestamp
  repositoryVersion?: string; // supported format version, not private repository ID
  productVersion?: string;
  attestation: 'approved-export' | 'approved-restored-catalog';
}
interface CatalogField {
  name: string;
  ordinal: number;
  datatype?: string;
  length?: number;
  precision?: number;
  scale?: number;
  nullable?: boolean;
}
interface CatalogReference {
  kind: Kind;
  parts: readonly (string | null)[]; // unknown components explicit
  relation: string; // validated enum of evidenced relations
  ownerChildId?: string;
}
// Each concrete definition has its own allowlisted structure.
interface TableDefinition {
  identity: CatalogIdentity & { kind: 'table' };
  fields: CatalogField[];
  keyFields?: string[];
  coverage: { columns: Coverage; types: Coverage; keys: Coverage; nullability: Coverage };
  references: CatalogReference[];
  provenance: Provenance[];
  fingerprint: string;
}
```

A Data Flow definition must retain enough JSON-safe structural data for the existing canvas and inspector: parent-scoped node IDs, node kind/tag/approved label, input/output port IDs and safe names, exact edges referencing existing node/port IDs, unresolved input records, ordered Query field/type metadata, approved mapping text and available clause/reference summaries, and physical table/file-format reference tuples. Store supported Job/Workflow step hierarchy and evidenced control relationships similarly. Validate all internal edge endpoints and preserve unknown/withheld states. Do not serialize session DOM references or native XML line positions; use a read-only view adapter with editing/export disabled. A catalog field's approved retained mapping text is not a runnable XML expression tree or proof of native compatibility.

Snapshot envelope: `schemaVersion`, `profileId`, approved `profileLabel`, monotonic `revision`, `updatedAt`, typed active definitions, unresolved references, approved conflict summaries and provenance records. Keep conflict candidates in memory until the user decides; persistence of a safe alternative version is optional and not required. If a conflict remains unresolved, persist enough approved identity/hash/provenance information to mark it unresolved and request reimport, not an unreviewed full payload. A known conflict must not silently count as a definitive active match. Reference resolution is derived from the current snapshot, not a permanently stored boolean.

Canonical fingerprint: SHA-256 (browser crypto when verified under file://; otherwise a reviewed small offline bundled implementation) of canonical allowlisted semantic content, with deterministic key ordering and preservation of meaningful field/step/expression order. Exclude timestamps, provenance and transient IDs; include coverage states where they affect equivalence. Equal fingerprints indicate equal normalized retained content, not equal raw XML, authenticity or native correctness. Withheld information can make two raw definitions appear identical; describe them as identical retained metadata.

## 8. Storage mechanism

Use one versioned portable JSON snapshot per environment/repository profile. No database, server, IndexedDB, localStorage catalog storage or required File System Access API. The app file remains self-contained; the catalog is an explicitly selected separate data file. A catalog is not embedded into HTML or the VSIX. This works without relying on browser origin-specific persistence or background local filesystem access.

- **Open Catalog JSON:** browser File API, user-selected local JSON only. Apply file-size/depth/record limits; strict runtime schema, nested allowlists, uniqueness, profile, coverage and canonical fingerprint checks. Reject malformed, corrupt or incompatible input without replacing active state. Require user attestation of provenance and local retention; do not trust a `trusted` flag/hash alone. Explicit tested non-destructive migrations only.
- **Active state:** one profile in memory; rebuild per-kind and scoped identity Maps, dependency and search indexes from the approved records. Keep current working XML/edits completely separate. New profile/switch/open asks before discarding unexported changes. Clear catalog on page close/reload unless the user reopens saved JSON.
- **Update transaction:** stage validated candidates against active revision, review conflicts, commit immutable snapshot only after explicit approval and complete candidate validation. Stale review cannot overwrite newer in-memory revision. On any parse/merge/validation failure, keep current active state. Revision increments for approved mutations; no partial writes or silent resets.
- **Save Catalog As JSON:** validate complete allowlisted snapshot, serialize via JSON.stringify, parse it again, verify schema and normalized semantic equivalence, then use Blob + browser download with a safe filename such as `DEMO_DEV_Catalog_r2.json`. Revoke object URLs when safe. Do not overwrite source files or automatically save into folders. Browser decides actual filename/destination; application cannot guarantee download completed, OS disk writes were atomic or user did not cancel. Show last export *requested* revision, offer explicit re-open verification, and warn about unexported changes. If download fails or is blocked, retain the active state and permit retry. No promise of automatic recovery after browser crash; last valid user-saved snapshot is the recovery point.
- **Backup / multi-session:** user keeps earlier versioned files as permitted; no background synchronization, cross-tab file locking or single authoritative on-disk path. Reopening an older or divergent revision is explicit; merging snapshots requires profile compatibility and conflict review, never silently replace or infer latest from filename. Treat restored JSON as untrusted data. Use Maps or safe records and reject unsafe keys/prototype pollution. No unrecognized attributes copied into snapshots. User-managed exports/backups may contain confidential metadata even without credentials; JSON is not encryption. Never commit, share or sync them without authorization.
- **Removal:** remove/clear from active in-memory state and recompute indexes; next explicit download reflects removal. Existing JSON files, old backups and source XML cannot be modified/deleted by this app. Clearly communicate this rather than promise secure erasure.

Keep `schemaVersion`, `profileId`, `revision`, safe provenance and coverage portable. The application must reopen a compatible snapshot even after the HTML moves to another folder or is replaced with a new compatible build. Optional browser storage or file handles may be evaluated only in a later authorized milestone with managed-browser testing.

## 9. Import and merge algorithm

1. Browser obtains explicitly selected File objects via file picker (`multiple`). Optional directory input may expose user-selected candidates; preview eligible XML, exclude unapproved nested entries and ignore non-XML. No programmatic path traversal, symlink resolution or reading unrelated paths; multi-file fallback mandatory. Apply configurable per-file, total byte and file-count limits; explain exclusions rather than truncate. Process in bounded batches; cancellation between files/phases leaves active state unchanged (do not promise interruption during synchronous DOMParser).
2. Reuse existing safe parser (root, encoding, malformed XML, DTD/entity prohibitions). Reuse browser DOMParser and existing parser/resolver, then project into normalized plain records. Do not add a second semantic parser without justification. Preserve only supported, safe visual model fields; never serialize the DOM as a generic object tree. No automatic reads of referenced files or paths. Never store raw input. Release imported XML memory once no longer needed.
3. Extract supported definitions and references, safe provenance and coverage. Validate strict runtime schema before review and again before commit. Reject unsafe keys, arbitrary unknown metadata, paths and executable content. Bind the review to selected profile/revision/candidates and require explicit confirmation via UI. No imported text or serialized flag can act as trust attestation.
4. Group by scoped identity. Compare normalized fingerprints with active records and duplicates within the batch. Review classifications: new, identical retained metadata, changed/conflicting, ambiguous identity, invalid/unsupported, reference only. Withheld content is visibly noted. No hardcoded sample names/counts.
5. Review conflicting records before commit. Default keep current active definition; unresolved conflicts remain visible and block definitive lookup. User may explicitly keep or replace with an approved complete candidate; partial new definitions cannot silently overwrite complete fields. Do not merge columns across snapshots in a way that creates a definition never observed. If scope is ambiguous, keep unresolved instead of creating a misleading qualified key. No deletion based on absence in an import.
6. On explicit approved commit, update active in-memory definitions, safe provenance and resolution state in one transaction. Mark the catalog changed; require explicit Save Catalog As JSON to persist. Duplicate identical records may accumulate distinct safe provenance without duplicate active objects. Reimporting the exact same retained record is idempotent for definition count. Stale review revision requires re-review. Show result counts and rejected files; an explicitly chosen valid subset may proceed only after clear review.
7. Rebuild per-kind and scoped identity Maps, dependency index and search data. Show exact qualified links and unresolved references. No network calls or native BODS import.

## 10. Backup, restore and removal

- **Save Catalog As JSON / Export Backup:** same validated metadata-only snapshot format. Use distinct revisioned filename or explicit backup name, with browser-managed download. No source XML overwrite, raw XML, credentials, source paths or working edits. This is not an AI context export. Save to authorized local storage only.
- **Open Catalog JSON / Restore Backup:** treat JSON as untrusted; bound size and depth, validate schema/content/fingerprint and require provenance/retention attestation. Normal Open explicitly activates the selected profile after discard warning. Restore/Merge into an active profile requires identity compatibility and explicit conflict review; no silent profile replacement or auto-trust based on serialized flags. Bad files leave active state unchanged.
- **Remove Object:** confirm selected definition; keep dependent definitions, recompute affected references as unresolved, no cascade deletion by default. Mark dirty and require a new JSON export to persist removal.
- **Clear Profile:** confirm profile label and counts, clear selected in-memory snapshot and indexes. Warn about unsaved changes and explain that other profiles, original XML and prior downloaded files/backups are untouched. Users manage old copies themselves; no claim of secure deletion.

## 11. Future validator contract (design only; do not implement in v0.2.0)

v0.2.1 consumes a read-only scoped catalog lookup API in HTML. It may resolve missing working-document schema or object metadata from uniquely matched approved catalog records, labeled with profile, provenance, age and coverage. Local explicit definitions are not silently overwritten. Conflicts or incomplete identity remain unresolved. This does not authorize new P1 edit patterns or change export restrictions. Verify exact working-document references, including datastore/table/column, typed calls, functions and file formats as supported. Resolve Query aliases against actual upstream scopes first; never look up an unqualified column globally. A local new declaration is not evidence of existing repository metadata. Do not interpret every string literal as an object reference. Unknown AST forms remain unsupported/unverified. Working definitions may be checked against the catalog but must not modify trust state.

| Verdict | Meaning |
| --- | --- |
| Verified | A uniquely resolved trusted snapshot definition supports the reference; show provenance/age, not a live existence guarantee |
| Invalid | A reference contradicts sufficiently complete, relevant and conflict-free trusted metadata (e.g. missing column in a verified complete schema), or supported local rules prove it wrong |
| Unverified | Missing/partial/stale/withheld/unsupported metadata, unresolved identity, ambiguous scope or conflict prevents a conclusion; absence alone is not hallucination |
| New object | A definition explicitly declared in the working XML, not registered as trusted; no approval inferred; still check its references and conflicts |

Do not assume all missing tables or jobs are invalid. A fresh export may be partial, stale or from a different environment. Distinguish reference mismatch, catalog conflict, unsupported syntax, and local XML error. Do not auto-correct references. v0.2.2 adds where-used and object dependency analysis in HTML using recorded exact relationships, with direction, coverage and cycle handling; v0.2.3 exports only explicitly selected, minimized and approved sanitized reference context, never automatic upload. No AI required to validate.

## 12. Security and deployment

- Preserve PRD NFR-01–12, existing export policy and native mapping gates. This catalog-only persistence exception does not authorize persisting working XML or relaxing display/transfer restrictions.
- All metadata may be confidential even without business rows. Only approved local processing/retention; sanitize fixtures for personal development. Do not embed catalog records or corporate XML in the HTML, VSIX, repository, test fixtures, documentation, screenshots, logs or prompts. No telemetry, network, dynamic download, SAP connection, SQL execution or untrusted command handling.
- Keep existing HTML CSP, bundled assets and safe text rendering. Validate every XML/JSON input before review and before commit. Only user-selected File objects and explicit Blob downloads; no implicit source-path opening, arbitrary filesystem access or output XML mutation. Existing VS Code CSP/message validation and source-range behavior remain unchanged.
- Build on approved development machine with existing Node/npm and Vite. Deliver one self-contained HTML file; no separate Node/Python/npm/server/database, internet or VS Code needed on the end-user machine. Test approved Chrome/Edge via file:// with networking disabled, including selection/download/reopen. Corporate approval and managed browser policy remain required. No new VSIX, Marketplace publication or Node/VS Code filesystem modules in HTML.

## 13. Reference evidence and tests

Counts below were verified by counting direct root definition tags in the supplied XML files on 13 December 2026. They are structural baselines, not a proof of trust, schema completeness or native acceptance. Use only approved local copies and synthetic equivalents. Do not commit or package the raw exports.

| Reference | Observed direct definitions / acceptance purpose |
| --- | --- |
| LIST_DS_20261211.xml | 1 DIDatabaseDatastore, 224 DITable; test actual qualified grouping and schema extraction |
| LIST_DF_20261211.xml | 2 DIProject, 24 DIJob, 0 DIWorkflow, 231 DIDataflow, 520 DITable, 10 DIDatabaseDatastore, 12 DIFlatFileDatastore, 3 DIExcelDatastore, 5 DIScriptFunction, 86 SDKTransform, 1 DISubVarStore, 1 DIR3Dataflow; test incomplete graph and large import, supported/unsupported kinds |
| staging_bener.xml | 1 Job, 1 Workflow, 7 Data Flows, 14 tables, 2 database datastores, 2 script functions; test nested calls and dependencies |
| CHARACTERISTICS_ALL.xml | 1 Job, 3 Data Flows, 12 tables, 4 flat-file definitions, no Project/Workflow/database datastore definitions; existing viewer baseline 29 Queries, 56 nodes, 48 edges, 1,568 fields; test reference-only and existing viewer regression |

LIST_DF contains no top-level Workflow definitions; references must not create trusted Workflow records. Its Project membership is represented by direct DIJobRef children; inspect the exact attribute/path and test before implementing specialized membership interpretation. DITable identity attributes observed: name, owner, datastore, database; never persist unapproved database identifiers. Additional tags remain unsupported until parser semantics are verified. Counts of accepted active catalog definitions can be lower than raw counts because of withheld/ambiguous identity, duplicates or unsupported records; show reasons and compare extraction counts separately.

## 14. v0.2.0 functional acceptance checklist

| ID | Acceptance test |
| --- | --- |
| MC-01 | Open existing standalone HTML via file://; switch to Metadata Catalog; create a profile or explicitly open a JSON; no automatic file access or registration. |
| MC-02 | Select one/multiple XMLs; optional folder mode only if supported, with multi-file fallback. Preview selected sources, bound input, cancel without changing catalog. |
| MC-03 | Explicit approved-source and retention attestation before in-memory commit. Normal XML viewer/editing never alters trusted metadata. |
| MC-04 | Extract actual supported definitions and qualified ordered table schemas into normalized JSON-safe records; distinguish definitions, references and withheld/unsupported data. |
| MC-05 | Browse meaningful contents of Project/Job/Workflow/Data Flow/Datastore/Table/file-format/function records. Reconstruct supported flow nodes/edges and Query inspectors read-only from JSON without original XML; no guessed graph or fields. |
| MC-06 | Search objects/columns, filter kind and selected profile, follow exact cross-import catalog dependencies. Ambiguous/unresolved references visible; no working-XML rebinding yet. |
| MC-07 | Identical reimport does not duplicate active definitions. Changed/partial/conflicting records require review; no silent replace/delete or invented merged schemas. |
| MC-08 | Distinct owners/datastores and separate environment/repository profiles stay isolated. Unknown/withheld identity cannot authorize ambiguous matches. |
| MC-09 | Save Catalog As JSON, close/reopen HTML and explicitly load saved JSON, including from a new HTML location. Restore same normalized records, provenance, coverage and conflicts; no raw XML or working edit state. |
| MC-10 | Reject malformed XML/DTD, unsafe JSON fields/keys, incompatible schema versions, corrupted or oversized files. No secret markers or raw XML in JSON/backup/log/build; no network. |
| MC-11 | Cancel import/merge, simulate stale review, serialization/validation failure and blocked/cancelled download. Active state and previous saved files stay intact; no false disk-save confirmation. Warn on unexported changes before profile/file replacement and best-effort close. Explicit reopen verifies persistence. |
| MC-12 | Export approved metadata-only backup, restore/merge with attestation and profile/conflict review. Validate exact records/indexes; bad backup leaves current state unchanged. |
| MC-13 | Confirm remove/clear, recompute unresolved references, export new revision and reopen it to verify removal. Other profiles, previous downloads and all source XML untouched; clearly explain old backups remain. |
| MC-14 | Existing offline XML viewer, graph, inspectors, experimental mapping edit and P1 export restrictions remain unchanged. Shared-core regression checks for v0.1.4 linked preview where available; no new extension features. |
| MC-15 | Record actual large-export import, JSON export/open, search and graph timings/memory; UI remains usable, bounded import cancellation between phases, no silent truncation. |
| MC-16 | Run current and new tests/typecheck/build; actual Chrome/Edge file:// network-disabled smoke test for XML import, catalog JSON save/reopen, visualization and legacy mapping export policy. Record managed-browser or extension regression gates not exercised. Deliver single-file HTML, not new VSIX. |

Synthetic negative fixtures: duplicate names across kinds/flows/profiles, same-name physical tables across owners/datastores, withheld database discriminator, reference-only workflow, conflicting revisions, partial versus complete columns, malicious credential-like attributes/free text, malformed XML, DTD, escaped text/Unicode, corrupt JSON, incompatible schema, unknown fields, prototype pollution, stale review, repeated imports and failed downloads. Verify serialized bytes for fixture secret markers, no network and no source file mutation. Verify graph edge identities as well as counts. Do not claim support from inventory counts alone.

Test the approximately 2.5 MB datastore and 13 MB dataflow exports using authorized copies on an approved machine. Record import, JSON size, save/reopen load, search, graph render and memory; proposed search target under 200 ms for indexed fixtures, subject to measurement. Use bounded batches, progress/cancel between files or phases, lazy/paged lists and active-flow rendering. A synchronous parser cannot be interrupted mid-call; do not promise that behavior. Profile before adding workers or dependencies. No benchmarks or managed-browser acceptance are claimed by these documents.

## 15. Implementation sequence and handoff

Internal checkpoints for one v0.2.0 HTML delivery:

1. **Foundation:** inspect actual repository, reuse parser/resolver and working canvas; typed normalized catalog records, safe extractor, scoped IDs/coverage and synthetic fixtures. Verify graph data can be rendered without DOM pointers.
2. **Import and trust:** bounded browser file selection, candidate extraction, profile isolation, schema validation, conflict review and transactional in-memory updates; portable JSON serialization/load and backup/restore tests.
3. **Usable UI:** Metadata Catalog mode, new/open/save JSON, import review, real searchable definitions, read-only catalog graphs/inspectors, exact dependency navigation, revision/export status, warnings, remove and clear. Keep current XML tabs/edits separate.
4. **Release:** complete MC-01–16, test actual single-file HTML via file:// offline with downloads and reopen, run existing viewer/editor and shared-core regression tests, inspect build and document known coverage/security/performance limitations.

Do not stop at checkpoint 1. Use existing source repository and build tooling; do not patch compiled HTML, create a separate application, implement future roadmap features or rebuild the extension. Use actual repo scripts for tests/typecheck/build. Deliver source changes, updated standalone single-file `BODS_Explorer.html` (or actual existing output filename), usage instructions, tests actually executed/results, supported metadata types, known coverage limits, security/storage design and remaining deployment blockers. Keep current P0/P1 and native validation gates. Mark implementation complete only when acceptance evidence supports it.

**Definition of done:** I can open the existing offline HTML, create/open an approved catalog, import one or several existing BODS XML exports, review and register metadata, save JSON, close the application and reopen that JSON in a later session. I can inspect actual supported object definitions, graphs, Query mappings and cross-import references without the original XML, search and handle conflicts, and save a revised snapshot or backup. Opening a generated XML for ordinary preview never contaminates trusted metadata. No extra runtime, database, server, extension or AI required. The VS Code linked preview and existing XML viewer/editor remain intact. Validation of working XML is the next milestone, not a claim made by the catalog alone.

## v0.2.0 implementation and acceptance

The implementation uses schema version 1 and opaque profile and source IDs. Each JSON snapshot carries approved logical names, provenance, coverage, and fingerprints of normalized definitions. Explicit database discriminators are withheld. Ambiguous physical identities and unresolved conflicts block dependency links. The importer retains verified direct column mappings, simple column-to-column predicates, and direct sort expressions. Literals, wrapper functions and other free-form expressions are withheld. Project job reference occurrences are shown with unavailable identity until an approved export establishes the attribute semantics. Excel formats and other unfamiliar definitions are listed as unsupported.

| Acceptance | Evidence |
| --- | --- |
| MC-01–03 | Bundled UI test created an isolated profile, selected multiple synthetic XML files, cancelled import and review, and required attestation. A file opened in XML Explorer stayed separate. Live file selection remains pending. |
| MC-04–08 | Automated tests checked typed extraction, schemas, direct mapping and condition retention, JSON-only canvases, scoped search, exact references, duplicate handling, conflicting revisions, and profile isolation. The authorized primary reference retained 56 nodes and all 48 scoped edges after JSON reopen. |
| MC-09–10 | Bundled offline tests downloaded a Blob and reopened its bytes in a fresh jsdom instance at a different HTML location. Tests rejected malformed XML, DTD, unsafe JSON keys, unsupported versions, oversized XML, corrupt fingerprints, and invalid graph references. Live browser downloads remain pending. |
| MC-11–13 | Tests exercised stale review rejection, cancellation, failed download, unsaved warnings, backup approval and merge, removal, clear, and revalidation. A download request leaves the disk save unverified. |
| MC-14 | Existing XML parser, graph, mapping and export regression tests passed. The standalone branch contains no tracked extension source, so this milestone did not rerun the linked preview. |
| MC-15 | The synthetic 13.16 MB fixture covered 730 tables with 42 fields each and 231 three-node Data Flows. XML size includes an inert padding comment. In one Node/jsdom run, extraction took 9.18 s, review and commit 1.29 s, JSON validation and export 1.25 s, reopen 0.65 s, search 7 ms after a 48 ms index build, and diagram layout 2 ms. The JSON measured 5.03 MB. Heap use at the final sample was 211 MiB above the starting sample. These are development measurements and do not measure browser paint or peak memory. The two large named reference exports were unavailable. |
| MC-16 | Typecheck, automated tests and the single-file build passed. Installed Chrome and Edge started but exited during GPU-process initialization before loading the test page. The actual network-disabled browser and managed-environment checks remain pending. |
