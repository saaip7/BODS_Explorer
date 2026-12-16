# BODS Explorer — Observed XML Format Specification

| Item | Value |
| --- | --- |
| Revision | 0.1 |
| Status | Observed structural evidence and proposed parser rules; not an official SAP schema |
| Target | SAP Data Services 14.4 exports |
| Scope | P0 viewing, P1 limited mapping editing |
| Related documents | `PRD.md`, `ARCHITECTURE.md`, `AGENTS.md` |

## 1. Evidence and usage rules

This document is based on direct XML parsing of the supplied `CHARACTERISTICS_ALL.xml` and `staging_bener.xml` files and the requirements in `PRD.md`. It is not a complete grammar or a claim that any generated XML imports successfully. The primary file is the main compatibility case; the secondary file covers workflow/control-flow and staging patterns. No BODS runtime, native import or managed browser test was performed.

Examples below use synthetic names and omit unrelated attributes, connection properties and business logic. They are structural illustrations, not complete importable fixtures. Use raw exports only in the authorized environment. Do not copy actual connection identifiers, credentials, scripts, paths, custom object names or record values into source control, documentation or tests. Test with synthetic or explicitly approved sanitized equivalents. Preserve actual spelling when reading a permitted file; do not silently normalize schema names.

Evidence status: **observed** means present in the inspected exports; **proposed** means a parser/design choice; **unverified** means additional examples/native tests are required. Never turn an assumption into an observed fact.

## 2. Root and definition inventory

Observed root:

```xml
<DataIntegratorExport repositoryVersion="14.4.0.0000" productVersion="14.4.0.565">
  <!-- top-level definitions -->
</DataIntegratorExport>
```

The secondary sample uses product version `14.4.0.165` with the same repository version. Require a well-formed supported root, read both version attributes, warn on untested versions and reject DTD/entity declarations before parsing. Count direct children rather than all descendants. Names and attributes are case-sensitive XML; `typeId` and `typeID` both occur in different node kinds, so do not globally normalize them. Tag and context, not numeric IDs alone, drive supported type detection.

| Direct root child | Meaning | Evidence |
| --- | --- | --- |
| `DIJob` | Job | Both |
| `DIWorkflow` | Workflow | Secondary |
| `DIDataflow` | Dataflow | Both |
| `DITable` | Table metadata definition | Both |
| `DIFlatFileDatastore` | Flat-file format metadata | Primary |
| `DIDatabaseDatastore` | Database connection definition | Secondary; sensitive, no configuration display |
| `DIScriptFunction` | Script function definition | Secondary; safe read-only fallback |
| Project definition | Project grouping | Not present in either inspected sample; specialized parser unverified |

Unsupported definitions remain present in DOM and represented in an appropriate object group with a safe label and diagnostic. Do not assume that an export includes every referenced object, table or connection.

## 3. Job / Workflow structure

Observed `DIJob` and `DIWorkflow` definitions have a `name` attribute. `DISteps` contains execution steps. `DICallStep/@calledObjectType` is `Workflow` or `Dataflow` in the inspected samples; `@name` refers to the corresponding definition. The primary Job calls three Dataflows directly; no Workflow or Project definition is included. Secondary Job calls one Workflow under Try; that Workflow contains seven Dataflow calls and intervening scripts.

The workspace specification records 21 direct `DIProject/DIJobRef/@name` occurrences across two Projects in the larger export. v0.2.2 retains safe, exact Job names at that path and resolves them by kind and name. Membership gives no execution order or proof of deployment. Older snapshots can contain null names. The original approved export is needed to recover them. Synthetic tests cover named, missing, and withheld membership as well as references to a Job defined in another export.

Synthetic outline (not an import artifact):

```xml
<DIJob name="JB_DEMO" typeId="2">
  <DIVariables>
    <DIElement paramType="GLOBAL" name="$BATCH_ID" datatype="VARCHAR" size="12"/>
  </DIVariables>
  <DISteps>
    <DICallStep typeId="0" calledObjectType="Dataflow" name="DF_DEMO"/>
  </DISteps>
</DIJob>
```

