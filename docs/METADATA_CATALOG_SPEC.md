# BODS Explorer — Local Metadata Catalog

| Item | Value |
| --- | --- |
| Specification revision | 1.0 — 13 December 2026 |
| Current implementation target | v0.2.0 |
| Status | Agreed direction; implementation and tests pending |
| Host | Existing VS Code Desktop extension, offline |
| Companion documents | PRD.md rev 0.4, ARCHITECTURE.md rev 0.4, AGENTS.md, BODS_XML_SPEC.md, VSCODE_EXTENSION_SPEC.md |

## 1. Purpose

BODS Explorer currently inspects individual exported XML documents. The user reports that the v0.1.4 VS Code extension is satisfactory in initial use, although extensive testing is still outstanding. The next goal is persistent knowledge of real, existing BODS objects so future generated XML can be checked against approved references rather than relying on AI assumptions.

The catalog stores metadata, not business data or a runnable copy of the repository. It represents imported snapshots: it cannot independently prove that an object still exists in a live BODS repository, that an export is authentic, or that generated XML will import/execute correctly. User attestation is the trust source. Native BODS validation remains required for XML changes.

## 2. Scope and roadmap

| Version | Deliverable | Scope |
| --- | --- | --- |
| **0.2.0** | **Local Metadata Catalog MVP** | Explicit trusted import, safe extraction, persistent JSON, browse/search, exact dependency lookup, import review, backup/restore/removal |
| 0.2.1 | Catalog-based validation | Check working references against catalog; coverage-aware diagnostics |
| 0.2.2 | VS Code diagnostics and autocomplete | Problems panel, source highlighting and context-aware suggestions |
| 0.2.3 | AI reference context export | Selected, minimized, approved sanitized metadata packages |
| 0.3+ | Advanced features | Expression editing, comparison, lineage, impact analysis and eventually visual creation |

Only v0.2.0 is authorized by this specification. Its internal checkpoints are not separate user-facing releases. Do not implement the future validators, autocomplete or AI export yet. No SAP/SQL connectivity, actual data rows, database server, AI runtime, automatic synchronization with BODS, multi-user access, visual XML editing or XML generation. Do not replace the existing standalone HTML or VS Code viewer. Catalog backup is an internal portable metadata format, not a BODS XML export or AI prompt package.

## 3. User workflow

1. Open an approved local VS Code workspace and select or create a catalog profile for the intended environment/repository. Use a safe logical label, not a connection string.
2. Choose **BODS Explorer: Import Trusted Metadata**. Select one/multiple local XML files, or a folder of XML exports. Folder mode lists candidates for review before reading them; non-recursive by default. Never watch a folder or automatically import from an open editor.
3. Parse selected files safely. Show inventory, missing definitions, withheld fields, duplicate/conflict groups, and proposed changes. Show source basenames only if approved; otherwise use opaque source labels. Invalid files are identified separately and never silently imported.
4. Explicitly confirm the intended profile, approved source provenance, local retention authorization and selected changes. Nothing is persisted before confirmation. A confirmation is not proof of native validity.
5. Open **BODS Explorer: Open Metadata Catalog**. Browse groups, search names/fields, inspect actual supported metadata and follow exact dependencies in the selected profile. Restart VS Code and verify the catalog is still available.
6. Import a newer approved export later; review conflicts and choose whether to retain or replace an active definition. An absent record in the later file does not delete an earlier record.
7. Export a metadata-only backup when needed, restore through a reviewed import, or remove selected records/clear the profile. Normal XML preview is always separate and does not change trusted state.

## 4. Interface

Reuse the current UI components and layout conventions. A separate Webview panel or existing extension view is acceptable; select whichever integrates most simply with the actual repository. Do not redesign the linked XML preview or hijack XML file associations.

```text
+------------------------------------------------------------------+
| BODS Metadata Catalog   Profile: DEMO_DEV    Import   Backup ...   |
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
| Counts of definitions and references separately; storage status   |
+------------------------------------------------------------------+
```

