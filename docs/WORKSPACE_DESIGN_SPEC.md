# BODS Explorer — Repository Workspace Design Specification

**Revision 1.0 | Target: application v0.2.2 | 13 December 2026**

This specification is an implementation contract, not an inspirational mockup. It describes the required UI and behavior in text so the developer does not need screenshots from ChatGPT. Read with PRD and ARCHITECTURE revision 0.7, AGENTS.md, METADATA_CATALOG_SPEC.md revision 2.1, BODS_XML_SPEC.md and VSCODE_EXTENSION_SPEC.md. This document supersedes the separate-page layout of earlier revisions, but not their security, validation, persistence, XML editing or native acceptance gates.

## 1. Problem and evidence

The user reports that the v0.2.1 reference verification is useful but the catalog is still difficult to read and feels like a list of extracted records instead of a repository. The new increment must address information architecture, metadata fidelity and daily workflow together; a cosmetic restyle is insufficient.

Observed in supplied `index(4).html` (compiled bundle, not source repository): version v0.2.1; separate XML Explorer and Metadata Catalog mode buttons; `product-workspace` visibility conditional on mode; catalog-list with Records, Kind and Owner/schema filters; repository status bar, Prepare AI Context, Reference Checks and Recheck controls. These are useful foundations but not evidence of successful end-to-end tests. The catalog extractor maps project `DIJobRef` children to `{kind: "job", name: null}`. Actual `LIST_DF_20261211.xml` has two DIProject definitions with 21 direct DIJobRef children carrying `name` attributes. This is a concrete extraction gap, not a reason to fabricate project membership. Preserve the existing redaction/authorization policy when repairing it.

The supplied TEST schemaVersion 1 JSON has 20 definition records: 12 tables, 4 file formats, 3 dataflows and 1 job; no database datastore, project or workflow definitions. The table records include `content.table.datastore`, `owner`, `databaseWithheld`, `fields`, `coverage`, per-record fingerprints and source attestations. The separate qualified table records are appropriate. Flat storage is not itself a defect: the problem is the flat primary navigation and missing/partial metadata. The supplied catalog is not a complete environment inventory. Catalog changes that were not retained in the old snapshot cannot be reconstructed from it alone.

Do not reproduce private export contents in public documentation, source control, screenshots or fixtures. Examples below use synthetic identifiers. Test real supplied files only in an authorized environment. No live browser/native testing is asserted by this document.

## 2. Release scope

**One integrated HTML desktop workspace**, with a persistent-in-session active reference repository, hierarchical navigation, meaningful detail inspectors, tabs, direct validation/context actions, import/coverage management and basic direct where-used. Keep the current working XML viewer, canvas, query inspector, experimental editor, save/export guards, selected AI context builder, validation and JSON catalog compatibility. Reuse the current source repository; no replacement framework, database, server, AI API, native BODS connector or new VSIX. No general lineage, transitive impact analysis, advanced XML editing, object creation or automatic metadata promotion. v0.2.3 is for further dependency analysis after this release; the current release includes direct where-used so the UI is useful, not a placeholder.

## 3. Exact desktop layout

The following is a structural wireframe, not literal sample data to hardcode. At 1440 x 900 CSS pixels the application fills the viewport. No vertically stacked landing pages, oversized dashboards, repeated title cards, or full-screen mode toggle between XML and catalog. The toolbar, explorer, editor tabs, main content, inspector and problems drawer belong to the same shell.