Observed nesting in secondary sample:

```xml
<DISteps>
  <DIScript>
    <DIUIOptions>
      <DIAttribute name="ui_display_name" value="SR_DEMO"/>
      <!-- script text omitted from this example -->
    </DIUIOptions>
  </DIScript>
  <DITryStep>
    <DIUIOptions/>
    <DISteps>
      <DICallStep calledObjectType="Workflow" name="WF_DEMO"/>
    </DISteps>
    <DICatch>
      <DIUIOptions/>
      <DISteps/>
    </DICatch>
  </DITryStep>
</DISteps>
```

Observed job variables appear as `DIVariables/DIElement` with name, paramType, datatype and optional size. Script display metadata includes `DIUIOptions/DIAttribute[@name='ui_display_name']` and `ui_script_text` when present. The standalone working XML Script inspector displays the full decoded `ui_script_text` as inert text. Structured script steps can contain `DIAssignmentStep`, `DIExpression` and function-call steps. The structured view withholds protected expressions. The viewer protects declared variable values and does not execute scripts.

Proposed resolver: index `(kind, name)` to a list of definitions; resolve a call only on unique exact match; retain call occurrence identity. Walk direct nested step containers; preserve sequencing in observed blocks and represent Try/Catch as separate paths. Show unknown steps without inventing control edges. Detect recursive calls on current expansion path. Project membership, explicit parallel/conditional/loop variants and their execution semantics need separate evidence. Never infer job run order from project membership or dataflow definition order.

## 4. Dataflow node model and port resolution

`DIDataflow/@name` identifies the definition. Direct children of `DIDataflow/DITransforms` are the graph nodes. Nested schema/expressions/loader configuration are metadata, not independent graph nodes.

| Node tag | Display kind | Input port evidence | Output port evidence |
| --- | --- | --- | --- |
| `DIDatabaseTableSource` | Source | None in observed shape | `DIOutputView/@name` |
| `DIFileSource` | File source | None in documented shape | `DIOutputView/@name` |
| `DIQuery` | Query | `DISelect/DIFrom//DITableSpec/@name` | `DISchema/@name` |
| `DITransformCall` with `name="Merge"` | Merge | direct `DIInputView/@name` (ordered) | `DISchema/@name` |
| `DIDatabaseTableTarget` | DB target | direct `DIInputView/@name` | None in observed shape |
| `DIFileTarget` | File target | direct `DIInputView/@name` | None in observed shape |
| Other | Unknown | Only verified explicit ports; do not scan expressions | Only verified explicit ports |

`DIQuery` lacks a direct name attribute in these samples; output schema name is the reliable label and port. For other nodes, use known safe name/display metadata, then tag fallback. Visible name is not unique identity. A source/target sharing the same physical table name is still a distinct node. `DIUIOptions` can contain display names; never treat a UI label as a port unless evidenced.

Synthetic illustration, intentionally shows the source after its consumer to test order independence:

```xml
<DIDataflow name="DF_DEMO">
  <DITransforms>
    <DIQuery>
      <DISchema name="QR_DEMO"/>
      <DISelect>
        <DIProjection/>
        <DIFrom><DITableSpec name="SRC_DEMO"/></DIFrom>
      </DISelect>
    </DIQuery>
    <DIDatabaseTableTarget datastoreName="DS_DUMMY" ownerName="TRNSFRM" tableName="TABLE_B">
      <DIInputView name="QR_DEMO"/>
    </DIDatabaseTableTarget>
    <DIDatabaseTableSource datastoreName="DS_DUMMY" ownerName="STAGING" tableName="TABLE_A">
      <DIOutputView name="SRC_DEMO"/>
    </DIDatabaseTableSource>
  </DITransforms>
</DIDataflow>
```

Numeric `typeId` values are omitted from this illustration; use actual fixture values when constructing test exports. Resolve source output `SRC_DEMO` → Query → DB target. Two-pass algorithm:

```text
for each flow:
  nodes = all direct children of DITransforms
  outputs = multimap of verified local output names to port identities
  for each node:
    for each verified input reference in node:
      candidates = outputs[reference.name]
      if exactly one candidate: emit edge with input/output evidence
      else: keep input unresolved and issue missing/ambiguous diagnostic
```

Do not wire by XML order, name prefix, physical table name, lookup references, or across flows. Retain repeated input occurrences separately (no automatic dedup). Detect duplicate ports even if no consumer exists; do not silently choose first. Unknown nodes must remain visible even if they have no known edges. Use generated layout (LR for dataflows; TB for control flow). Original canvas coordinates not established. Repositioning is presentation only.

## 5. Query schemas and mapping expressions

### 5.1 Observed representation

The primary and secondary samples both use ordered output `DISchema/DIElement` entries with a corresponding ordered `DISelect/DIProjection/DIExpression` list. All 29 primary Queries and seven secondary Queries have equal output/projection counts. All 1,568 primary and 142 secondary output fields have exactly one UI mapping attribute, with exact decoded equality to corresponding projection `@expr`.

**Important path distinction:** Query field UI mapping is stored under `DIElement/DIAttributes/DIAttribute`, whereas table metadata mapping text is under `DIColumn/DIProperties/DIAttribute`. Do not confuse them or globally search by attribute name. Support alternate Query metadata container only when actually evidenced.

Synthetic example of a direct mapping:

```xml
<DIQuery>
  <DISchema name="QR_DEMO">
    <DIElement name="OUTPUT_FIELD" datatype="VARCHAR" size="30">
      <DIAttributes>
        <DIAttribute name="ui_mapping_text" value="SRC_DEMO.FIELD_A"/>
      </DIAttributes>
    </DIElement>
  </DISchema>
  <DISelect>
    <DIProjection>
      <DIExpression isString="true" expr="SRC_DEMO.FIELD_A">
        <COLUMN_REFERENCE qualifier1="SRC_DEMO" column="FIELD_A"/>
      </DIExpression>
    </DIProjection>
    <DIFrom><DITableSpec name="SRC_DEMO"/></DIFrom>
  </DISelect>
</DIQuery>
```

Query fields have `name`, `datatype`, optional `size`, `precision`, `scale` and any explicitly available nullable/description metadata. Preserve order. Do not infer NOT NULL from missing nullable attribute. `isString="true"` is an observed serialization attribute even for numeric expressions, not a proof of output datatype.

Proposed field pairing: match by ordinal only for supported simple projection/schema shape with matching counts. Verify `ui_mapping_text` against `DIExpression/@expr` after XML decoding, retaining literal whitespace. On count mismatch show independent schema and projection lists; do not invent correspondence. On mismatched text or missing tree, surface warning and show both safe representations; disable edits. Copy the full permitted expression, not truncated display text. Do not evaluate expressions.

The experimental v0.1.3 editor checks existing direct-reference trees against both decoded mapping strings. The reference-only synthetic example exercises database table lookup by logical datastore, owner and name, preservation of WHERE and ORDER BY, and re-editing the downloaded XML. Eligible inputs require explicit nullability and compatible INT or sized VARCHAR types. A missing or blank Query nullable attribute requires a verified sole destination with explicit constraints as described in section 7. Static round trips cover qualified references, INT zero, zero-length VARCHAR and NULL. These checks provide no native BODS acceptance evidence. The primary export contains 339 single-column rtrim_blanks calls with matching DI function trees and exact expression text. Experimental removal requires one bare COLUMN_REFERENCE child, the verified name and type attributes, matching UI and projection text, and compatible VARCHAR fields. General functions, nested calls and other datatypes remain read-only.

### 5.2 Expression tree patterns

Observed projection root child counts for primary file:

| Root child | Count |
| --- | ---: |
| `COLUMN_REFERENCE` | 939 |
| `FUNCTION_CALL` | 603 |
| `CONSTANT_NULL` | 21 |
| `CONSTANT` | 5 |
| Total | 1,568 |

Examples are synthetic values in observed shapes:

```xml
<DIExpression isString="true" expr="SRC_DEMO.FIELD_A">
  <COLUMN_REFERENCE qualifier1="SRC_DEMO" column="FIELD_A"/>
</DIExpression>
<DIExpression isString="true" expr="0">
  <CONSTANT value="0" datatype="INT"/>
</DIExpression>
<DIExpression isString="true" expr="''">
  <CONSTANT value="" datatype="VARCHAR" size="0"/>
</DIExpression>
<DIExpression isString="true" expr=" NULL ">
  <CONSTANT_NULL/>
</DIExpression>
<DIExpression isString="true" expr="rtrim_blanks(SRC_DEMO.FIELD_A)">
  <FUNCTION_CALL name="rtrim_blanks" type="DI">
    <COLUMN_REFERENCE qualifier1="SRC_DEMO" column="FIELD_A"/>
  </FUNCTION_CALL>
</DIExpression>
```

Nested functions, lookup calls, comparison trees, casts, constants and variable references are viewable as text where safe. `VARIABLE_REFERENCE` is observed within expressions; it is not a top-level projection child in the primary fixture. No full AST grammar, function signatures, coercion rules, quote escaping or SQL equivalence is established. Preserve tree exactly for unsupported expressions. Do not reconstruct executable logic from pretty text alone. A string constant containing spaces is different from an empty string and from NULL. Preserve XML entities through DOM decoding and serialization; do not hand-concatenate XML attributes.

The primary reference has `VARIABLE_REFERENCE/@name` and binary `LOGICAL_OP/@op` trees in WHERE. Observed operator values are `AND`, `OR`, `EQ`, `NE`, `GE`, `LE`, and `GT`. v0.2.1 checks supported qualified column operands under these trees and leaves predicate semantics, unqualified operands, and cross-call variable scope unverified. The observed `FUNCTION_CALL/@type` is `DI`. That marker alone does not distinguish a custom function binding from a built-in call.

## 6. Query tabs, conditions and ordering

| Tab | Evidence | Display rule |
| --- | --- | --- |
| Mapping | `DISchema/DIElement` paired with `DISelect/DIProjection/DIExpression` | Selected field full expression and type |
| SELECT | `DIProjection/DIExpression`; represented settings | Ordered projections; do not infer DISTINCT from process options |
| FROM | direct `DISelect/DIFrom` and descendant `DITableSpec` | All inputs; show aliases/join form only where evidenced |
| WHERE | `DISelect/DIWhere/DIExpression` | Full decoded predicate; preserve nesting |
| ORDER BY | `DISelect/DIOrderBys/DIOrderBy` | Ordered expression and `@direction` |
| GROUP BY | No primary or secondary positive example established here | Absent vs unsupported; add tested positive fixture |
| Advanced | Query `DIAttributes/DIAttribute` | Safe known properties, not invented defaults |

Synthetic WHERE example for two observed-style FROM entries (not complete BODS syntax for every join variant):

```xml
<DIFrom><DITableSpec name="SRC_A"/></DIFrom>
<DIFrom><DITableSpec name="SRC_B"/></DIFrom>
<DIWhere>
  <DIExpression expr="SRC_A.KEY = SRC_B.KEY">
    <!-- structured predicate omitted from illustration -->
  </DIExpression>
</DIWhere>
<DIOrderBys>
  <DIOrderBy direction="ASC">
    <DIExpression isString="true" expr="SRC_A.KEY">
      <COLUMN_REFERENCE qualifier1="SRC_A" column="KEY"/>
    </DIExpression>
  </DIOrderBy>
</DIOrderBys>
```

The primary multi-input Query uses two `DIFrom` elements and predicates in `DIWhere`; do not split join predicates and filters incorrectly or assert a join type that is not explicitly established. In P0, a faithful FROM/WHERE viewer is enough. Explicit JOIN syntax, alias attributes and GROUP BY require further evidence; do not guess tag names. Lookup tables referenced inside expressions are not physical flow ports. Display lookup expressions, not extra invented canvas nodes.