- Keep profile selection visible; switching profiles changes catalog data, never the open XML. Do not search across profiles by default.
- Search object type/name, qualified table name and available column names; filters by kind, schema, definition/reference and conflict status. Search may be case-insensitive for convenience; identity matching is exact and independent of search.
- Expand Datastore → owner/schema → table → columns, and Project → Job → Workflow/Data Flow where evidenced. Provide standalone groups for unattached objects. Distinct call sites and reused definitions are not duplicates. Avoid recursive cycle expansion.
- Detail view shows meaningful contents: table schema, call steps, flow nodes/edges, Query fields and safely retained mappings/clauses, dependencies, provenance and availability. Reuse existing inspectors/graph where practical; a structured node/step list with actual relationships is acceptable for this MVP if the graph needs unavailable content. No raw XML reconstruction from catalog records.
- Distinguish `Available`, `Reference only`, `Unknown/withheld`, `Unsupported`, `Conflict`, and `Missing in this profile` for browsing. These are not validation verdicts.
- Imported catalog records do not have a guaranteed live source location. Do not jump to stale line numbers or automatically open stored paths. Existing editor-to-visual navigation only uses current document/version ranges; catalog navigation opens the catalog definition instead.
- Empty state, import progress/cancel, clear errors, confirmation dialogs, keyboard access, both themes and narrow window layout. Do not display a success state for a failed commit.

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

Descriptions, mapping expressions, WHERE text, variable values and other free-form text may contain sensitive literals, SQL or identifiers. Default to withholding unreviewed free-form content. Retain only explicitly approved content that passes the allowlist/redaction policy; if safety cannot be established, omit the content and record availability as withheld. Do not persist raw scripts, raw SQL, paths, raw connection metadata or secrets even in otherwise trusted exports. A missing/withheld expression must not appear empty or complete. Safe structure can still be browsed. Never execute any of it.

Coverage is per definition and field group: `complete` (explicitly evidenced/attested for the supported scope), `partial`, `unknown`, `withheld`, `unsupported`. Default unknown where there is insufficient evidence. A table may have complete column names but incomplete key or nullability metadata; record separately. Counts, a successful parse, or a single export do not establish repository-wide completeness. Record import scope and whether definitions are explicitly present; no negative proof from reference-only records. Any future completeness attestation must be scope-specific and cannot override parser evidence of omissions/conflicts.

## 6. Identity, dependencies and trust

- Catalog is scoped to a workspace and an explicitly selected environment/repository profile. A profile ID is a safe opaque identifier with an approved display label. Profile assignment is intentional; do not derive environment identity from endpoint/credential values.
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

Snapshot envelope: `schemaVersion`, `profileId`, approved `profileLabel`, monotonic `revision`, `updatedAt`, typed active definitions, unresolved references, approved conflict summaries and provenance records. Keep conflict candidates in memory until the user decides; persistence of a safe alternative version is optional and not required. If a conflict remains unresolved, persist enough approved identity/hash/provenance information to mark it unresolved and request reimport, not an unreviewed full payload. A known conflict must not silently count as a definitive active match. Reference resolution is derived from the current snapshot, not a permanently stored boolean.

Canonical fingerprint: SHA-256 (bundled platform crypto) of canonical allowlisted semantic content, with deterministic key ordering and preservation of meaningful field/step/expression order. Exclude timestamps, provenance and transient IDs; include coverage states where they affect equivalence. Equal fingerprints indicate equal normalized retained content, not equal raw XML, authenticity or native correctness. Withheld information can make two raw definitions appear identical; describe them as identical retained metadata.

## 8. Storage mechanism

Choose one versioned JSON snapshot per profile as the simplest consistent transaction boundary. The earlier per-kind JSON file layout was illustrative; separate logical indexes do not require separate disk files. Use no SQLite, SQL Server, IndexedDB or service for this milestone.

```text
<ExtensionContext.storageUri>/bods-catalog/
  profiles.json                 # safe IDs, labels, schema version
  profiles/
    <opaque-profile-id>/
      catalog.json              # active validated snapshot
      catalog.previous.json     # optional last-known-good, same security policy
      catalog.tmp               # temporary candidate, never raw XML
```

