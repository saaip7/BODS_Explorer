# BODS Explorer — Local Reference Repository (Metadata Catalog)

| Item | Value |
| --- | --- |
| Specification revision | 2.0 — 13 December 2026 (repository-driven workflow; supersedes 1.1) |
| Current implementation target | v0.2.1 |
| Status | v0.2.1 implemented in the standalone HTML. See the repository acceptance results for pending checks |
| Host | Existing standalone HTML application, offline via file:// |
| Companion documents | PRD.md rev 0.6, ARCHITECTURE.md rev 0.6, AGENTS.md, BODS_XML_SPEC.md, VSCODE_EXTENSION_SPEC.md |

## 1. Purpose

The existing v0.2.0 catalog is a useful storage/browsing foundation but not yet a single development reference. The user wants infrequent initialization/maintenance from approved real BODS exports and daily use of the same metadata both before AI-assisted generation and when opening generated XML. v0.2.1 makes the catalog an active **Local Reference Repository** for the selected environment/repository snapshot. Keep the existing HTML and JSON, rather than introducing a database or replacing the viewer. The VS Code extension remains a lightweight linked preview.

A reference repository is authoritative for approved imported metadata within its profile, not a live SAP repository. It contains metadata, not business rows or runnable object definitions. It cannot prove live existence, completeness, authenticity or native XML validity. Trust is user attestation of source and authorization; hashes establish retained content integrity, not authenticity. Native BODS import/validation remains separate.

## 2. Scope and roadmap

| Version | Scope |
| --- | --- |
| 0.2.0 (existing foundation) | Approved XML extraction, portable JSON, profile isolation, browse/search, graph reconstruction, import review, backup/restore/removal; retain MC-01–16 |
| **0.2.1 (current)** | **Active reference repository throughout XML review, automatic scoped reference validation and schema fallback, selected AI context preparation, explicit approved post-validation updates** |
| 0.2.2 | Reverse where-used, dependency analysis |
| 0.3+ | Advanced edits, comparison, lineage, impact analysis and builder |

The essential selected AI context export formerly planned for 0.2.3 is included now. Deliver all v0.2.1 checkpoints together. No SAP/SQL connectivity, actual data rows, AI API/agent, automatic repository synchronization, database server, multi-user access, arbitrary filesystem access, visual XML creation, new native edit patterns, full expression compiler, new VSIX, or advanced lineage. Existing viewer, editor and export safeguards remain. JSON is not a lossless native XML representation.

## 3. User workflow — repository setup and maintenance

The following v0.2.0 workflow remains supported. In v0.2.1 the profile remains active when switching into XML Explorer; routine use requires only opening the saved JSON once per browser session, not reimporting source exports. See §11 for the new complete daily workflow.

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

## 4. Interface — baseline and integrated workspace

Preserve the existing browsing/management interface described below. Add an always-visible active repository status and access to Prepare AI Context / Reference Checks from the XML Explorer. Keep working XML and reference definitions distinct internally, but allow direct navigation between them. See §11.

Reuse current HTML UI components and layout conventions. Retain the Metadata Catalog mode alongside XML Explorer; keep the current XML viewer/editor and its open tabs intact. No new VS Code view or command. Implement functional reference checks in this milestone; do not add placeholder advanced dependency/lineage tabs.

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

## 7. JSON contract — existing snapshot compatibility

The conceptual types below document design intent, not a migration requirement. The actual supplied v0.2.0 snapshot uses schemaVersion 1 and a `records` array with `content`, `fingerprint`, `sources`, plus envelope `profileId`, `profileLabel`, `revision`, `updatedAt`, `conflicts`. Reuse its runtime schema. Do not change field names or types merely to match these examples; preserve coverage states and prior saved JSON. Validation results and context exports are derived, separate artifacts, not catalog records.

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
- **Active state:** one profile in memory; rebuild per-kind and scoped identity Maps, dependency and search indexes from the approved records. Keep working XML/edits separate from trusted catalog records; both use a shared active profile for read-only lookups in v0.2.1. New profile/switch/open asks before discarding unexported changes. Clear catalog on page close/reload unless the user reopens saved JSON.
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

## 11. v0.2.1 — Repository-driven ETL development (current implementation)

### 11.1 Daily workflow and activation