Observed Query attributes include `distinct_run_as_separate_process`, `group_by_run_as_separate_process`, `join_run_as_separate_process`, `order_by_run_as_separate_process` and `run_as_separate_process`. These describe execution options, not proof that DISTINCT/GROUP BY/JOIN/ORDER BY actually exists. Only render documented/verified interpretation; otherwise show safe raw property name/value.

## 7. Source/target table metadata

Database source and target attributes observed: `datastoreName`, `ownerName`, `tableName` (target also `typeID`, `bulkLoader`; source `typeId`). A top-level `DITable` has `name`, `owner`, `datastore`, `database`, `description`. Fields are direct `DIColumn` children with datatype, size, precision/scale, nullable and `DIProperties` where available. Physical identities must include schema and datastore and database when available. If node omits database, consider the matching datastore/owner/name candidates, resolve only a single compatible definition and report ambiguity if multiple; never select an arbitrary database. Display only authorized safe labels. Primary staging source table definitions are omitted; `DIOutputView` elements have names but no child column schemas in all ten source nodes. Do not fabricate missing metadata from Query references.

In the primary reference, all 1,568 Query output elements omit the nullable attribute. All 644 columns in the 12 table definitions have explicit nullability. Each database target has a unique table definition and a directly connected Query. Across these 12 pairs the field counts, names and order agree, and all 644 table mapping strings match both the corresponding Query UI mapping and projection after XML decoding. Table nullability describes the physical column. Query output nullability remains unknown. The file includes logical datastore references and connection-related properties with zero database datastore definitions.

The editor binds a table through its uniquely resolved target and single direct Query writer. It checks all column names, ordinals, counts and mapping strings before linking any field. Each edited field must also have matching datatype and dimensions. With omitted or blank Query nullability, the bound physical column can constrain a replacement only when this target is the sole consumer. The input must have known nullability. The original Query schema is preserved. Ambiguous writers, missing constraints and conflicting copies prevent the correction. Protected configuration blocks XML generation even when these checks succeed.

Table mapping metadata can duplicate or represent a different expression from Query projections. A mapping edit must not globally update matching text in table definitions. Prove exact affected relationships and test native import; otherwise keep that mapping read-only.

Reader attributes observed include `array_fetch_size`, `cache`, `enable_partitioning`, `package_size`, `reader_template_table`, and others. Allowlist harmless settings; do not show connection_port or overflow file locations by default.

Observed target nested loader configuration path:

```text
DIDatabaseTableTarget/DIAttributes/
  DIAttribute[@name='ldr_configurations']/LDRConfigurations/LDRConfiguration
```

Child tags observed include `loader_auto_correct`, `auto_correct_using_merge`, `loader_drop_and_create_table`, `loader_load_choice`, `loader_xact_size`, `loader_bulk_load`. Show raw safe values and configuration selection if unambiguous; do not infer operational append/replace semantics from unknown enums or assume default selection. Withhold pre/post load SQL (`loader_pre_load1`, `loader_post_load1`, `sql_text`) and path/connection values. Never modify loader configuration in P0/P1.