```text
+------------------------------------------------------------------------------------------------+
| BODS Explorer   [Open XML] [Open Repository] [Import Metadata] [Save Repository] [AI Context]  |
| TEST / revision 7 / snapshot date / unsaved status       [Reference checks] [Recheck] [Manage] |
+-------------------------+------------------------------------------------+---------------------+
| EXPLORER                | [DF_NEW.xml * x] [TABLE_A (ref) x] [DF_OLD x]   | INSPECTOR           |
| [Search repository...]  | Repository / DS_DEMO / STAGING / TABLE_A       | Definition details  |
| REFERENCE REPOSITORY    |------------------------------------------------|---------------------|
| v Datastores (1)        | TABLE_A           Registered / partial schema  | Datastore: DS_DEMO  |
|   v DS_DEMO             | [Columns] [Keys] [Where Used] [Details]         | Schema: STAGING     |
|     v STAGING (2)       |                                                | Coverage: partial   |
|       TABLE_A           | #  Field      Type       Length  Nullable      | Source: approved    |
|       TABLE_B           | 1  ID         VARCHAR    10      No            | Revision: 7         |
|     > TRNSFRM (1)       | 2  NAME       VARCHAR    40      Yes           |                     |
| > Projects              | 3  VALID_ON   DATE       -       Unknown       | [Add to AI Context] |
| > Jobs                  |                                                | [Find in tree]      |
| > Workflows             | Main area: scrollable schema or actual canvas   | [View dependencies] |
| > Data Flows            | or Query editor; NEVER a generic summary only  |                     |
| > File Formats          |                                                |                     |
| > Functions             |                                                |                     |
| > Other / Unresolved    |                                                |                     |
|-------------------------+------------------------------------------------+---------------------|
| WORKING XML             | PROBLEMS (2) | [All checks] [Missing] [Conflicts] [Unverified]        |
| v DF_NEW.xml *          | Target TABLE_NEW  Not registered  [Reveal node] [Import approved]   |
|   > Jobs / Data Flows   | QR_MAP.NAME       Unverified      [Reveal field] [Inspect schema]    |
+-------------------------+----------------------------------------------------------------------+
| Offline / active profile TEST / catalog r7 / working XML dirty / reference checks incomplete  |
+------------------------------------------------------------------------------------------------+
```

Layout rules (proposed exact defaults, adjust only for usability while retaining structure):

- Header ~48 px, status/commands strip ~32 px, tab strip ~36 px, footer ~24 px. Compact desktop controls around 28–32 px; readable 13–14 px UI text, 12 px secondary labels, 16–18 px section titles. Use existing app palette consistently, with neutral surfaces, thin borders, blue/teal selection and text+icon validation states; avoid decorative gradients and enormous cards.
- Explorer initial width 300 px, resizable ~220–440; inspector initial width 300 px, resizable ~240–420; center takes remaining width. Both side panels independently collapsible. Dividers usable by pointer and keyboard or equivalent explicit width controls. Main content must stay usable at 1280 x 800 and 1024 x 768: collapse inspector by default on smaller width if necessary; preserve access through a drawer, never force entire page horizontal scrolling. At 1920 x 1080 use available width, not a centered narrow column.
- Bottom Problems drawer initially collapsed when no actionable issues; expanded ~180 px on request, resizable/collapsible, independent scroll. Do not obscure toolbar, canvas controls or Query fields. Header shows counts; selection of an issue changes the relevant center tab, not entire workspace.
- Each pane scrolls independently; tree and table headers stay accessible. Long identifiers use ellipsis only with safe accessible full name/qualified breadcrumb; horizontal scrolling inside wide schema/mapping tables, not across the whole app. Keyboard navigation, visible focus, accessible labels, high contrast, status not color-only.
- Use consistent icons for datastore, folder/schema, table, project, job, workflow, dataflow, query and file format; distinguish unresolved references with outline/warning and text. Do not put full `datastore / schema / table` on every tree row. Short leaf name, qualified breadcrumb in inspector/tab tooltip and search result path.
- Toolbar always offers Open XML, Open Repository, Import Metadata, Save Repository and AI Context. Keep native XML Save As and Review Changes contextual to active editable working XML tab. Manage Repository opens a dialog or center utility tab; it must not hide both navigation trees. Repository status visibly shows no repository / active profile / revision / last import or snapshot date / pending changes / coverage caveat. No fake loaded state. Explicit file picker and JSON download remain primary.

## 4. Explorer: hierarchy and meaning

One left pane with two collapsible roots, both visible while inspecting objects. Default expand roots, category nodes and selected path; do not expand hundreds of tables automatically. Show counts of actual registered definitions (not occurrences) at appropriate group levels. Distinguish reference-only and conflicts in separate count/label. Use existing global search as a secondary navigation, not a replacement for tree.