Paths are illustrative and extension-owned. Require a local trusted workspace with a valid storage URI; if absent, prompt to open an approved workspace, not a silent global fallback. No automatic storage in repository source tree, Settings Sync, Webview localStorage, Git, or external directory. No shared/global catalog yet. Local filesystem permissions and corporate policy still matter; JSON is not encryption. Use opaque validated profile identifiers, constrain all paths within the storage root, and do not follow untrusted symlinks or XML-specified paths.

Host owns IO; the Webview receives only necessary view data. Serialize writes, use a revision check and verified exclusive ownership/locking across windows (or explicitly reject concurrent writers). Validate candidate and reread it before replacing the active file using a recoverable same-directory strategy tested on Windows. Never assume a rename alone is atomic across all filesystems. Retain a valid old snapshot if any step fails. Handle interruptions with explicit recovery of a validated last-known-good snapshot; corrupted/unsupported snapshots show a recovery error and are not overwritten or silently reset. All temporary/recovery data obey the same allowlist. Clean up temporary files safely; on removal/clear ensure stale recovery copies cannot restore removed records. External exported backups remain user-managed; do not claim forensic secure erasure.

Load schema version and verify structure, types, bounds, uniqueness, profile identity and fingerprints before use. Reject unknown incompatible versions; migrations are explicit, tested, non-destructive. Apply the same checks to backup/restore. Avoid prototype pollution and unsafe object keys; use Maps or safe records. Unknown fields must not be copied into persisted output. Rebuild in-memory indexes after successful commit. A failed/cancelled import cannot mutate active storage or UI trust state.

## 9. Import and merge algorithm

1. Host obtains files from an explicit native selection. Folder selection previews eligible `.xml` files, ignores non-XML, symlinks and unapproved nested paths. Apply configurable per-file, total byte and file-count limits; show reason rather than truncate. Process in bounded batches; cancellation leaves current snapshot unchanged.
2. Reuse existing safe parser (root, encoding, malformed XML, DTD/entity prohibitions). If browser DOMParser is used, parse in existing Webview or suitable local context and send only allowlisted candidate records to host. Do not add a second semantic parser without justification. No automatic reads of referenced files or paths. Never store raw input. Release imported XML memory once no longer needed.
3. Extract supported definitions and references, safe provenance and coverage. Validate strict runtime schema again at host boundary. Reject untrusted message-supplied paths, IDs, arbitrary write payloads or command execution. Bind a short-lived review ID to selected profile/revision/candidates and require explicit confirmation. Do not let arbitrary Webview events act as trust attestation.
4. Group by scoped identity. Compare normalized fingerprints with active records and duplicates within the batch. Review classifications: new, identical retained metadata, changed/conflicting, ambiguous identity, invalid/unsupported, reference only. Withheld content is visibly noted. No hardcoded sample names/counts.
5. Review conflicting records before commit. Default keep current active definition; unresolved conflicts remain visible and block definitive lookup. User may explicitly keep or replace with an approved complete candidate; partial new definitions cannot silently overwrite complete fields. Do not merge columns across snapshots in a way that creates a definition never observed. If scope is ambiguous, keep unresolved instead of creating a misleading qualified key. No deletion based on absence in an import.
6. On explicit approved commit, update active definitions, safe provenance and resolution state in one transaction. Duplicate identical records may accumulate distinct safe provenance without duplicate active objects. Reimporting the exact same retained record is idempotent for definition count. Stale review revision requires re-review. Show result counts and rejected files; an explicitly chosen valid subset may proceed only after clear review.
7. Rebuild per-kind and scoped identity Maps, dependency index and search data. Show exact qualified links and unresolved references. No network calls or native BODS import.

## 10. Backup, restore and removal

