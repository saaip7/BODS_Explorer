# BODS Explorer — Product Requirements Document

| Document information | Value |
| --- | --- |
| Product | BODS Explorer (working name) |
| Document | Product Requirements Document (PRD) |
| Revision | 0.7 |
| Status | v0.2.2 repository workspace implemented in standalone HTML. Live-browser visual acceptance pending |
| Initial target | SAP BusinessObjects Data Services 14.4 XML exports |
| Delivery | Offline standalone HTML and read-only VS Code Desktop preview; catalog HTML-first |
| Primary user | SAP BODS / ETL developer |
| Implementation status | v0.1.3 experimental direct mapping corrections and Save As; v0.1.4 extension initially tried by user with satisfactory feedback. Full acceptance, corporate deployment verification and native SAP mapping acceptance remain unverified. v0.2.0 compiled HTML and schemaVersion 1 catalog supplied; storage/browsing foundation observed, full acceptance unverified. v0.2.1 build supplied, user reports verification useful but repository UI unsatisfactory; v0.2.2 is current |

## 1. Product vision

BODS Explorer is a lightweight, offline application for opening SAP BusinessObjects Data Services (BODS) XML exports, visualizing their ETL structure, and inspecting transformation logic before importing the XML into BODS Designer.

The initial product is a **viewer first**, with one narrowly scoped editing capability: changing the expression of an existing Query output field and exporting a modified XML file, where the expression format is supported and tested.

The standalone HTML becomes the fuller ETL toolkit: viewer, experimental mapping corrections, and from v0.2.0 an explicitly approved portable metadata catalog for global search, inspection of retained visual models and cross-export dependencies. From v0.2.1, the active reference repository supports pre-generation context preparation, automatic working-XML dependency checks and approved post-validation registration in one development workflow. Where-used and lineage remain later work. The VS Code extension remains a lightweight linked XML preview and manual development companion; catalog features are not part of that host in this milestone. Catalog records are imported snapshots, not a live BODS repository.

The product is not a replacement for BODS Designer, a SAP connection client, or an ETL execution engine. It should make the existing AI-assisted XML development and review process faster, without introducing unnecessary infrastructure or complexity.

## 2. Problem statement

BODS XML files can contain thousands of lines of nested objects, table metadata, expressions, connection references, and configuration attributes. Reviewing them in a text editor is difficult, especially when an AI has generated or modified the XML.

Currently, developers may need to import an XML file into BODS Designer just to inspect its canvas, mapping expressions, joins, filters, or target configuration. This increases review effort and makes it difficult to work on XML outside the BODS environment.

The proposed tool provides a local preview step:

```mermaid
flowchart TD
    A[Existing or generated BODS XML] --> B[Open in BODS Explorer]
    B --> C[Inspect hierarchy and dataflow]
    C --> D[Review Query mappings and conditions]
    D --> E{Mapping change needed?}
    E -->|No| G[Use original XML]
    E -->|Yes, supported edit| F[Export modified XML]
    F --> H[Authorized BODS test import and validation]
    G --> H
```

The tool must remain useful even if the editing extension is not yet available.

## 3. Users, environment and constraints

### 3.1 Primary user

An ETL developer who understands BODS concepts and needs to review generated or exported objects, check mappings against specifications, and occasionally correct a small field expression.

### 3.2 Development environment

- Personal laptop with Node.js and npm available.
- TypeScript, React and Vite development workflow; VS Code and Codex may be used during development.
- Only synthetic or explicitly approved, sanitized XML samples may be used in a personal development environment or shared repository.

### 3.3 Corporate deployment environment

- Managed Windows laptop with an approved desktop browser (target: Edge or Chrome).
- Node.js, ChatGPT, external services and package installation cannot be assumed available.
- Deliver one self-contained HTML file through an approved transfer/distribution process.
- No backend, database, local server, SAP connection, login, cloud service, or AI API needed to use core features.
- The release must work by opening the HTML file directly via `file://`, subject to managed browser policy and corporate software approval.
- VS Code Desktop is already available on the corporate laptop. A privately packaged offline VS Code extension (`.vsix`) is the v0.1.4 deployment option, initially tried by the user. It is not a requirement of the original HTML MVP. The new catalog is HTML-first; the extension remains a separate lightweight preview in maintenance mode. Separate Node.js, npm or Python installation must not be required on the end-user laptop; confirm extension installation policy and supported VS Code version first.

## 4. Goals and non-goals

### 4.1 Goals

1. Render the actual exported object hierarchy without fabricating missing objects.
2. Reconstruct dataflow nodes and connections from XML references, not document order.
3. Allow developers to inspect source and target metadata, Query schemas, mappings, expressions, joins, filters and sorting.
4. Preserve familiar BODS navigation and Query Editor concepts in a simpler, modern interface.
5. Enable a small, safe mapping edit and Save As XML workflow once the viewer is stable.
6. Run fully offline and keep original XML files unchanged.
7. Report unsupported objects and unresolved references honestly rather than silently dropping or inventing them.
8. From v0.2.0, explicitly import, persist and browse trusted metadata across XML exports within isolated environment/repository profiles. Use the active catalog as the development reference for its approved snapshot; check generated XML and prepare selected AI context in v0.2.1. Never treat absence from an incomplete catalog as proof of nonexistence.

### 4.2 Non-goals for the MVP

- Full visual ETL builder; creating, deleting or reconnecting pipeline nodes.
- Creating or renaming jobs, workflows, dataflows, tables, Query nodes or fields.
- Editing joins, filters, grouping, ordering, scripts, variables, loader settings, datatypes or connections.
- Executing jobs, SQL, scripts, mapping expressions, or previewing live data rows.
- SAP/SQL Server connectivity, repository access, scheduling or monitoring.
- Automatic AI generation, embedded chatbot, business rule inference, or full BODS language compiler.
- Advanced column lineage, impact analysis, version comparison, multi-user collaboration, persistent working XML/editor workspaces, or dashboards. The v0.2.0 metadata-only catalog is a separately authorized exception, not part of P0/P1.
- Exact recreation of BODS icons, native canvas positions, or proprietary Designer behavior.
- VS Code extension implementation, Marketplace publication, or native editor integration during P0/P1.
- Guaranteeing BODS importability or semantic correctness without native validation.