```text
REFERENCE REPOSITORY (selected profile)
  Datastores
    DS_DEMO [registered]                         logical datastore definition
      STAGING (schema grouping)                  derived group, not native definition
        TABLE_A [registered]
        TABLE_B [registered]
      TRNSFRM
        TABLE_A [registered]                     separate exact qualified identity
    DS_UNRESOLVED [reference only]                not a fabricated datastore
      (owner unknown) [unverified grouping]
        TABLE_MISSING [reference only]
  Projects
    PJ_DEMO
      JB_DEMO -> reference to canonical Job
  Jobs
    JB_DEMO
      WF_DEMO -> call reference
      DF_DIRECT -> call reference
  Workflows
    WF_DEMO
      DF_DEMO -> call reference
  Data Flows
    DF_DEMO
      Source / Query / Target nodes (actual names)
    DF_DIRECT
  File Formats
  Functions
  Other / unsupported
  Unresolved References / Conflicts
WORKING XML (file name, edit status)
  actual projects/jobs/workflows/dataflows/tables from current file
  same familiar object tree and scope rules as original viewer
```

- Datastore → owner/schema → table is the primary table navigation. For a real datastore definition, show safe type/name, associated qualified tables and counts. If tables exist but datastore definition is absent, show a reference-only logical grouping. Owner grouping is derived; unknown owner/datastore remains explicitly unknown. No fabricated connections, database names, ownership or schema definition. Distinct schema/table identities must never merge; hidden discriminator/identity ambiguity stays visible.
- Job, Workflow and Data Flow roots are independent canonical inventories, even if nested references appear under project or caller. Keep one stored definition; multiple occurrence links may point to it. Project membership comes from observed explicit `DIJobRef/@name`; order/calls from supported actual steps, not prefixes or guessed hierarchy. An unresolved call shows its name and expected type if safely retained, with no invented children. Detect recursion and stop expansion with a cycle link. Queries are scoped under their owning Data Flow, not global independent definitions. List orphan/standalone definitions under their own category.
- Single-click group expands/collapses; select a leaf opens or activates its object tab and inspector. Enter and keyboard arrows support navigation. Double-click a call/node opens actual resolved definition in its own tab; unresolved item opens a reference-detail view with action, not a blank canvas. Right-click/context menu or explicit buttons: Open, Reveal in Tree, Add to AI Context (approved references only), Where Used (supported types), Inspect Provenance. Working candidates offer reference checking/import guidance, not trusted registration by one click.
- Search across active profile by object name, scoped path, type and available column name. Show compact results: leaf name, kind, scope breadcrumb and status, navigate to exact record or field. Clearing search restores expansion/selection. Filter registered/reference-only/conflict/unresolved; never hide unresolved items by default in a way that implies completeness. Keep the old flat filtered list only as optional search/results or import-review table, not default home. Use bounded/virtualized/paged results or lazy expansion for large imports; no silent truncation. A UI search match is not identity evidence.

## 5. Tabs, details and canvas

Use a single center tab host for working document views and repository record views. One working XML document at a time is enough for this milestone; several object tabs may coexist, including reference tabs and current working XML Data Flows/Queries. No general multi-document editor is required. Key tabs by source (working document identity/revision or active profile/record identity), object/node identity and view kind. Distinct same-name records open distinct tabs. Reopening the same item focuses existing tab; close tab selects sensible neighbor. Show a source marker `Reference` / `Working XML`, qualified tooltip and dirty indicator where applicable. Keep working XML graph pan/zoom, selected field and pending edits while visiting reference tabs. Closing a reference tab must not close or reset XML. On XML replacement/close protect edits; on profile switch/clear/revision update re-resolve reference tabs and invalidate stale findings; never silently show another profile's record. No disk persistence of tabs or working XML.

The center pane is the primary content surface, not a record summary. Required views:

| Selection | Main content | Inspector / actions |
| --- | --- | --- |
| Datastore | Schema/table tree or table of qualified children, registered vs reference-only counts | Logical type, coverage, provenance, import missing definition |
| Schema group | Table list within exact logical datastore/owner, field counts and status | Derived grouping explanation, no native schema claim |
| Table | Column table: ordinal, name, type, length, precision/scale, nullability, evidenced keys; tabs Columns / Keys / Where Used / Details | Full qualified identity, source and coverage; add context, reveal tree |
| Project | Explicit member Jobs with navigation and unresolved status | Member count and provenance |
| Job/Workflow | Existing actual control-flow canvas with called objects and supported steps | Selected step, type, dependency links; preserve unknown/Try/Catch semantics |
| Data Flow | Existing real SVG canvas, source/query/target nodes, recorded edges, zoom/pan/fit | Selected node schema/mapping/reference status; open linked definition |
| Query | Existing Schema In/Out and mapping/SELECT/FROM/WHERE/GROUP BY/ORDER BY inspection | Field provenance, reference check and exact related schema |
| File format/function | Retained fields/parameters/safe properties and dependencies where supported | Withheld/unsupported details clearly indicated |
| Missing/conflicting reference | Exact expected identity, occurrence list, reason, resolution action | Inspect candidate definitions, import approved export, recheck |

Use real catalog nodes/edges and fields in reference tabs; no generic Source→Query→Target illustration instead of actual graph. A reference inspector is read-only; no Save As native XML from JSON. Existing working XML editor still operates only on authorized, supported original DOM mappings. Catalog-derived fields are explicitly read-only and must not become editing authorization. Show null/unknown as `Unknown` or `Not retained`, not false/zero; distinguish no key evidence from no key. Keep field ordering and actual types. For withheld mappings, show field/type and reason; do not invent text or claim mapping completeness.

## 6. Integrated daily actions

1. First launch: empty repository root and working root with clear Open Repository / Create Repository / Open XML actions. Standalone preview still works without a repository, but status says reference checks not run. No welcome screen required once loaded.
2. Open saved approved JSON once; show its tree and status immediately. Switch to working XML without mode toggle; both trees remain. Open another working XML (with dirty guard) keeps same repository. No automatic local file discovery, save or transfer. Browser restart requires explicit open again.
3. Prepare AI Context: select approved items from tree/detail/search; maintain a visible selection count and allow removing entries. Reuse context dialog or center tab with selected exact identities, added dependency closure, unresolved/withheld/conflicts, provenance, preview and explicit transfer confirmation. Export minimized separate package; no full catalog by default, no direct AI service. Selecting from tree must operate on actual record IDs and survive tab navigation until context is cleared or profile/revision invalidates review. Existing RR rules apply.
4. Open generated XML: automatically check against active snapshot. Display meaningful per-node/per-field status and Problems drawer; distinct dependencies vs occurrence counts; current profile/document revision and not-checked/partial states. Existing matched, invalid, not registered, unverified, conflict, new/changed statuses remain. Do not label a file BODS-valid. Source/target selection exposes `Inspect registered definition` action; opens reference tab and allows returning without losing graph state. Missing reference offers `Import approved metadata` or guidance to create/validate prerequisite natively; never auto-create/register/correct.
5. Approved import and maintenance: explicit new/open/restore and import review. Summary by object kind and new/identical/changed/conflicting/unsupported/withheld; per-definition decisions and safe provenance. Show affected scoped identities. Commit atomically, reindex tree, refresh tabs, checks and where-used; mark revision dirty and prompt explicit save. Import/export/download initiation is not disk-success proof. Cancel/failure retains previous state. Remove and clear behind confirmation. Show revision and source attestations; do not imply full import history if only retained source records exist.
6. Where Used: for an exact table, datastore, workflow, dataflow or other supported object, list direct evidenced references from active catalog: caller/owning dataflow, source/target/call role, occurrence/node/step and link to exact retained definition. For a table, direct source/target uses are the minimum. Deduplicate display by caller while retaining occurrence counts and locations. Use real dependency index, no name text search pretending to be dependency evidence. Unresolved/unsupported occurrences shown separately when identifiable, and warn that results cover imported supported metadata only. Working XML uses optionally shown in separate section, never persisted as trusted. No transitive lineage or impact predictions.