- **Export Catalog Backup**: explicit user-selected local destination and review; metadata-only schema, approved labels, coverage, fingerprints and provenance; no raw XML, credentials, raw scripts, source paths or working edits. Use new filename/confirm replacement of backup, never overwrite BODS XML. Restrict to authorized local destinations; not an AI context export.
- **Restore Catalog Backup**: treat JSON as untrusted, bound size and depth, validate schema and content, require approved provenance attestation and profile mapping. Review additions/conflicts using normal import transaction. Default merge; no silent profile replacement or automatic trust based on input flags. Unsupported versions, malicious content and corrupted files leave active catalog unchanged.
- **Remove Object**: confirm selected definition. Keep dependent definitions intact; recompute references as unresolved where relevant. No cascade deletion unless separately requested and reviewed. Remove affected stored content from active and extension-owned recovery artifacts.
- **Clear Profile**: confirm profile label and counts, remove its catalog data/recovery copies and reset indexes. Other profiles and external backups remain unchanged. No write to source XML files.

## 11. Future validator contract (design only; do not implement in v0.2.0)

v0.2.1 consumes a read-only scoped catalog lookup API. Verify exact working-document references, including datastore/table/column, typed calls, functions and file formats as supported. Resolve Query aliases against actual upstream scopes first; never look up an unqualified column globally. A local new declaration is not evidence of existing repository metadata. Do not interpret every string literal as an object reference. Unknown AST forms remain unsupported/unverified. Working definitions may be checked against the catalog but must not modify trust state.

| Verdict | Meaning |
| --- | --- |
| Verified | A uniquely resolved trusted snapshot definition supports the reference; show provenance/age, not a live existence guarantee |
| Invalid | A reference contradicts sufficiently complete, relevant and conflict-free trusted metadata (e.g. missing column in a verified complete schema), or supported local rules prove it wrong |
| Unverified | Missing/partial/stale/withheld/unsupported metadata, unresolved identity, ambiguous scope or conflict prevents a conclusion; absence alone is not hallucination |
| New object | A definition explicitly declared in the working XML, not registered as trusted; no approval inferred; still check its references and conflicts |

Do not assume all missing tables or jobs are invalid. A fresh export may be partial, stale or from a different environment. Distinguish reference mismatch, catalog conflict, unsupported syntax, and local XML error. Do not auto-correct references. v0.2.2 adds diagnostics with actual current source ranges and context-aware autocomplete; v0.2.3 exports only explicitly selected, minimized and approved sanitized reference context, never automatic upload. No AI required to validate.

## 12. Security and deployment

- Preserve PRD NFR-01–12, existing export policy and native mapping gates. This catalog-only persistence exception does not authorize persisting working XML or relaxing display/transfer restrictions.
- All metadata may be confidential even without business rows. Only approved local processing/retention; sanitize fixtures for personal development. Do not embed catalog records or corporate XML in the HTML, VSIX, repository, test fixtures, documentation, screenshots, logs or prompts. No telemetry, network, dynamic download, SAP connection, SQL execution or untrusted command handling.
- Keep existing CSP, bundled assets, constrained resource roots and host/Webview message validation. Validate every input both before review and before commit; no unrestricted IO or arbitrary commands from the Webview. No implicit source-path opening or output XML mutation. Keep file URI and editor source-range state only for currently open preview as before.
- Build/package on the personal development machine with existing Node/npm and VSIX tooling. Corporate laptop uses VS Code's extension host runtime; no separate Node/Python/npm/server/database. IT approval and actual installed VS Code version compatibility remain required. No Marketplace publication needed. Preserve existing browser build without importing Node/VS Code filesystem modules.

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
| MC-01 | Open an approved local workspace, create/select profile, open Catalog; no silent global fallback or auto-import. |
| MC-02 | Select one/multiple XMLs and an approved folder candidate list; cancel leaves catalog unchanged; bounded parsing with understandable errors. |
| MC-03 | Explicit approval review is required before persistence. Opening/editing a generated XML in normal preview never alters the catalog. |
| MC-04 | Extract supported actual definitions and qualified table schemas; count direct objects separately from references. Show unavailable/withheld/unsupported items accurately. |
| MC-05 | Browse Project/Job/Workflow/Data Flow/Datastore/Table/file-format/function records and their available meaningful details; exact recorded relationships, no fabricated hierarchy. |
| MC-06 | Search object/column names, filter kind and profile, follow exact dependencies across imported files; ambiguous/unresolved refs stay visible. |
| MC-07 | Identical reimport does not duplicate active definitions; changed/partial/conflicting imports require review, no silent replace/delete or invented merged schema. |
| MC-08 | Same table name in distinct owners/datastores and same objects in separate profiles remain separate; unknown/withheld key cannot authorize an ambiguous match. |
| MC-09 | Restart VS Code; metadata, safe provenance, coverage and conflict state persist; current preview source ranges and raw XML do not. |
| MC-10 | Reject malformed XML/DTD, malicious messages, bad JSON schemas, oversized input and unsupported versions; no secret or raw document in snapshot/temp/backup/log/build. |
| MC-11 | Simulate interrupted write, disk failure, corrupted snapshot, stale review and concurrent writer; preserve last valid state or explicit recovery, never silently reset. |
| MC-12 | Export approved metadata-only backup, restore with review/attestation, and verify exact active records and indexes. Bad backup causes no mutation. |
| MC-13 | Remove definition and clear selected profile with confirmation; dependent references become unresolved, other profiles/source files remain untouched; no stale recovery restores removed data. |
| MC-14 | Verify existing standalone file:// build and v0.1.4 read-only linked preview, two-way source navigation, unsaved-change handling and P1 export restrictions are unchanged. |
| MC-15 | Record large-export counts/timings and memory behavior; UI remains usable, import can be cancelled, no silent truncation. |
| MC-16 | Run existing and new tests/typecheck/build; F5 Extension Development Host and offline VSIX install/restart smoke test on supported Desktop VS Code. Report any environment gates not exercised. |