The repository is the long-lived reference; each working XML is a separate development artifact. Setup uses the import/review/save process in §§3–10. One approved snapshot per environment/repository profile is active during a browser session. Opening another XML or switching modes must not reset the active reference repository. A new browser session still requires explicit Open Catalog JSON; no assumed auto-load, localStorage/IndexedDB or silent filesystem access. Updating the HTML must not require reimporting existing compatible metadata. Keep catalog revision, provenance, coverage and selected profile visible in XML Explorer and context preparation. No catalog loaded means preview available, reference checks not run.

Daily cycle:

1. Open the existing saved reference JSON (or initialize it once from approved exports). Check profile and snapshot age. Import recent approved changes only when needed.
2. **Prepare AI Context:** search/select required datastores, source/target tables, reusable dataflows/jobs/workflows, file formats and custom functions. Preview exact retained fields/types and relevant supported dependency definitions, unresolved references and withheld details. Export a small approved reference package plus generation constraints; use it with the data definition/business rules and separately approved known-good XML templates in the authorized AI workflow. Never automatically send anything to AI.
3. **Open Working XML:** automatically run supported reference checks against the active repository. Opening XML before the repository is also supported: checks run once the reference repository is activated. Inspect matched, missing, invalid, ambiguous, new, changed and unsupported items. Navigate to nodes, fields, conditions or call sites. Missing source schemas may be displayed from exact compatible catalog records with provenance.
4. **Resolve prerequisites:** correct the generated XML through existing supported tools or manually in an approved editor; import metadata of an existing object omitted from the snapshot; for genuinely new required tables/datastores/dependencies, create and validate them in native BODS using the approved process. A missing reference does not itself authorize creating it. New local definitions are candidates; never mark them as existing deployed definitions. No automatic object creation, XML rewrite, native import or execution in this app.
5. **Recheck:** changing working XML, applying an existing supported mapping correction, loading another profile or approving repository updates reruns checks. Keep unsupported/unknown items visible. Review local structural diagnostics and native BODS validation separately.
6. **Register approved definitions:** after authorized native validation, export the approved objects from BODS, explicitly review/approve import, commit new reference revision, and Save Catalog As JSON. Reuse the same import conflict and retention safeguards. Opening, validating or saving a generated XML never promotes it into the repository. Reopen latest saved snapshot in a later session and reuse it for the next task.

### 11.2 Integrated UI and practical status

Reuse the current XML Explorer, catalog browse UI, canvas and inspectors. Do not require a new workspace framework or redesign unrelated screens. Make the active repository a session-level service, not state owned exclusively by the catalog tab. Suggested compact toolbar:

```text
BODS Explorer | Open XML | Repository: DEMO_TEST / r4 | Prepare AI Context
Reference checks: 4 matched, 1 not registered, 1 new, 2 unverified | Recheck
Object tree / canvas / Query inspector  | Reference issues / trusted definition
```

Expose actions to Open/Manage Repository, select context, inspect matched definition, import approved references, and recheck. Keep the user in XML review when opening an issue or returning from a catalog inspector; preserve selection/viewport where feasible. Display working XML and reference records with visibly distinct provenance. Add contextual node/field indicators and a consolidated filterable issue list; show matched items and all unresolved categories, not only errors. Count distinct dependencies and reference occurrences separately so totals are understandable. A missing prerequisite must be visible even if the graph is otherwise well formed. No artificial status indicators that are disconnected from actual validator output. Do not label a document as BODS-valid.

### 11.3 Reference resolution and validation rules

Use existing parser evidence and scoped identities, never regex-only global name scanning. Build an inventory of supported actual reference occurrences plus explicit working definitions. Inspect database source/target logical datastore and qualified table refs, file-format refs, Project membership and typed Job/Workflow/Data Flow calls, supported transform/custom function references, and structured Query column/variable references (including supported WHERE/ORDER BY and other clauses where parser evidence exists). Built-in BODS functions are not necessarily catalog objects; only check against a verified built-in set or explicit supported custom-function definitions. Unknown function/AST forms and references hidden in unsupported script/SQL/lookup syntax are unverified, not automatically invalid or silently accepted. Do not treat arbitrary strings as references. Do not change BODS_XML_SPEC.md grammar without positive fixtures.

Resolve local nodes/ports, alias bindings, variables and definitions in their own scope first. Cross-file catalog lookup verifies external identities, never substitutes unrelated same-named outputs or invents graph edges. A local definition can resolve a call inside the document while remaining a new/changed repository candidate. The full identity includes active profile, kind, exact name and qualified owner/datastore/table (and approved discriminator if needed); missing identity components are not wildcards. Do not infer completeness from counts, template tables or import presence. Unique matching must be justified by available scope evidence; withheld discriminator, duplicate identity or unresolved conflicts can prevent a definitive match. Do not consult other profiles automatically. A datastore reference inferred from table metadata is not an actual datastore definition. Do not create trusted stubs from references.