## 7. Metadata integrity audit and repair

Before visual work, inspect actual source code, runtime catalog types, import and validation logic and current tests. Produce a short audit of field extraction, canonical identities, references, coverage, redaction, serialized records and rehydration. The existing normalized record format may stay flat internally; build a derived tree and indexes from it. Do not duplicate complete records into nested JSON or change storage solely for the UI. Required repairs:

- Project membership: read safe supported `DIProject/DIJobRef/@name` from actual XML, preserve expected `job` kind, resolve by exact name within profile; retain unknown/withheld when unsafe or missing. Verify 21 named references in two projects in authorized LIST_DF if permitted, no forced resolution of absent jobs. Add synthetic project/job fixture plus missing member and cycle test. Reimport approved original exports for older null member names, not guess or mutate old catalog on load. Record verified XML observation/test in BODS_XML_SPEC.md if updating source docs after implementation.
- Qualified table identity and datastore membership: inspect actual DITable attributes and source/target reference fields, normalize only according to evidenced existing contracts. Preserve datastore, owner, table and any permitted discriminators; no merge by short name, case normalization, or treating withheld database as wildcard. An inferred group is not an approved definition. Ensure DITable/DIColumn names, declared type, size, precision, scale, nullability, evidenced keys and original order survive extract→save→reopen. Audit key extraction and mark unknown if unsupported. Distinguish source/target definition from occurrence and call site from definition.
- Audit all supported control steps, graph nodes/edges, Query field mapping/clauses, function/file-format refs and unsupported kinds. Retain supported safe identities and expression structures/text only under existing allowlists and approved policy. Inspect the reason expressions are protected (the prior catalog contains many withheld expressions); do not remove redaction for convenience, leak literals or promise full mapping retention. Where policy permits specific supported expression patterns, improve coverage with positive and negative synthetic fixtures and authorization; otherwise explicitly show what is withheld and why. Never reconstruct unavailable AST or metadata from names. Separate absence from unknown/withheld/unsupported and coverage from trust.
- Validate canonical fingerprints and provenance after rehydration; resolve conflicts using existing review, not silent last-write-wins. Keep schemaVersion 1 load compatibility; prefer derived indexes without schema change. If repairing extraction requires adding data not present, show `Reimport approved source required` for affected records. No automatic deletion, reclassification to complete or promotion from old snapshot. Any unavoidable version migration must be explicit, tested and non-destructive, preserving trust, coverage and source file. Recalculate fingerprints using documented compatible canonicalization only on approved changed records. Do not infer full environment from counts.
- Build per-revision forward/reverse relationship indexes and tree projection, separate from working XML model; reuse same canonical resolver for validation, context, where-used and navigation. Check conflict and reference-only cases consistently. Use immutable derived views and stable keys; recompute on approved transaction/profile change. No storage of duplicate tree or validation output needed. Keep existing P0/P1 export safeguards and no raw XML/credentials/unauthorized infrastructure in JSON. Same approval constraints apply to UI, screenshots, tests and AI context.

## 8. Acceptance criteria — WS-01 through WS-18

All criteria are required together with RR-01–20, MC-01–16 and applicable viewer/editor regressions. Counts are test oracles, never hardcoded app data.