## 5. Scope and release strategy

P0 = required for the first usable viewer. P1 = controlled mapping-edit extension to the MVP. Later = explicitly deferred.

| Capability | Priority | Scope |
| --- | --- | --- |
| Open one local XML | P0 | File picker; drag/drop optional |
| Object hierarchy | P0 | Project, Job, Workflow, Data Flow when present; standalone objects |
| Job / Workflow canvas | P0 | Supported steps, sequence and branches; no fabricated execution semantics |
| Data Flow canvas | P0 | Database and flat-file sources and targets, Query, Merge and unsupported-node fallback |
| Canvas navigation | P0 | Pan, zoom, fit, automatic layout, fullscreen, inspect and local visual repositioning |
| Query inspection | P0 | Schema In/Out, data types, mapping, SELECT, FROM, WHERE, GROUP BY, ORDER BY |
| Join and lookup inspection | P0 | Raw clauses and expressions; no intelligent SQL rewriting |
| Node metadata | P0 | Available source, target, transform and file-format metadata |
| Datastore and table navigation | P0 | Approved logical names, tables grouped by datastore and owner, columns, types, sizes, nullability and evidenced keys |
| Script / variable inspection | P0 | Read-only, with sensitive values withheld where required |
| Search and copy | P0 | Object/field search; copy allowed mapping expressions |
| Basic diagnostics | P0 | Malformed XML, missing/ambiguous references, unsupported constructs, mapping inconsistency |
| Offline HTML build | P0 | One file, no remote requests or server runtime |
| Existing Query field mapping edit | P1 | Supported direct references, constants and NULL; gated by tests |
| Reset edit and preview changes | P1 | Per-field reset, dirty state, before/after summary |
| Save As XML | P1 | Preserve unrelated XML, export a new file, no overwrite |
| Linked VS Code visual preview | v0.1.4 | Read-only; source synchronization per VSCODE_EXTENSION_SPEC.md |
| Local Metadata Catalog | v0.2.0 | Existing foundation; explicit trusted imports, browse/search, portable JSON save/load, retained read-only visual models, conflict review, backup and removal |
| Repository-driven development | v0.2.1 | Existing: active repository, automatic checks, missing-schema resolution, missing/new/conflicting object actions, selected reference context and approved registration |
| Unified repository workspace | v0.2.2 | Current: hierarchical tree, real object tabs, metadata integrity audit/repair, direct where-used, integrated checks and AI context; WORKSPACE_DESIGN_SPEC.md |
| Everything else in Section 4.2 | Later or outside product | Do not implement by default |

**Release gate:** Deliver and verify P0 independently first. P1 is part of the agreed initial product direction but must not delay the usable read-only viewer. If an edit cannot be serialized reliably, keep it read-only. Do not ship experimental XML mutation as production-ready.

## 6. User experience

### 6.1 Application layout

**Current layout override (v0.2.2):** WORKSPACE_DESIGN_SPEC.md defines the mandatory unified HTML shell, precise text wireframe, pane sizing, tree hierarchy, tab behavior, integrated reference actions and visual tests. The original single-XML wireframe below remains historical guidance for viewer components, not the current shell. Do not implement separate catalog and XML pages.

Design for desktop screens. The UI should be familiar to a BODS developer without being a pixel-for-pixel clone.

```text
+------------------------------------------------------------------+
| BODS Explorer   Open XML   Search   Fit view   Save As (P1)       |
+----------------------+-------------------------------------------+
| Object Explorer      | Active object / breadcrumb / view tabs     |
|                      |                                           |
| XML file             | Job/Workflow canvas, Data Flow canvas,      |
|  Project (if present)| or Query editor                            |
|   Job                |                                           |
|    Workflow (if any) |                                           |
|     Data Flow        |                                           |
|      Source          +-------------------------------------------+
|      Query           | Context inspector / diagnostics            |
|      Target          |                                           |
+----------------------+-------------------------------------------+
| File status / XML version / warnings / unsaved changes            |
+------------------------------------------------------------------+
```

The main area opens objects in closable tabs for the current file. The collapsible explorer and context inspector can resize independently. Query inspection uses a dedicated view with space for schemas and conditions. Long names and expressions stay accessible through scrolling or wrapping. Use a neutral, compact theme with consistent node icons and colors, readable typography, visible keyboard focus and labeled controls.

### 6.2 Navigation and hierarchy

- Working XML tree root = current XML file; the reference repository has its own persistent hierarchical root in the same explorer. Display Project and Workflow levels only when their definitions or explicit references exist.
- Use expand/collapse for each group and object. Single click selects; double click or Enter opens a Job, Workflow, Data Flow or Query view.
- Show a breadcrumb and Back action to return from Query to its owning Data Flow.
- A reusable object can have multiple callers; show references under each caller without duplicating its definition in the model.
- Unreferenced definitions remain discoverable under standalone object groups.
- Unresolved references are visible and labeled; do not invent their child structures.
- Search by object name, node name and field name; jump to the matching item.

### 6.3 Canvas behavior

| Object level | Default view |
| --- | --- |
| Project | Top-down membership tree; membership does not imply execution order |
| Job | Top-down control flow; supported calls, scripts and branches |
| Workflow | Top-down control flow; nested calls, sequence and parallel/conditional structure when evidenced |
| Data Flow | Left-to-right directed data graph |
| Query | Dedicated schema and mapping inspector |
| Source / Target / Merge / other | Context inspector with available properties |