SAP documents table primary keys at `DITable/DIPrimaryKey/DIPrimaryKeyColumn/@name` and index columns at `DITable/DITableIndex/DIIndexColumn/@name`. The viewer matches key columns by exact name and omits physical index names. Synthetic tests cover these paths, identical table names in different owners, and 224 tables grouped by datastore. [SAP Integrator Guide, Database table](https://help.sap.com/doc/ace9cae2f4cf408883eb0120b494f3dd/2025.00/en-US/ds_2025_integrate_en.pdf#page=184)

## 8. Merge and file outputs

Observed Merge shape (synthetic names):

```xml
<DITransformCall name="Merge">
  <DIInputView name="QR_LEFT"/>
  <DIInputView name="QR_RIGHT"/>
  <DISchema name="Merge"/>
</DITransformCall>
```

Primary Merge has two ordered input refs and an explicitly named but **empty output schema**. Render both input edges and its output edge. Do not present a fabricated output field list. A future inferred schema may be shown only with explicit labeling and verified matching input fields/types; inferred fields alone must not authorize mapping edits. Do not claim SQL UNION/UNION ALL semantics solely from the transform name.

File target observed attributes: `formatName`, `filename`, `typeId`; direct `DIInputView` defines input. Match `formatName` against a unique top-level `DIFlatFileDatastore/@name`. Format metadata uses `DISchema/DIElement` (schema may have no name) and `DIAttributes/DIAttribute`. All four primary file formats contain 47 fields. Safe settings may include `column_delimiter`, `row_delimiter`, `text_delimiter`, `write_column_header`, `write_bom`, `date_format`, `file_format`; display raw decoded values without assuming default behavior. Hide `filename`, `file_location`, `root_dir`, `file_name` and sensitive environment information unless explicitly safe; never read or write the path. Only local selected XML is processed.

SAP documents `DIFileSource/@formatName` and its direct `DIOutputView/@name`. The viewer uses the same flat-file format lookup for both source and target. Synthetic tests cover the reference and its outgoing edge. Compatibility with an approved native export containing this shape remains pending. [SAP Integrator Guide, File format as a source](https://help.sap.com/docs/SAP_DATA_SERVICES/ab33122a997f40d89e340549ff0bced8/574ae1ad6d6d1014b3fc9283b0e91070.html)

## 9. P1 editing and preservation contract

Candidate replacement categories for native validation include direct qualified column reference, string/numeric constant, NULL; optionally removal of a simple wrapper by replacing it with a supported expression. These are proposed categories, not proven native-compatible edits. Nested arbitrary functions, lookups and predicates are view-only. Field types/order, names, dataflow connections, target tables, datastores and all other properties are out of scope.

A safe edit requires all of the following:

1. Identify exact Query and field by scoped identity and verified ordinal; check current UI text, projection text and structured expression consistency. Check related metadata and downstream serialization where relevant. Unknown association → no edit.
2. Parse a narrow allowlisted replacement grammar. Resolve new column against known input schema; validate known datatype, size/precision/scale and nullability. Unknown compatibility → no edit. Establish specific XML shape and literal escaping from tested fixtures (the observed `0`, empty string and NULL examples do not prove arbitrary constant serialization).
3. Update exactly the paired `DIElement/DIAttributes/DIAttribute[@name='ui_mapping_text']/@value`, `DIExpression/@expr`, expression AST child and any specifically verified dependent metadata. Retain other attributes and nodes. Never global search-and-replace.
4. Reparse candidate XML; compare semantic diff with intended edit paths; preserve unrelated content, comments and meaningful whitespace. Rebuild graph/field indexes, verify no unintended changes. Fail transaction on discrepancy. No-op export retains original bytes when permitted.
5. Reject exports with prohibited connection definitions/configuration or other sensitive content under PRD NFR-06; do not auto-strip or alter bindings. Save As new file; original bytes unchanged.
6. Require authorized isolated native BODS test import and validation for each edit category. Use exact approved dummy references, no real datastore updates, no production overwrite or execution. Static XML checks alone are not native validation.

A narrow editor is optional to ship if native testing or safety policy enforcement is not available. Keep P0 usable independently.

## 10. Verified acceptance baselines

Counts below were reproduced by direct parsing during preparation of this document. They are structural compatibility checks, not claims of SAP semantic correctness.

| Metric | Primary | Secondary |
| --- | ---: | ---: |
| Jobs | 1 | 1 |
| Workflows | 0 | 1 |
| Dataflows | 3 | 7 |
| Projects | 0 | 0 |
| Queries | 29 | 7 |
| Database sources | 10 | 7 |
| Database targets | 12 | 7 |
| File targets | 4 | 0 |
| Merge | 1 | 0 |
| Total direct nodes | 56 | 21 |
| Table definitions | 12 | 14 |
| File format definitions | 4 | 0 |
| Query output fields | 1,568 | 142 |
| Query UI text/projection exact mismatch | 0 | 0 |
| Database datastore definitions | 0 | 2 (sensitive) |

Primary has six job global variable declarations. Physical table fields: eight definitions with 57 columns (Transform/Cleanse), four with 47 columns (Preload). The primary uses `TRNSFRM`, `CLEANSE`, `MASTER0` as actual layer identifiers, regardless of alternate naming in project context. Preserve exact export names and do not propose schema corrections.

| Primary stage | Sources | Queries | Merge | DB targets | File targets | Nodes | Edges | Query fields |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Transform | 2 | 13 | 1 | 4 | 0 | 20 | 20 | 736 |
| Cleanse | 4 | 4 | 0 | 4 | 0 | 12 | 8 | 228 |
| Preload | 4 | 12 | 0 | 4 | 4 | 24 | 20 | 604 |
| Total | 10 | 29 | 1 | 12 | 4 | 56 | 48 | 1,568 |

All 48 primary input references have exactly one local matching output. Primary Query field/projection counts agree in all 29 Queries. Secondary has seven simple source→Query→DB target flows (14 edges, all uniquely resolved by the same structural check). The MDG cleanse Query count is 57, not 58.

### 10.1 Reviewed topology oracle (role labels, not literal object names)

These semantic role labels anonymize the primary graph; tests using approved local fixtures must associate each role with actual XML node identity. Do not hardcode this topology in the application. Check each edge, not just totals.

Transform common portion (12 edges):

```text
source attributes -> sort attributes
sort attributes -> rank attributes
rank attributes -> current attributes
source values -> normalize value keys
current attributes -> value query
normalize value keys -> value query
current attributes -> attribute candidate query
attribute candidate query -> Merge (input 1)
value query -> Merge (input 2)
Merge -> sort rows
sort rows -> rank rows
rank rows -> transform query
```

For each of four characteristic branches, two further edges: transform query → branch target Query → branch DB target (8 edges). Total 20. Cleanse: four independent source → cleanse Query → DB target chains (8 edges). Preload: for each branch five edges: source → batch Query → preload Query → DB target; preload Query → CSV Query → file target (20 edges). No cross-dataflow graph edges are inferred from matching physical tables.

### 10.2 Minimum fixture matrix

| Test shape | Expected behavior |
| --- | --- |
| Primary structure, source after consumer | Correct 56 nodes/48 edges; no invented Project/Workflow |
| Secondary structure, Job→Workflow→DF + Try/Catch | All 7 calls navigable, original script text visible when provided in the export, Catch separate |
| Duplicate output name or missing input | No fabricated edge, contextual diagnostic |
| Same table name in multiple schemas | Qualified metadata resolution |
| Merge empty schema | Graph correct, schema unavailable/inferred label only |
| Output/projection mismatch | No guessed mapping; read-only warning |
| Long function, lookup, string spaces, NULL, XML entities | Faithful safe text; no eval |
| WHERE multi-input; ORDER BY | Original predicates/order/direction |
| Explicit joins/GROUP BY/Project membership/parallel blocks | Require additional observed positive fixture before claiming support |
| Unknown transform | Placeholder, preserve XML, no invented semantics |
| Malformed XML, DTD, wrong root, script-like text | Reject unsafe input or render safely as text |
| P1 replacement/reset/export | Intended semantic diff only; reject unsafe or unsupported edits; native validation |

## 11. Unverified areas / evidence backlog

Project membership format, additional transform types, ABAP flows, aliases and explicit joins, GROUP BY, parallel/conditional/loop control, original canvas coordinates, complete expression grammar and native validation remain open. Larger repository and datastore exports can be used for future compatibility tests only in approved environments. Do not expand MVP to support them all. Keep the viewer resilient to unsupported objects. When adding support, record tag/path, minimal sanitized fixture, expected results, parser/test update and whether native import was actually tested. Never invent proprietary syntax. This is a living technical reference; `PRD.md` remains the scope authority.
## 12. v0.2.3 standalone inspection

- Script display metadata is read from direct `DIUIOptions`, `DIOptions` or `DIAttributes` entries. `DIScript` supports direct assignment, expression and function-call steps with `DIExpression/@expr`, plus explicit function and variable reference elements. For functions, the viewer recognizes explicit `DIParameters/DIElement`, `DIVariables/DIElement`, and consistent textual `returnDatatype` or `returnType` declarations. The original-text view shows the full decoded `ui_script_text` as inert text. Structured fallbacks retain the display policy. [SAP Integrator Guide, Script](https://help.sap.com/docs/SAP_DATA_SERVICES/ab33122a997f40d89e340549ff0bced8/574afaae6d6d1014b3fc9283b0e91070.html)
- `DIParallelStep` and `DIIfStep` display explicit child step containers, including wrappers with their own `DISteps`. Conditions use supported direct expression declarations. Dotted links show containment or branch membership. The viewer does not infer concurrency schedules, branch joins, unsupported wrappers, or predicate outcomes.
- Named `DITransformCall` tags display direct `DIInputView` references and declared `DISchema` or `DIOutputView` fields, with exact per-port upstream links. A small allowlist handles explicit typed settings, logical identifiers, and recorded expressions. Unrecognized settings remain unavailable. Merge's input comparison is labeled derived when the output is undeclared, and never feeds the mapping editor. Alternate native serialization variants and missing transform internals remain unverified.
- The available primary compatibility XML contains the verified two-input Merge without output fields. The other new node paths are exercised by the sanitized fixture. LIST_DS.xml and staging_bener.xml were unavailable locally. The inspection projection is local to the HTML working view. The parser model used for verification, trusted import, AI context and editing retains its existing scope.

## 13. v0.2.4 annotations, SQL and Case

- Both local reference exports store annotations under `DIDataflow/DIUIOptions/DIAnnotation`. The viewer reads `@name` and the single direct `DIAttribute[@name='ObjectDesc']/@value`. Neither reference includes coordinates. The viewer accepts an explicit numeric `@x` and `@y` pair, tested with synthetic XML. Unpositioned notes use a separate area below the flow. Alternate coordinate formats remain unverified.
- `DITransformCall[@name='SQL']` declares its output and fields in `DISchema`. `DIUIOptions/DIAttribute[@name='ui_display_name']` supplies its preferred label. SQL configurations appear under `DIAttributes/DIAttribute[@name='sql_transform_configurations']/SQLTexts/SQLText`, with type and version attributes on `SQLText` and statement text in its direct `sql_text` child. `typeId` is shared with other transforms and does not identify SQL. Statement text passes the display policy and retains decoded line breaks, entities, indentation and trailing whitespace.
- `DICase/DISwitch` gives the Case branch order, label, named `outputView`, explicit `isDefault` flag, and optional direct `DIExpression`. UI text keyed by the output name is supplementary. The candidate uses `LOGICAL_OP`, `FUNCTION_CALL` and `COLUMN_REFERENCE`, and its default switch has no condition expression. The Case `DISchema` is empty. The viewer shows the upstream schema separately and labels any branch schema derived from that exact single input.
- The INSCOPE sample has five SQL outputs connected to Merge, then one Query and one target. The Case candidate has one SQL output feeding three switch outputs, each connected to its own Query and target. Both graphs have eight nodes and seven edges. The viewer resolves each edge in its own data flow. SQL and annotation bodies are excluded from trusted snapshots and context exports.

## 14. Job variable defaults

The primary export declares six `GLOBAL` variables of type `VARCHAR(3)` in `DIJob/DIVariables/DIElement`. Their job defaults appear as single-quoted literals in the same job's `DIAttributes/DIAttribute`. Each attribute name is `job_GV_` followed by the exact declared variable name, including the leading `$`. A declaration can exist without that matching property.

The working XML viewer lists explicit variables and parameters and displays supported, unprotected job defaults. It edits existing simple quoted `VARCHAR` defaults with a unique binding and verified length. The primary export permits previews under the existing guarded editor and remains blocked for XML download. An eligible reference-only copy uses the normal transactional Save As flow. Native validation is pending.