Check explicit working definitions independently of reference availability. Compare normalized retained content and coverage, not raw XML or session IDs. Report identical retained definition, changed/conflicting retained definition, new candidate, or insufficient comparison evidence. A changed working definition may be an intentional edit, not automatically invalid. A complete relevant schema may prove a missing column invalid; a partial schema cannot. Compare known compatible types, sizes, precision/scale and nullability only with supported evidence. Unknown type coercion or expression semantics remain unverified. Avoid claiming all mappings, joins, lookup calls or target constraints are semantically valid. Existing structural diagnostics and P1 export restrictions remain independent and mandatory.

| Result status | Meaning and expected action |
| --- | --- |
| Matched / verified | Unique approved snapshot definition supports this specific identity or field check; show profile, revision, source and coverage. Not proof of live existence or full mapping validity. |
| Not registered | External dependency has no matched approved definition in this profile. Investigate: import existing approved metadata, correct reference, or create/validate a genuinely missing prerequisite in BODS. Not proof of nonexistence. |
| Invalid | A supported local rule or sufficiently complete, relevant, compatible, conflict-free approved definition proves a contradiction. Correct working XML or review stale metadata. |
| Ambiguous / conflict | Multiple compatible candidates, conflicting definitions or unresolved identity. Require review; never choose one silently. |
| Unverified / unsupported | Insufficient, partial, stale, withheld or unsupported evidence; cannot establish result. Show reason and needed evidence. |
| New definition | Explicit working definition has no registered definition; pending native validation and approved registration. Check its own dependencies separately. |
| Changed definition | Working definition differs from registered retained metadata. Show meaningful differences/coverage; review intended change; no silent replacement. |
| Not checked | No active reference repository or checks not yet run for current document/revision. Never present as success. |

Readiness is distinct from existence and XML/native correctness: show required missing/invalid/conflicting references as **action required**, unverified coverage as **review required**, and new/changed objects as **pending approval/validation**. If supported checks are matched with no unresolved relevant issues, say **supported reference checks matched**, not ready for production or guaranteed import. Explicitly disclose unsupported coverage. Local new definitions supplied in the same XML may satisfy local structure, but their deployment state is pending. Missing external dependencies remain visible until approved metadata is available or working XML no longer references them. Do not impose a global prohibition on generating new objects or block ordinary preview. Existing P1 export policy remains unchanged; do not introduce new write capabilities or use catalog matches to bypass it.

### 11.4 Read-only missing-schema overlay

For missing source/target schema details in the working view, look up exact approved compatible table definitions and label `Catalog reference — profile/revision/source/coverage`. Respect local output/input ports and alias bindings. Preserve explicit local schema as authored and flag discrepancies rather than merging fields silently. Do not use partial data to imply completeness. Never modify the XML DOM, original bytes, AST, serialized file or stored repository through fallback. Do not infer Merge output schemas, missing aliases or edges from catalog metadata. Existing mapping edit authorization remains based on its previously verified local evidence and export policy, not catalog fallback alone. On catalog switch/removal/conflict or document change, invalidate overlays and results. Recheck without reopening the working XML.

### 11.5 Prepare AI Context — selected reference package

The package is a separate portable data artifact, not a catalog backup or native BODS XML. It must be useful before AI generates XML. Allow search by object/column and selection by exact qualified identity; group selections by kind and profile. Support choosing explicit source tables, target tables, existing reusable ETL definitions and relevant custom functions/file formats. Include fields in original order, safe types/constraints, known coverage, actual approved references and safe retained mapping/condition summaries for selected ETL definitions. Include required dependency definitions via a bounded, cycle-safe traversal of evidenced relationships, with explicit review of automatically suggested additions; allow deselection, and report omitted/unresolved dependencies. Never resolve ambiguous objects by name or traverse into another profile. Do not fabricate absent target schemas or function signatures. New planned objects may be described as requested prerequisites, not trusted definitions.