| ID | Required acceptance |
| --- | --- |
| WS-01 | On 1440x900 and 1280x800, real app shows persistent toolbar/profile, repository and working XML trees, center tabs, inspector and Problems access; no separate full-page XML/catalog mode switches. 1024x768 remains usable with collapse/drawer. |
| WS-02 | Real expandable datastore→schema→table hierarchy, short leaf names and exact breadcrumbs; three same-named tables in different schemas remain distinct; reference-only datastore clearly distinguished and not counted as definition. |
| WS-03 | Projects link only to evidenced members; actual DIJobRef names retained when permitted; missing links unresolved, reused definitions canonical, cycles bounded. |
| WS-04 | Jobs/Workflows open actual control flows, Data Flows open real canvas with recorded nodes/edges, Query opens real schemas/mappings. No generic graph substitute for supported flow. |
| WS-05 | Table columns/types/order and supported keys/nullability render from actual records; unknown/withheld coverage shown; correct exact identity for detail, search and context. |
| WS-06 | Several reference and working-object tabs coexist; visit a reference table from a working Query then return to same field/viewport and edit state; closing reference tab does not close working XML. Dirty guards for XML and repository. |
| WS-07 | Search by object/column and qualified scope, exact jump/reveal, clear restores tree; keyboard focus, readable long names, independently scrollable/resizable or collapsible panes, no horizontal whole-page overflow. |
| WS-08 | Active repository/profile persists across opening/replacing working XML and reference tab navigation. Switching profile/clearing/revision refresh invalidates stale tabs, overlay and results; no cross-profile resolution. |
| WS-09 | Automatic reference results and Problems drawer show actual statuses and counts, navigate exact node/field and trusted record without mode switch; no catalog means not checked. |
| WS-10 | From tree/inspector/search add actual approved object to AI context; dependency review, provenance, missing/withheld, authorized minimized export and stale review rejection work; generated XML not added as approved. |
| WS-11 | From missing object issue open approved import review, approve appropriate source, recheck, update tree/status, save revision and reopen JSON; cancel/failure leaves state unchanged. |
| WS-12 | Direct Where Used of synthetic table with two source uses and one target use returns correct roles/callers/occurrences; same short name in another schema excluded, partial catalog caveat visible. Direct calls tested likewise; no transitive claims. |
| WS-13 | Audit/extraction roundtrip synthetic multi-schema, key/unknown, duplicate, conflict, reference-only, project membership, unsupported/withheld cases; compare field identities and edges as well as totals. No sensitive marker leakage. |
| WS-14 | Reopen existing schemaVersion 1 fixture and supplied TEST catalog if authorized: 20 records, 12 tables grouped across three schemas, 4 file formats, 3 dataflows, 1 job; zero datastore/project/workflow definitions; 56 nodes/48 edges. Missing metadata remains missing, approved reimport repairs only evidenced fields. |
| WS-15 | Authorized scale or synthetic equivalents: LIST_DS has 1 database datastore and 224 tables; LIST_DF has 231 dataflows, 520 tables, 24 jobs, 2 projects, 21 project member references, 0 workflow definitions. Verify per-kind extraction, exact links and tree/search responsiveness; no forced registration of references. Do not assert merged totals without deduplication. |
| WS-16 | Existing working XML viewer, limited edit/reset/review/Save As, original bytes and export blocks unchanged; catalog overlay read-only. VS Code shared-core regressions where applicable, no new VSIX. |
| WS-17 | Actually run typecheck, existing tests, new tests, single-file build and offline file:// browser scenario. Verify open/save/reopen, no external network/assets, CSP, secret-marker absence and approved context; record real timings and blockers. No live native success claim without evidence. |
| WS-18 | Developer visually inspects actual built HTML at 1440x900, 1280x800 and smaller viewport using synthetic fixtures. Capture locally generated screenshots (or equivalent browser UI evidence if unavailable): repository table detail, job/dataflow canvas, working XML + reference issue/linked tab, context selection and import review. Check clipping, hierarchy, read/write provenance and meaningful content. If browser/screenshot tooling blocked, report untested visual gate; do not substitute mockup or claim pass. No corporate data in review screenshots. |

## 9. Implementation sequence and deliverables

Internal checkpoints only; deliver one complete release. (1) Inspect source and tests, establish baseline and metadata audit. (2) Fix evidenced extraction issues and test compatible JSON roundtrip; derive tree and indexes. (3) Refactor existing HTML shell and tab navigation, reuse real viewer components. (4) Integrate issue navigation, context selection, import/recheck and direct where-used. (5) Verify acceptance, visual review, offline build and regressions. Do not stop at a restyled list or empty shell. Avoid replacing working canvas or introducing a UI framework just to match the wireframe.

