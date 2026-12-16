# BODS Explorer for VS Code Desktop

Open a local DataIntegratorExport XML file in a trusted VS Code window. Run **BODS Explorer: Open Preview to the Side**. Move the XML cursor to follow an object, or select a visual object to reveal its XML opening tag. **Follow Cursor** controls automatic navigation. **Reveal in XML** works with following turned off. The native text editor owns edits, saves and undo. The preview refreshes from the unsaved buffer after a short pause.

If XML becomes invalid, navigation pauses until the document parses again. The preview runs offline and uses the active local document only.

Select a Script, Merge, or transform on the canvas to inspect it. Double-click or press Enter on the node to open a detail tab. Scripts and script functions show the full decoded source when the export includes `ui_script_text`, including SQL, comments, and quoted values. **Copy script** copies that text. The preview treats scripts as read-only text.

Merge lists each resolved upstream input and identifies declared or derived schemas. Pivot, Case Operation, Map Operation, Table Comparison, Key Generation, and Map CDC Operation show available configuration and schemas. Nested control blocks show branch membership and retain source navigation.

Data Flow annotations appear as selectable sticky notes. Use **Hide annotations** or select a note to inspect its full text and reveal its XML. SQL transforms show the original SQL, available configurations, declared output fields, and safe properties. Case outputs have named edges, explicit default flags, and condition inspectors. The native XML cursor follows into the matching SQL configuration, output field, or Case branch. All inspectors are read-only.

Open **Variables & Parameters** on a Job or Workflow to inspect declarations and available job defaults. Select a variable name to reveal its declaration. **Reveal default** opens the matching job property in the native editor. The preview updates from the unsaved editor buffer.