Preview the exact proposed package, records, dependency additions, missing/withheld items and size. Require explicit authorization for retained metadata and any intended transfer; local approval is not external sharing approval. Export only the selected minimum necessary allowlisted metadata; omit unsafe text, secrets, private infrastructure and raw XML; block if policy cannot be established. Default to metadata, not raw scripts or SQL. Use existing retained expressions only when safe and approved. Preserve safe logical references; if anonymization/withholding prevents exact matching, declare the limitation rather than invent names. No outbound API requests, automatic clipboard transfer or AI invocation. User explicitly downloads JSON; optionally copy a reviewed text summary/prompt. Include a machine-readable and human-readable rule that AI must use exact registered references, distinguish existing objects from new requirements, report missing metadata, and follow supplied verified BODS construction templates instead of inventing syntax. Business rules and DD are external inputs, not inferred from schemas.

Illustrative synthetic package envelope (adapt to actual types, not a replacement catalog schema):

```json
{
  "packageKind": "bods-reference-context",
  "schemaVersion": 1,
  "profileLabel": "DEMO_TEST",
  "catalogRevision": 4,
  "definitions": [
    {"kind":"table","identity":{"datastore":"DS_DEMO","owner":"STAGING","name":"T_DEMO"},"fields":[{"name":"ID","datatype":"VARCHAR","size":"10"}],"coverage":{"fields":"complete"}}
  ],
  "unresolvedReferences": [],
  "constraints": ["Use exact approved names and fields.","Report missing prerequisites; do not invent existing objects.","Use verified XML templates and validate in BODS."]
}
```

Include approved per-record source provenance/coverage in real output and warn that retained metadata is not full native XML grammar. Reject context packages in Open Catalog JSON; they are intentionally partial and cannot assert trusted backup status. No requirement for automatic AI retrieval of local files, prompt integration, or full catalog transfer. A future external AI workflow can consume the package manually; validation is deterministic and local.

### 11.6 Revision and transaction behavior

One active reference snapshot and separately held working document(s). Recompute validation/overlay on XML open/replacement or applied edits, activation/import/update/remove/clear/switch of repository. Bind results and context preview to exact document revision and/or active profile/revision; discard stale results and require re-review of stale package. Use existing import transaction and validated versioned snapshots; no hidden metadata writes during checks, context export, preview or mode switch. On failure preserve last valid catalog and original XML; clear obsolete validation rather than claiming a current pass. No auto-saving working XML or automatic storage of validation reports. Reuse existing JSON schemaVersion 1 and its actual field representation; migrate only with explicit tested compatibility if genuinely necessary. A portable JSON snapshot remains authoritative for its selected imported context, and the user manages files/backups. Native BODS remains authority for actual creation, live state and import validity.

## 12. Security and deployment

- Preserve PRD NFR-01–12, existing export policy and native mapping gates. The metadata-only exception permits approved catalog snapshots/backups and separately reviewed authorized minimized context exports; it does not authorize persisting working XML or relaxing display/transfer restrictions.
- All metadata may be confidential even without business rows. Only approved local processing/retention; sanitize fixtures for personal development. Do not embed catalog records or corporate XML in the HTML, VSIX, source repository, test fixtures, documentation, screenshots, logs or unapproved prompts. Only separately reviewed and authorized minimized context may be provided to an approved AI workflow. No telemetry, network, dynamic download, SAP connection, SQL execution or untrusted command handling.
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

## 14. v0.2.0 functional acceptance checklist (retained regression baseline)

| ID | Acceptance test |
| --- | --- |
| MC-01 | Open existing standalone HTML via file://; switch to Metadata Catalog; create a profile or explicitly open a JSON; no automatic file access or registration. |
| MC-02 | Select one/multiple XMLs; optional folder mode only if supported, with multi-file fallback. Preview selected sources, bound input, cancel without changing catalog. |
| MC-03 | Explicit approved-source and retention attestation before in-memory commit. Normal XML viewer/editing never alters trusted metadata. |
| MC-04 | Extract actual supported definitions and qualified ordered table schemas into normalized JSON-safe records; distinguish definitions, references and withheld/unsupported data. |
| MC-05 | Browse meaningful contents of Project/Job/Workflow/Data Flow/Datastore/Table/file-format/function records. Reconstruct supported flow nodes/edges and Query inspectors read-only from JSON without original XML; no guessed graph or fields. |
| MC-06 | Search objects/columns, filter kind and selected profile, follow exact cross-import catalog dependencies. Ambiguous/unresolved references visible; catalog browsing is independent of the new read-only working-XML overlay. |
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

## 15. v0.2.1 functional acceptance — Repository-driven development

These are the current release gates. MC-01–16 above remain regression requirements; do not treat previously generated artifacts as proof that all tests passed.