Canvas must provide zoom, pan, fit-to-view and selection. Dragging nodes is a **visual-only** operation; do not modify BODS XML or ETL wiring. A vertical/horizontal orientation switch is desirable if simple to implement. Automatically lay out nodes when no verified coordinates are available. Branches and Merge inputs must be visible. Never connect two nodes only because they are adjacent in the export.

### 6.4 Query Editor

Use the user's BODS Query Editor reference as the interaction model:

```text
+------------------------+-----------------------------------------+
| SCHEMA IN              | SCHEMA OUT                              |
| Input A                | Field | Type | Mapping | Description*   |
|  field_1               | ...                                     |
|  field_2               | ...                                     |
| Input B (if any)       | Selected output field                   |
+------------------------+-----------------------------------------+
| Mapping | SELECT | FROM | WHERE | GROUP BY | ORDER BY | Advanced |
+------------------------------------------------------------------+
| Full expression / original clause / supported properties         |
| Copy expression                       Reset / Apply (P1 only)   |
+------------------------------------------------------------------+
```

`*` Display descriptions only when available. The Advanced tab is optional; show available settings without inventing defaults.

- Schema In lists every resolved upstream input, with columns, datatype, size or precision/scale when available. A missing source schema is explicitly labeled rather than inferred to be complete.
- Schema Out displays the Query output schema in its original order, with mapping expression and metadata. Select an output field to see its full expression.
- Mapping expressions must remain readable regardless of length, nesting or functions. Preserve string literals, whitespace inside literals, escaping and line breaks; do not execute expressions.
- SELECT shows output projections and any represented SELECT options. FROM shows inputs, aliases and explicit joins where present. WHERE shows the complete condition. GROUP BY and ORDER BY show original clauses when present, including sort directions. Show “Not defined in XML” when absent; distinguish unsupported syntax from absence.
- Join predicates may live in WHERE rather than an explicit JOIN node. Show both FROM and WHERE faithfully; do not infer join types or rewrite predicates.
- Lookup calls and nested functions remain visible in the mapping expression; a separate lookup editor or dependency graph is not required.
- Copy the selected expression; never copy connection credentials or masked configuration values.

### 6.5 Other node inspectors

- Database source: source reference, schema, alias/output view, available table fields and safe reader settings.
- Database target: target reference, schema, input view, available table fields and safe loader settings such as append/replace-related flags if explicitly represented. No editing.
- File target: logical file-format reference, available output schema, delimiter/header settings if included. Hide sensitive paths and environment-specific properties by default.
- Merge: ordered input references, output schema and available properties; do not assume SQL UNION semantics.
- Script / variables: The standalone working XML Script inspector displays and copies the full decoded `ui_script_text` as read-only text. If the source is absent, show supported structured statements with sensitive details withheld. Show declared variable types with values protected. Exclude script source from catalog snapshots and AI context packages.
- Unsupported node: generic icon, actual XML tag, available safe name, known input/output references, and a clear unsupported-details message.

## 7. Functional requirements and acceptance criteria

| ID | Priority | Requirement | Acceptance criteria |
| --- | --- | --- | --- |
| FR-01 | P0 | Open XML | File picker accepts a local BODS XML; no upload; displays filename and available versions. |
| FR-02 | P0 | Parse safely | Malformed or wrong-root XML produces an actionable error; no crash, execution or network fetch. |
| FR-03 | P0 | Inventory | Count top-level definitions and direct dataflow nodes separately; match reference counts in Section 11. |
| FR-04 | P0 | Hierarchy | Resolve Project membership and Job/Workflow calls only from evidenced structures; handle missing or ambiguous references and cycles safely. |
| FR-05 | P0 | Control flow | Show supported Job/Workflow steps and nested blocks; distinguish unknown control semantics from definite sequential execution. |
| FR-06 | P0 | Dataflow graph | Render all direct nodes in the primary fixture and all 48 resolved reference edges; correct branching, Merge and file outputs. |
| FR-07 | P0 | Canvas tools | Pan, zoom, fit and select nodes; repositioning does not change the source file or XML model. |
| FR-08 | P0 | Query mapping | Open all 29 reference Queries; display all available output fields in order and corresponding mapping expressions. |
| FR-09 | P0 | Input/output metadata | Show available field names/types and source identities; distinguish same-named tables in different schemas; missing metadata labeled. |
| FR-10 | P0 | Query clauses | Correctly display available SELECT, FROM, WHERE, GROUP BY and ORDER BY; show raw supported expressions and absent/unsupported states. |
| FR-11 | P0 | Node details | Inspect database sources/targets, Merge, CSV targets, and safe script/variable data; unknown tags remain represented. |
| FR-12 | P0 | Search/copy/navigation | Find objects and Query fields; navigate to matches; copy selected safe expressions; return to owning canvas. |
| FR-13 | P0 | Diagnostics | Report missing references, unsupported tags, ambiguous connections, field/projection mismatches and XML parse errors with relevant object context. |
| FR-14 | P0 | Offline launch | Built HTML opens directly in an approved browser with network disabled; all P0 functions work without Node.js or server. |
| FR-15 | P1 | Mapping edit | Select an existing field, enter/select a supported expression, validate structure and reference/type compatibility where known, and apply only that field's mapping. |
| FR-16 | P1 | Edit guardrails | Reject unsupported grammar, unresolved references, incompatible known types and inconsistent representation pairs; preserve original expression on rejection. |
| FR-17 | P1 | Changes | Show old/new expression, dirty state, reset field, and warn before discarding unsaved work. |
| FR-18 | P1 | Save As XML | Export a new file, never silently overwrite input, preserve unrelated XML semantically, and verify by reparsing. |
| FR-19 | P1 | No-op export | If no edits exist and export is enabled, return the original bytes rather than reserializing. |
| FR-20 | P1 | Import verification | Each supported edit category has a passing authorized native BODS test import/validation before it is declared supported. |

## 8. Limited Query mapping editing (P1)