Synthetic negative fixtures: duplicate names across kinds/flows/profiles, same-named physical tables across owners/datastores, withheld database discriminator, reference-only workflow, conflicting snapshots, partial vs complete column sets, malicious credential-like attributes/free text, malformed XML, DTD, escaped text/Unicode, corrupted JSON, unsupported schema version, traversal/symlink attempts, invalid message payload, interrupted writes and repeated import. Check actual stored bytes (including temp/recovery/backup) for fixture secret markers. Verify no network and no source file modification. Do not claim support for an unknown construct just because it is counted.

Performance target is practical responsiveness, not a speculative benchmark. Test the 2.5 MB datastore and 13 MB dataflow exports on an approved machine; record elapsed import, restart load, search and memory. Propose initial search target under 200 ms for these indexed fixtures, subject to measurement. Show import progress, bounded batch/cancellation and paging/lazy rendering. Profile before adding workers or dependencies.

## 15. Implementation sequence and handoff

Internal checkpoints for a single v0.2.0 delivery:

1. **Foundation:** inspect current source and tests; typed catalog model, safe extractor, scoped IDs, coverage, lookup and synthetic fixtures.
2. **Storage and trust:** workspace profiles, versioned JSON, transactional recovery, import approval/diff and host bridge; tests for persistence, isolation, conflicts and security.
3. **Usable UI:** Catalog view, multi-file/folder import review, meaningful inspectors, search, dependency navigation, backup/restore and removal.
4. **Release:** complete MC-01–16, regression tests for HTML and linked preview, package inspected offline VSIX, run actual host tests where available, record limitations and update documentation.

Do not stop at checkpoint 1. Use existing source and build tooling; do not patch compiled HTML or create a new project. Suggested commands depend on the actual repo; use its existing test/typecheck/build/VSIX scripts. Deliver updated source, updated private `bods-explorer-0.2.0.vsix` (actual package name according to manifest), build/install instructions, tests actually executed and results, supported metadata types, known coverage limits, security/storage design and remaining environment blockers. Mark v0.2.0 complete only when acceptance evidence supports it. Preserve original P0/P1 native and corporate deployment gates.

**Definition of done:** I can register approved existing BODS metadata, close and reopen VS Code, browse/search actual registered definitions and inspect relationships from multiple exports, review a conflicting import, and safely back up/remove records. Opening AI-generated XML does not contaminate trusted metadata. Everything works locally, without a database or extra runtime. Full hallucination/reference validation is the next milestone, not a claim made by the catalog alone.