| ID | Acceptance test |
| --- | --- |
| RR-01 | Open existing schemaVersion 1 catalog JSON through approved load/attestation, preserve profile, records, provenance, coverage and conflict states; do not force reimport or silently migrate. |
| RR-02 | Load repository once, open working XML, switch modes, open another XML; same active profile/revision remains available. Open XML first then catalog also triggers checks. No catalog shows not checked. |
| RR-03 | Automatic checks on open/applied supported edit/catalog activation or mutation; manual Recheck works. No stale results after revision/profile switch, clear/remove, invalid load or document replacement. |
| RR-04 | Match exact logical datastore, qualified table and file-format references using approved definitions; missing datastore definition is not inferred from a table reference. |
| RR-05 | Resolve actual Job/Workflow/Data Flow calls and evidenced Project membership across imported exports; distinguish missing reference from definition; no phantom objects, cycles or guessed call links. |
| RR-06 | Check supported Query column references against correct upstream scope and aliases, including supported clause references; same field in another table/flow cannot satisfy a missing reference. Unsupported/withheld syntax remains visible. |
| RR-07 | Missing external reference shows not registered with action; absent column in an evidenced complete relevant schema is invalid; partial/unknown schema is unverified. No conclusion of live nonexistence from absence. |
| RR-08 | Handle same names across owner/datastore/kind/profile, ambiguous/withheld identity and unresolved conflicts without choosing arbitrary matches. No cross-profile fallback. |
| RR-09 | Distinguish new local definitions, changed definitions, identical retained metadata and insufficient comparison coverage; check dependencies separately. A new local call can resolve locally without claiming native deployment. |
| RR-10 | Read-only schema overlay for exact compatible missing metadata with catalog provenance. Explicit local schema not replaced; report conflict and remove obsolete overlays on revision changes. XML original bytes/DOM, edges and edit eligibility unchanged. |
| RR-11 | Supported known type/size/precision/scale/nullability contradictions reported where evidence supports them; unknown conversions and complex expression semantics stay unverified. No global type-inference claims. |
| RR-12 | Visible active profile/revision and check status; filterable issue list, matched/unknown/new/changed indicators, correct distinct/occurrence counts and issue navigation to exact working object/node/field and registered definition. No false all-clear. |
| RR-13 | Missing prerequisite workflow links to approved import or explicit action to correct/create in native BODS. App does not auto-create, auto-correct, register drafts or execute objects. Recheck after approved import. |
| RR-14 | Before-generation context selection of actual registered tables/objects and supported dependency definitions; bounded cycle-safe closure, review additions, identify missing/withheld/conflicting refs, preserve profile isolation and per-record provenance/coverage. |
| RR-15 | Export a minimized, separately versioned, reviewed context JSON containing exact selected approved definitions/fields/types, constraints and unresolved references. Optional copy action is explicit. Context not native XML or trusted backup; reject it in catalog loader. Stale preview requires review. |
| RR-16 | Security: context and catalog export allowlists, explicit source/retention/transfer approval, no raw XML/credential/secret markers, sensitive paths or infrastructure, no automatic upload/AI/network. Reject malformed/prohibited XML or JSON and unsafe data; original files unchanged. |
| RR-17 | End-to-end approved registration: after simulated authorized BODS validation in synthetic tests (real validation only with actual authorized evidence), import approved export through review, handle duplicates/conflicts, save revision, reopen JSON and verify newly matched refs. Ordinary working XML never changes trusted state. |
| RR-18 | Existing standalone XML viewer/graph/Query inspector/limited editor and P1 export safety regressions; catalog fallback does not authorize unsupported edits or prohibited exports. VS Code shared-core behavior unchanged; no new VSIX. |
| RR-19 | Test supported large reference exports and multiple working documents, record import/index/validation/context/search timings and memory, use bounded work and usable UI, no silent truncation. Profile before adding dependencies/workers. |
| RR-20 | Run actual repo typecheck/tests/build, then offline file:// Chrome/Edge end-to-end: open saved catalog, prepare/export context, open XML, automatic checks, issue navigation, approved import and recheck, save/reopen updated JSON, existing viewer regression. No AI network needed. Record actual results, limitations and pending managed-browser/native gates; deliver single standalone HTML. |