The user authorized an experimental path for isolated Designer testing. Opening an eligible file starts in view mode. Selecting Edit Mapping on a supported field opts into direct-column replacement. Explain file and field restrictions in the Mapping tab. Reopened files undergo the same checks. The reviewed synthetic input retains its additional literal trial. FR-20 still gates release acceptance.

### 8.1 Initial operation set

| Operation | Initial behavior |
| --- | --- |
| Replace direct column reference | Supported only if the input alias and column are known and compatible |
| Replace with string constant | Supported after syntax/escaping and native import tests |
| Replace with numeric constant | Supported after datatype/precision and native import tests |
| Replace with NULL | Supported after expression representation and target constraints are checked |
| Remove a simple wrapper function | Experimental direct replacement of a verified single-column rtrim_blanks call |
| Add arbitrary functions, nested conditionals or lookups | View only initially |
| Edit input schema, output name/type/order, FROM/WHERE or other clauses | Not supported |
| Edit nodes, datastores, scripts, loader settings | Not supported |

For generated XML with omitted Query nullability, require known input constraints and a unique, fully matched destination with explicit nullability and no other consumer. Synchronize verified table mappings atomically. A restricted file with verified bindings and no database datastore definition can preview eligible corrections in the display model. NFR-06 still blocks XML generation.

The current feature is mapping replacement, not a free-form BODS language editor. A supported replacement can only modify a field whose existing serialization and downstream metadata references are understood. Unknown cases are read-only.

### 8.2 Mechanism

1. Identify the specific dataflow, Query, output field and projection using a stable internal identity and verified XML paths.
2. Parse the replacement expression using a deliberately small allowlisted grammar (qualified column, string literal, numeric literal, NULL). Do not execute it or use `eval`.
3. Resolve column references against the correct upstream schema. Reject ambiguous or unverified references for editing. Check known types, length, precision, scale and nullability where available; do not claim full BODS type inference.
4. Update the Query field's `ui_mapping_text`, matching `DIExpression/@expr`, structured expression child nodes (e.g., `COLUMN_REFERENCE`, `CONSTANT`, `CONSTANT_NULL`), and any proven dependent mapping metadata required for the specific pattern. XML escape values correctly. Do not globally replace text.
5. Confirm projection/schema alignment and compare the changed XML with the original. Fail closed if representation paths disagree, duplicate metadata cannot be safely associated, or unrelated changes appear.
6. Apply as a transactional change; reset restores the original field state. Mark the file modified.
7. Save As a new XML file, reparse and run static checks; report native import as untested until verified in BODS.

Do not change loader behavior, source/target bindings, variable defaults, business rules or field metadata as a side effect. The tool must not silently repair other existing problems in the file.

The standalone **Variables & Parameters** view supports explicit edits to existing, uniquely bound job global defaults in the observed simple quoted `VARCHAR` format. Use the existing preview, review, reset and guarded Save As flow. Runtime values, script assignments and substitutions remain outside the edit scope. Job defaults are working XML content and are excluded from catalog storage and context packages.

## 9. Technical architecture

### 9.1 Minimal stack

| Layer | Choice |
| --- | --- |
| Development | Node.js + npm; supported LTS compatible with chosen dependencies |
| Language | TypeScript |
| UI | React, plain CSS, Lucide icons |
| Build | Vite |
| Graph | Existing canvas; React Flow (`@xyflow/react`) was the original proposal |
| Layout | Existing ranked layout; Dagre was the original proposal |
| XML | Browser DOMParser and XMLSerializer; retain original bytes and DOM |
| State | React state/hooks; no global state library initially |
| Tests | Existing test runner and DOM environment; real-browser smoke tests (see ARCHITECTURE.md for recorded implementation) |
| Delivery | `vite-plugin-singlefile` or equivalent verified single-file bundling |
| Backend / DB | None; v0.2.0 uses portable versioned JSON snapshots via browser file APIs |

Use pinned dependency versions and a lockfile. Node.js is a standalone development/build dependency only; VS Code supplies its own extension-host runtime. No separate Node.js installation is required on the user machine. No CDN, runtime dynamic downloads, externally loaded fonts, or AI services. Use a Worker only if profiling shows a material need and the bundled worker passes offline `file://` tests. Avoid additional libraries until justified.

### 9.2 Data flow inside the application

```mermaid
flowchart TD
    A[Local XML bytes] --> B[Safe DOM parse]
    B --> C[Object index and reference resolver]
    C --> D[Typed view model]
    D --> E[React explorer, canvas and inspectors]
    E -->|P1 supported edit| F[Targeted XML patch]
    B --> F
    F --> G[Reparse and semantic diff]
    G --> H[Save As new XML]
```

Keep the parsed XML document as the source of truth and maintain a lightweight derived view model for the UI. Do not regenerate the entire XML from a simplified graph model. Unsupported XML remains intact. XMLSerializer may change lexical formatting or empty-element syntax; byte-perfect modified exports are not promised. Require semantic preservation of untouched nodes and attributes; if this cannot be demonstrated, block export or adopt a targeted text patcher later. Preserve original bytes for unchanged download.

### 9.3 Minimal domain model

- `Workspace`: original file/bytes, XML document, version metadata, object index, diagnostics, pending edits.
- `BodsObject`: stable ID, kind, name, definition pointer, caller references.
- `FlowNode`: stable ID scoped to dataflow, XML tag, display label, kind, input/output ports, safe properties and XML pointer.
- `FlowEdge`: source/target node and port IDs, exact reference evidence and resolution status.
- `QueryModel`: ordered input schemas, output fields, projection expressions, clauses and XML pointers.
- `FieldMapping`: output field identity, datatype metadata, expression text, structured expression pointer, UI metadata pointer, editable status.
- `Diagnostic`: severity, code, object path, safe message, resolution status.
- `MappingEdit`: field identity, old/new expression, validated patch information.