Deliver updated standalone HTML v0.2.2, source changes, test results mapped to WS/RR/MC IDs, actual synthetic UI screenshots or clearly reported blocker, metadata audit (fixed/remaining/withheld), instructions for older catalogs and approved reimport, revised docs and known limitations. Native BODS import acceptance and corporate deployment are separate gates. The user should be able to navigate their repository and inspect every supported object while continuing working XML development, without leaving the workspace or copying names from a flat list.

## v0.2.2 metadata audit and verification

| Area | Audit and disposition |
| --- | --- |
| Canonical storage and rehydration | Schema version 1 retains one normalized record per scoped identity, validated fingerprints, approved provenance, and conflict summaries. The hierarchy and direct-use index are derived from the active revision. They are never serialized. The frozen older schemaVersion 1 fixture reopens unchanged. Keep the prior download if you need to reopen the catalog in v0.2.1, whose reader did not accept named Project members or the new index summaries. |
| Project relationships | The old extractor kept each `DIJobRef` occurrence but discarded its name. v0.2.2 retains safe direct `@name` values, resolves exact Job definitions, and shows absent or withheld identities separately. Membership has no inferred execution order. Reimport an approved Project export and choose its incoming definition in the review to repair legacy null names. Import actual missing Job definitions separately and save a new snapshot. |
| Physical table scope and metadata | Datastore, owner and table remain separate identity components. The original ordered column names, types, dimensions, nullability and explicit primary keys survive round-trip. Safe index summaries now preserve declared column order, using only names of approved columns on that table. Physical database and index names remain withheld. Reimport approved table definitions to recover index metadata omitted from prior snapshots. |
| Data Flows, Queries and steps | The catalog retains actual node and port IDs, recorded edges, ordered fields, supported control steps, safe direct mapping references and accepted clause text. Protected literals, raw SQL, scripts, unsupported transforms and unsupported expression/condition forms remain withheld or unavailable. No expression is reconstructed from a name. |
| Relationships and coverage | Where Used groups exact resolved direct occurrences by owner and shows unresolved candidates separately. A missing Datastore can have a reference-only grouping. Grouping does not create a definition or establish coverage. The snapshot remains scoped to approved imported metadata. |

| Acceptance | Evidence |
| --- | --- |
| WS-01–08 | Automated workspace tests exercise both trees and the common tab strip, derived datastore/schema/table navigation, scoped search, retained canvas and Query details, previewing a reference without losing a working field selection, file replacement, and profile clear/reopen. Live layout and clipping checks remain pending. |
| WS-09–12 | Bundled workflow exercises the Problems drawer, working-to-reference navigation, selected context export, explicit approved import, automatic recheck, and updated snapshot reopen. Synthetic direct-use tests check two source uses and one target use in the exact schema, exclude another same-named table, and check call sites and cycles. |
| WS-13–16 and RR/MC regression | Extraction tests compare qualified IDs, field order, keys, protected values, actual edges, and reference-only occurrences. The frozen v1 snapshot and authorized local primary XML were tested. The supplied TEST snapshot, larger named exports, and secondary Workflow reference were unavailable. LIST-sized synthetic tests cover 224 tables under one Datastore and a separate profile with 231 Data Flows, 520 tables, 24 Jobs, two Projects, 21 named membership references and zero Workflows. The standalone XML editor and export restrictions run through existing regressions. No VSIX delivery was performed. |
| WS-17–18 | The test harness runs the actual single-file HTML offline and includes captures at 1440×900, 1280×800, and 1024×768, plus table, validation, context, and import-review captures. Edge exited before page load during GPU initialization. Firefox could not start its tab subprocess and produced no screenshot. Live browser acceptance, screenshot capture, and visual inspection remain unverified. The bundled jsdom tests exercise interaction and downloads with resources blocked. Native SAP validation remains separate. |

The standard test suite passed 46 tests and skipped four optional reference checks. Three checks passed separately against the available primary XML, including round-trip preservation of all 56 nodes and 48 exact edges. Both bundled offline tests, TypeScript, and the single-file build passed. In a synthetic run of the two LIST-sized profiles, import took 5.47 s, tree and index creation took 49 ms, and scoped search took 3.4 ms. These figures measure the test environment and do not measure real-browser rendering.