Use small synthetic fixtures for exact scopes, missing/partial schemas, template table coverage, duplicate definitions, changed/new local objects, same-name columns across inputs, cross-export missing workflow, unsupported AST, stale revision, failed import/download and context package tampering. Check prohibited secret-marker absence in snapshots/packages/logs/build and no mutations from validation/overlay. Run authorized compatibility files only in the approved environment. The supplied v0.2.0 saved catalog has schemaVersion 1, 20 records (12 tables, 4 file formats, 3 dataflows, 1 job), no database datastore/project/workflow definitions, 56 nodes and 48 edges across the 3 flows. It retains partial table coverage and omits standalone CABN/CAWN definitions; it is a useful compatibility and negative test, not a complete baseline of repository existence. Do not distribute its contents as a fixture. Verify exact identity counts, not only totals. Use a separate synthetic schemaVersion 1 fixture for development. No benchmarks or browser/native tests are asserted by this specification revision.

## 16. Implementation sequence and handoff

One release, not separately accepted partial deliveries:

1. Inspect actual repo, parser, catalog schema and existing v0.2.0 source/tests. Establish regression baseline and compatibility with portable saved JSON. Lift active catalog state to app level; retain existing UI and storage.
2. Implement typed scoped lookup, working reference inventory, definition comparison, coverage-aware result states, automatic recheck lifecycle and read-only missing schema overlay. Add issue navigation and actionable missing prerequisites. Test no writes and stale invalidation.
3. Implement selected context preparation/export with dependency review and safe transfer guardrails. Connect approved registration/update workflow and recheck. Keep repository management usable and existing edit policy unchanged.
4. Complete RR-01–20 and relevant MC-01–16 regression tests; run actual single-file offline HTML, verify compatible JSON reopen and full development cycle, report actual test results, supported coverage, known limits and blockers. Do not claim native BODS validation or managed deployment success without evidence.

**Definition of done:** I can initialize and save my approved BODS metadata once, explicitly reopen that same reference repository on a later session, select useful trusted definitions for AI generation and export the reviewed context, open generated XML and automatically see which dependencies match, which are missing/unverified, which definitions are new or changed, and where the issues are. I can inspect compatible catalog schemas without altering XML, correct or arrange required objects in native BODS, explicitly import approved definitions, recheck and save the revised reference repository. This complete before-generation / after-generation / approved-registration workflow works in the existing offline HTML; no database, server, additional runtime, AI connection or new VS Code extension. Preserve P0/P1 and native validation gates. No advanced editing, reverse where-used or lineage during this milestone.

## v0.2.1 repository acceptance results

| Coverage | Evidence and limitations |
| --- | --- |
| RR-01–03 | The frozen synthetic v0.2.0 snapshot reopens with its revision, provenance, records, coverage, and conflict summary intact. Bundled tests cover repository-first and working-file-first activation, mode switches, file replacement, and rechecks on approved import. The referenced saved corporate snapshot was unavailable in this checkout. |
| RR-04–09 | Tests cover exact datastore, table, and file-format identities, typed Workflow and Data Flow calls, scoped Query operands, partial versus complete field evidence, conflicts, and new and changed working definitions. Project job reference occurrences lack an evidenced identity attribute. Custom function bindings and cross-call variables remain unverified, even when an exact-name function record is available for inspection. |
| RR-10–13 | Tests cover read-only overlays, original bytes and DOM, edit eligibility, explicit local schema precedence, supported direct size/precision/nullability rules, view indicators, and navigation from findings to a working Query or approved reference. Unknown coercions and complex expressions require native review. |
| RR-14–16 | Tests cover selected context, suggested dependencies, cycles and limits, exact package preview, explicit transfer approval, secret exclusion, stale and tampered reviews, and rejection of context packages by the repository loader. |
| RR-17–18 and MC regressions | Bundled offline tests simulate approved registration. They cover recheck, a new revision, JSON reopen, catalog backup and restore, XML navigation, mapping changes, and export restrictions. No native validation was simulated as a pass. Extension packaging was outside this delivery. |
| RR-19 | One Node/jsdom run with 1,002 synthetic records and two working documents measured roughly 5 s for import, 45 ms to index, 8 ms for search, 20 ms for both checks, and under 1 ms to preview a 2.5 KB context package. Sampled heap rose 129 MiB. The two large authorized exports and the secondary Workflow reference were unavailable. |
| RR-20 | Typecheck, the standalone build, and automated tests ran. Edge exited during GPU initialization before the offline test page loaded. Real-browser file selection, downloads, and managed acceptance remain pending. The local primary XML passed the viewer, catalog round-trip, and reference checks. |