Use unique internal IDs distinct from visible labels. Scope dataflow port matching locally. Scope physical tables by datastore/database/schema/name when available, but do not display sensitive identifiers. Treat absent metadata as unknown, not a wildcard match. Avoid coupling parser logic to React components.

### 9.4 Suggested repository structure

```text
bods-explorer/
  PRD.md
  README.md
  AGENTS.md                 # later: concise development constraints
  src/
    bods/
      types.ts
      parse.ts
      resolve.ts
      query.ts
      diagnostics.ts
      edit.ts               # P1 only
      export.ts             # P1 only
    components/
      ObjectExplorer.tsx
      FlowCanvas.tsx
      QueryInspector.tsx
      NodeInspector.tsx
    App.tsx
    styles.css
  tests/
    fixtures/               # synthetic or approved sanitized data only
  package.json
  package-lock.json
  vite.config.ts
  .gitignore
```

Do not require a monorepo, database, separate backend, plugin system or full intermediate language for MVP. Keep browser file selection and download operations outside the XML engine and reusable inspector/canvas components. This was the original MVP separation of concerns. Add catalog extraction/indexing as shared pure logic and browser-only file open/download at the HTML host boundary. Keep VS Code behavior unchanged. See METADATA_CATALOG_SPEC.md.

## 10. XML interpretation requirements

The following are observed patterns in the supplied samples, not a comprehensive SAP XML schema. Match direct children and scope carefully. Additional variants must be added only with evidence and tests.

| Purpose | Observed XML representation | Implementation rule |
| --- | --- | --- |
| Export root | `DataIntegratorExport` | Read repository/product versions; warn for untested variants |
| Object definitions | `DIJob`, `DIWorkflow`, `DIDataflow` | Index definitions; do not confuse definitions with calls |
| Control flow | `DISteps`, `DICallStep`, `DIScript`, `DITryStep`, `DICatch` | Preserve nested steps; don't flatten branches into a false chain |
| Calls | `DICallStep/@calledObjectType`, `@name` | Resolve by object type and name |
| Dataflow nodes | direct children of `DIDataflow/DITransforms` | Count and render direct nodes, not nested expression children |
| Source output | `DIDatabaseTableSource/DIOutputView/@name` | Register output port |
| Query output | `DIQuery/DISchema/@name` | Register output port; Query may lack a `name` attribute |
| Query inputs | `DIQuery/DISelect/DIFrom//DITableSpec/@name` | Resolve local upstream output, respecting aliases where present |
| Merge | `DITransformCall` with `name="Merge"`; `DIInputView`, `DISchema` | Resolve each input, register output |
| Targets | `DIDatabaseTableTarget`, `DIFileTarget`; `DIInputView/@name` | Resolve upstream output; inspect safe attributes |
| Table metadata | `DITable`, `DIColumn`, `DIProperties` | Resolve by qualified identity, not unqualified table name |
| Query output columns | `DISchema/DIElement` | Preserve order, name and type metadata |
| Query projections | `DISelect/DIProjection/DIExpression` | Primary sample uses positional pairing with output elements; check counts and consistency before associating |
| UI mapping | `DIAttribute` with `name="ui_mapping_text"` | Display and compare with projection expression; not the sole executable representation |
| Expression tree | `DIExpression/@expr` and children such as `COLUMN_REFERENCE`, `FUNCTION_CALL`, `CONSTANT`, `CONSTANT_NULL`, `VARIABLE_REFERENCE` | Display raw text and retain structured tree; P1 modifies only supported patterns |
| Query conditions | `DISelect/DIWhere/DIExpression`, `DIOrderBys/DIOrderBy` | Show original predicates and ordering/direction; GROUP BY and explicit joins require additional verified fixtures |
| File metadata | `DIFlatFileDatastore`, `DIFileTarget` | Show safe file-format metadata; never access a referenced file automatically |
| Variables | `DIVariables/DIElement` | Display declared types and safe information only |

Reference resolver should build output-port index first, then resolve incoming references in a second pass. XML ordering is not reliable for dataflow topology. Missing/ambiguous references must produce diagnostics, not guessed edges. Lookup dependencies in expressions are not ordinary pipeline edges; display the expression without inventing direct canvas sources.

## 11. Reference XML and test evidence

### 11.1 Primary compatibility reference

`CHARACTERISTICS_ALL.xml` — supplied by the user, inspected as XML for this PRD. Repository version `14.4.0.0000`, product version `14.4.0.565`, size 1,371,340 bytes. Use only within the authorized environment; do not distribute the raw export with application source or the built HTML.

| Observed structure | Count |
| --- | ---: |
| Project definitions | 0 |
| Job definitions | 1 |
| Workflow definitions | 0 |
| Dataflow definitions | 3 |
| Query nodes | 29 |
| Database source nodes | 10 |
| Database target nodes | 12 |
| File target nodes | 4 |
| Merge nodes | 1 |
| Total direct dataflow nodes | 56 |
| Resolved local dataflow input-reference edges | 48 |
| Table definitions | 12 |
| Flat-file datastore/format definitions | 4 |
| Job global variables | 6 |
| Query output fields (total across Queries) | 1,568 |

| Dataflow stage | Sources | Queries | Merge | DB targets | File targets | Nodes | Edges |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Transform | 2 | 13 | 1 | 4 | 0 | 20 | 20 |
| Cleanse | 4 | 4 | 0 | 4 | 0 | 12 | 8 |
| Preload | 4 | 12 | 0 | 4 | 4 | 24 | 20 |
| Total | 10 | 29 | 1 | 12 | 4 | 56 | 48 |

The job directly calls the three dataflows in Transform → Cleanse → Preload order; it has no intervening Workflow definition. Transform has two source branches, a multi-input Query, a Merge, and four target branches. Cleanse contains four independent source→Query→target chains. Preload contains four six-node branches, each ending in a database target and a file target. The primary sample has 12 physical target table definitions across `TRNSFRM`, `CLEANSE` and `MASTER0`; display the schema as exported rather than normalizing it to a project naming assumption. Source table definitions for the initial staging inputs are not included.

The MDG cleanse Query has 57 output columns and 57 projection expressions (corrected from the earlier illustrative 58-field count). The primary sample uses `DIWhere` predicates for joins; preserve full predicates, including functions and filters. The inspected Queries have matching output schema and projection counts. All 48 direct input references match exactly one local output name in their owning dataflow. These counts are verified structural observations, not proof of native execution or import success.

### 11.2 Secondary compatibility reference

`staging_bener.xml` — inspected XML: repository `14.4.0.0000`, product `14.4.0.165`; 1 Job, 1 Workflow, 7 Data Flows, 7 Queries, 14 table definitions, 21 direct dataflow nodes. Covers Job→Workflow→Data Flow references, script steps, Try/Catch, database extraction and staging targets. It contains connection definitions; use a sanitized fixture for development and never display or export connection details to an unauthorized destination.

### 11.3 Later compatibility cases

- `LIST_DF_20261211.xml`: broader repository export for larger files, incomplete object graphs and additional node variants.
- `LIST_DS_20261211.xml` is the reported datastore/table acceptance case with one datastore and 224 associated tables. Use the authorized copy only in its approved environment and a synthetic equivalent in development. `dummy_sql_db.xml` remains an optional metadata reference.
- Synthetic minimal fixtures: Project membership, explicit joins, GROUP BY, parallel/conditional control flow, duplicate aliases, unresolved ports, unknown transforms, malformed XML, Unicode/escaping, NULL and constant mappings.

The screenshots provided by the user are UX references for the object tree and Query Editor, not evidence of every XML representation. No direct repository integration or SAP execution has been tested.

## 12. Security and non-functional requirements

| ID | Requirement | Acceptance / rule |
| --- | --- | --- |
| NFR-01 | Local processing | Use browser file APIs; no upload, telemetry, external fetch, or remote asset during use. Verify offline via browser network inspection. |
| NFR-02 | Untrusted XML | Reject DTD/entity declarations and unsupported roots; treat XML, scripts and expressions as data. No HTML injection, evaluation, automatic file/path reads or network resolution. Render text safely. |
| NFR-03 | Sensitive metadata | Allowlist displayed properties; omit connection configuration, credentials (including encrypted payloads), endpoints, user identifiers and sensitive paths. Avoid exposing raw XML in the UI or diagnostics by default. |
| NFR-04 | Data retention | Keep opened XML and changes in memory; no automatic localStorage/IndexedDB persistence, logs containing XML, or autosave of project files. Clear on close/reload. Only explicitly approved allowlisted metadata may persist through user-requested catalog snapshots/backups and separately reviewed, authorized minimized context packages in approved storage. Context export does not authorize transfer to an external AI service. No automatic browser storage of catalog contents; reopen the JSON explicitly. No raw XML, generated drafts or secrets in catalog storage. |
| NFR-05 | Non-destructive editing | Never overwrite originals; only explicit Save As; do not create/change datastore definitions or execute XML. |
| NFR-06 | Export sensitivity | Preserve original data only within authorized local use. Block modified exports containing connection definitions or other prohibited configuration under the initial safe-edit policy; request an approved sanitized/reference-only export rather than silently stripping nodes. No connection properties in generated output. |
| NFR-07 | Performance | Proposed target: primary fixture opens within 3 seconds and selected flow within 1 second on the designated test laptop; measure actual results. Larger exports must not crash or silently truncate. Use lazy rendering and profile before optimizing. |
| NFR-08 | Compatibility | Test Edge and/or Chrome on Windows, including `file://` and network-disabled launch; unsupported environment produces a clear message. |
| NFR-09 | Reliability | Malformed input or unsupported construct must not crash or cause data loss; provide explicit diagnostics. |
| NFR-10 | Maintainability | Small typed parser modules, unit tests per supported XML pattern, clear naming and lockfile. |
| NFR-11 | Compliance | Corporate IT approval, permitted file transfer and applicable SAP license terms must be checked before corporate rollout or distribution. |
| NFR-12 | Catalog integrity | Explicit trusted import, profile isolation, validated schema, transactional in-memory updates, explicit save/reopen and user-managed backups, no silent overwrite, no automatic trust or inferred completeness. See METADATA_CATALOG_SPEC.md. |

Do not include raw corporate exports, environment identifiers, credentials, or production data in Git, logs, screenshots, documentation or the distributable HTML. Use sanitized fixtures and a private approved workflow. The offline viewer is not a mechanism to bypass organizational restrictions. Do not automatically sanitize an XML intended for native import because removing configuration can change its behavior; reject unsafe export instead.

## 13. Development milestones (current MVP)

| Milestone | Deliverable | Exit condition |
| --- | --- | --- |
| 0.1.0 — Foundation | Vite/React setup, local file open, safe XML parse, typed inventory, object tree, offline build | Primary fixture inventory matches; malformed XML handled; offline file opens |
| 0.1.1 — Canvas | Two-pass reference resolver, node types, Dagre layout, Job/Workflow and dataflow navigation, pan/zoom/fit | Primary fixture 56 nodes/48 edges match; staging workflow resolves; unknown/missing references labeled |
| 0.1.2 — Query and node inspection | Schema In/Out, field mappings, clauses, source/target/Merge/file metadata, search/copy, diagnostics | All 29 Queries inspectable; 1,568 output fields accessible; clause and metadata tests pass; P0 viewer release |
| 0.1.3 — Limited editor (P1) | Supported expression replacement, dirty state/reset, targeted XML patching, Save As and static diff | Per-pattern tests, preservation tests, offline export and authorized native import validation pass; otherwise retain read-only mode |

Treat 0.1.0 and 0.1.1 as internal checkpoints. The first usable delivery is the complete read-only viewer at 0.1.2, subject to the P0 release gate.

## 14. Test strategy and definition of done

### 14.1 Required tests

- Parser inventory counts, version detection, malformed XML and DTD/entity rejection.
- Object resolution for direct Job→Data Flow and Job→Workflow→Data Flow, reused objects, unresolved calls and cycles.
- Graph tests: source appearing after target in XML; branching; multiple input Query; Merge; duplicate names across flows; file target; unknown node fallback; all 48 primary fixture edges checked against a reviewed edge list.
- Query tests: output/projection alignment, direct mapping, nested functions, lookup, literal whitespace, XML entities, WHERE joins, sort direction, absent clauses; additional fixtures for GROUP BY and explicit joins before claiming support.
- Metadata tests: missing source schema and same table name across distinct schemas. Never guess missing fields.
- Security tests: XML text resembling HTML/script, prohibited DTD, credential masking, no external requests, no unintended persistence or file access.
- P1 tests: replace supported expressions; reject unsupported/ambiguous edits; verify typed expression tree and UI text consistency; escaping; reset; unchanged original bytes; compare untouched XML semantically; re-open modified export; block prohibited connection-bearing exports.
- Browser acceptance: load the standalone HTML directly, open an approved fixture offline, navigate to a Query, copy expression, and (P1) export a tested edit.
- Native BODS verification (P1): use an authorized isolated test repository and approved dummy references; import and validate one fixture for every supported edit pattern. No production overwrite, datastore modification, or job execution without separate approval.

### 14.2 MVP release acceptance

P0 is done when FR-01 through FR-14 pass, the verified primary fixture counts and graph edges match, the secondary workflow fixture navigates correctly, and an approved managed-browser deployment test passes. The viewer must not misrepresent unsupported/missing content as valid.

P1 is done separately when FR-15 through FR-20 pass for the advertised editing subset. Native BODS tests are mandatory for declaring a mapping export supported. If no authorized test environment is available, ship the read-only viewer and defer the editor release. Static validation is not a substitute for BODS Designer validation.

### 14.3 Success measures (proposed)

- A developer can open a supported XML, identify the target path and inspect any supported Query field without importing into BODS Designer first.
- 100% of primary fixture direct nodes and reference edges rendered correctly, and 100% of included Query output mappings accessible.
- No unexpected network requests, exposed connection credentials or mutations of original XML.
- No unrelated semantic changes in passing P1 export tests.
- Track real review time compared with manual XML inspection after the MVP is available; no numeric productivity improvement is claimed yet.

## 15. Current increment and roadmap after the original MVP

The v0.2.0 JSON foundation and v0.2.1 compiled build are supplied. User reports verification useful but navigation, metadata organization and separated workspace are unsatisfactory. The current release is **v0.2.2 — Repository Redesign and Workspace Integration**, HTML only. No full RR/MC, corporate or native acceptance is asserted. The original P0/P1 gates remain.

| Version | Deliverable | Status / gate |
| --- | --- | --- |
| 0.1.4 | Read-only linked VS Code preview | Maintenance; no new VSIX |
| 0.2.0 | Portable catalog, approved import, browse/search, save/reopen | MC-01–16 regressions |
| 0.2.1 | Active repository, reference checks, schema fallback, AI context, approved registration | Observed implementation; RR-01–20 regressions |
| **0.2.2** | **Integrated workspace, hierarchy, actual object contents, metadata audit/repair, direct where-used** | Current; WS-01–18 in WORKSPACE_DESIGN_SPEC.md |
| 0.2.3 | Extended Object & Transform Viewer | Standalone read-only inspection. Further repository development is paused |
| 0.3 | Advanced mapping editing | Deferred; native acceptance prerequisite |
| 0.4 | Comparison, column lineage and impact analysis | Deferred |
| 0.5+ | Visual builder and other integrations | Separate approval |

Selected AI context export remains mandatory. No external AI integration is authorized.

### 15.1 Product requirements — reference repository

- Initialize once from explicitly approved BODS exports of datastores, table definitions, projects, jobs, workflows, dataflows and supported other kinds. Reopen one portable JSON per profile in subsequent sessions; maintain with occasional approved imports. No live repository connection or silent disk access. The active snapshot is the single source of truth for development references within that profile, not the ultimate authority on live SAP BODS state.
- Keep the selected repository active across XML Explorer and Repository navigation and replacement of working XML; show profile, revision, age/coverage and readiness. XML preview works without a repository but must explicitly state that no reference check has run.
- Before generation: search/select exact relevant objects, inspect included dependencies and missing references, and export/copy a minimized metadata package with known types, coverage and provenance, constraints against invention, and unresolved requirements. Explicit review of permitted content and transfer authorization before export; do not upload or call AI. Context is not a native XML template.
- After generation: on XML open/change and repository activation/update, run deterministic, scoped dependency checks and compare explicit working definitions with retained approved definitions. Distinguish matched, not registered, invalid, ambiguous/conflict, incomplete/unsupported, new definition and changed definition. Missing external dependencies must be actionable, not silently accepted. New local definitions are legitimate candidates, not hallucinations or proof of deployment. Use a separate readiness summary; no green validation pass for unknown checks.
- Enrich missing display schemas only from unique qualified compatible records; label catalog provenance; never replace conflicting explicit XML metadata, manufacture ports or mutate source XML. Validate supported mapping references in their actual scope, and report type/length/precision/scale/nullability contradictions only where evidence supports them. Do not expand P1 editing eligibility or bypass export checks.
- Provide visible results on nodes, field rows and a consolidated issue list with navigation to exact working object/field. Link to the matched repository definition; allow recheck, approved reference import, or identify prerequisites to create in BODS. No automatic creation, correction, promotion or native import. Allow explicit review/registration of approved new/revised BODS exports after native validation. Save a new JSON revision; open and recheck without recreating the repository.
- The VS Code extension stays a lightweight linked XML preview. No catalog persistence or new extension delivery. Preserve existing HTML viewer/editor and MC acceptance. Use existing portable schemaVersion 1 snapshots where possible; any necessary migration must be tested, explicit and non-destructive.

The detailed repository contract remains METADATA_CATALOG_SPEC.md revision 2.1. The current workspace contract is WORKSPACE_DESIGN_SPEC.md revision 1.0. Preserve the complete before/after/registration cycle and add:

- One desktop shell with persistent repository and working XML trees, center object tabs, inspector and Problems drawer. Datastore → owner/schema → table grouping, evidenced project and call hierarchy, canonical object identities and unresolved/conflict groups. Flat list only secondary search/review.
- Meaningful table columns and keys, actual control-flow/dataflow canvas and Query inspection from retained records, exact links between working XML and reference definitions, preserve selection/viewport/edits. Context selection directly from repository items. No automatic promotion or creation.
- Metadata integrity audit and repair (including observed discarded DIJobRef names), compatible snapshot roundtrip, explicit coverage and reimport guidance. Direct evidenced where-used across the active profile, not transitive lineage. Require actual built UI visual review at specified viewport sizes. No layout-only completion.

## 16. Known limitations, risks and open decisions

| Risk / unknown | Treatment |
| --- | --- |
| Exports may omit projects, workflows, source metadata or dependent objects | Display what is present; flag missing references; no fabricated hierarchy or fields |
| Unsupported control-flow and transform syntax | Generic fallback and diagnostics; no false wiring or invented semantics |
| Query text, expression tree and metadata may disagree | Inspect both; flag inconsistencies; disable edit for affected patterns |
| XMLSerializer may normalize lexical formatting | Retain original bytes; compare semantic changes; block export if preservation fails |
| Source tables can share names across schemas or flows | Resolve by qualified identity and local port scope |
| Corporate policy may block local HTML or file transfers | Test through approved IT process before deployment; do not bypass controls |
| Custom VSIX installation or execution may be restricted | Confirm corporate approval, installed VS Code version and extension policy before extension development/distribution; HTML remains primary |
| Reference sample includes internal metadata and may not be approved for personal use | Use sanitized/synthetic equivalents and exclude raw exports from repo/build |
| No full SAP XML grammar or import test environment established in this PRD | Do not promise universal support or importability; add fixtures incrementally |
| Exact native canvas coordinates not established | Use generated layout; repositioning is visual only |
| Product name, visual style and performance targets | Working defaults; confirm or adjust after first prototype |
| P1 expression subset and native export policy | Proposed safety-first design; validate each edit type before release |
| Catalog may be partial, stale or contain conflicting snapshots | Record provenance and coverage; explicit review and scoped identity; no proof of nonexistence from absence alone |
| Catalog persistence may expose sensitive metadata or be corrupted | Allowlist extraction, authorization, validated snapshots, user-managed backups, explicit save/reopen and removal; cannot erase earlier downloaded files |

No business mapping changes or schema corrections are requested by this PRD. This document does not authorize processing production data, changing connections, importing into production, or executing jobs.

## 17. Immediate implementation handoff

Implement the complete v0.2.2 milestone using the existing source repository. Read all seven Markdown documents; WORKSPACE_DESIGN_SPEC.md is the current UI/interaction contract and METADATA_CATALOG_SPEC.md preserves validation, trust and storage. Inspect the actual runtime types and source/test baseline before changing them. Deliver metadata audit and evidence-based repairs, derived repository hierarchy, unified shell with real object tabs/inspectors, direct where-used and integrated checks/context/import actions. Run WS-01–18 plus RR-01–20, MC-01–16 and applicable viewer/editor regressions. Test saved schemaVersion 1 compatibility, single-file offline HTML and actual UI at specified sizes. Report visual/test blockers rather than claim success. No new VSIX, database, server, AI API or advanced editing. Native and corporate acceptance remain separate.

## 18. Source basis and revision policy

- User discussion: personal Node.js development, corporate offline HTML deployment, viewer-first scope, BODS-style hierarchy and Query Editor, limited mapping changes only.
- User-provided object tree and Query Editor screenshots: navigation and layout reference.
- Primary XML: `CHARACTERISTICS_ALL.xml`; secondary XML: `staging_bener.xml`; structural counts verified by parsing the supplied files.
- Project XML construction and transform context: preserve unrelated objects, do not invent syntax or modify real connection properties, native import/validation remains necessary.

Revision 0.2: adds a deferred VS Code Desktop deployment option; HTML MVP scope, FR/NFR requirements, native BODS gates and XML baseline counts remain unchanged.

Revision 0.3: repository implementation notes for experimental mapping edits. Revision 0.4: user-reported initial VS Code trial and agreed VS Code-first catalog increment; clarifies metadata-only persistence exception, future validation roadmap and current handoff. Revision 0.5: user redirects v0.2.0 to standalone HTML; portable JSON is the primary storage contract, with catalog graph browsing and HTML-first follow-on validation/where-used analysis. Supersedes the v0.4 VS Code-first catalog choice. No new application tests or native SAP acceptance claimed by this documentation update.

Revision 0.6: integrates the existing HTML catalog into one repository-driven development workflow, advances selected AI reference export into v0.2.1, and retains all prior trust/export/native validation gates. Based on the latest user clarification and supplied compiled HTML/catalog; source repository and full test evidence were not supplied.

This PRD is the product scope baseline, not a comprehensive SAP format specification. Keep it updated when user-approved scope or acceptance criteria change. Record new XML observations in the technical specification and tests rather than silently expanding MVP scope. All implementation status and validation results must be reported based on completed tests, not planned features.

Revision 0.7: user rejects flat catalog navigation and separate pages after trying v0.2.1. Adds the mandatory workspace design, extraction audit and direct where-used milestone based on supplied build and XML/catalog evidence. No new application tests claimed.
