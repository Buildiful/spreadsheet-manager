# Spreadsheet Manager by Buildiful®

Remove rows, columns, and linked values from tabular data before exporting. Everything is processed locally in your browser.

## Quick start

Serve this directory with `python3 -m http.server 8000`, then open `http://localhost:8000/`. For GitHub Pages, publish the contents of this directory, including `.nojekyll`, at `https://buildiful.github.io/spreadsheet-manager/`.

## Workflow

1. Import CSV, TSV, XLSX (visible worksheets), or a ZIP containing CSV/TSV files. The first row is the header. Multiple files can be loaded together. Choose **Add reference files** to load lookup tables as reference-only, or use the **Reference only** switch on any loaded file. Reference-only files can supply excluded IDs and participate in all filtering and linking, but are never included in single-file, combined-table, ZIP or multi-sheet exports. Marking a file as reference-only does not itself exclude its rows or IDs.
2. In **All files**, choose a field name and click **Exclude everywhere** to exclude matching fields at any depth across all imported spreadsheets. Repeat for additional fields. Click the × on an exclusion to restore that field.
3. In **Columns**, group flattened array paths (e.g. `items[0]._id` and `items[1]._id`), top-level sections or individual columns. Choose **JSON properties** to include/exclude discovered properties inside structured cells without excluding the entire column. Search and include/exclude shown fields. Global exclusions override file-level selections and removing a JSON property also removes its descendants.
4. In **Rows**, exclude matching original rows by a selected field/path (including detected JSON scalar properties), using one or more values. Rules are ORed. Matches ignore case; blank checks ignore surrounding whitespace. In **Preview**, manually exclude or restore rows, review both source and filtered values, and page through rows and columns.
5. In **Linked data**, select a record ID field for each collection (defaults to exact `_id` if present; a detected JSON scalar field can also be selected). IDs from excluded rows are collected across all imported files before field removal, including reference files. You can also provide additional known IDs manually. Reference fields with known exact ID matches are listed first. Add rules on reference fields to exclude the full matching row, clear just the matching value, or clear the containing subsection. In JSON arrays, matching values or containing objects are removed, leaving other members intact. Entire-row exclusion cascades through configured rules until no new IDs are added. Matching IDs are exact and case-sensitive, ignoring surrounding whitespace. If a linked record has no known ID, import its collection or enter its ID manually.
6. Review flagged fields and the retained preview. Three optional cleanup switches clear remaining exact excluded-ID values, text containing standalone excluded-ID tokens (identifier-like tokens of at least eight characters), or unparseable structured-looking text and selected field-key markers in plain text. These switches clear matching values or cells, not entire linked rows. Use explicit link rules for that. An unresolved warning requires confirmation to export.
7. Export the current file or all exportable files; Excel supports separate worksheets or one stacked table. Multiple separate CSVs are delivered as a ZIP. Combining aligns fields by header and occurrence, not relational joins.

## File formats and limitations

- CSV/TSV supports UTF-8 (including BOM), BOM-marked UTF-16, quoted fields, multiline values, and comma/semicolon/tab separators. Irregular nonblank records are rejected. Completely blank physical lines in multi-column files are skipped.
- MongoDB Compass flattened headers use dot paths and numeric array indices. Valid JSON objects/arrays embedded in cells are indexed recursively. Global field-name exclusions remove matching JSON properties at every depth, and JSON path rules can remove selected properties or linked array members. When a JSON value is changed, it is reserialized without extra whitespace; exact numeric tokens, strings, and duplicate key entries are preserved. JSON-like text that could not be parsed and text containing selected quoted field-key markers are flagged; the optional cleanup switch clears matching values. JSON depth is limited to 160. Arbitrary prose, nonstandard serialization, encoded content and identifiers embedded within other tokens are not reliably understood.
- XLSX import reads visible sheet cell values, including cached formula results where present, with no formula evaluation. Formatting, hidden sheets, drawings, images, hyperlinks, workbook metadata, macros and styles are not reproduced. Excel formatted dates and numbers may be read as their underlying values. XLS legacy binary files are not supported.
- Excel exports are new .xlsx workbooks with literal text cells to preserve identifiers, leading zeros and formula-looking values. Excel worksheet and cell length limits apply. CSV formula protection is enabled by default; it prefixes potentially formula-like text with an apostrophe. Uncheck it only if exact raw CSV values are required and the reader will not interpret formula-like text.
- ZIP input is limited to 350 MB uncompressed. Very large workbooks may exhaust browser memory; import or export subsets if needed. ZIP compression/decompression uses native browser Streams APIs; use a recent browser or extract ZIP archives locally first.
- Filtering is not automatic anonymization: review source fields, free text, media references and identity mappings before sharing. Excluding an ID field is not the same as removing rows connected to that ID. Link rules must be deliberately applied to each reference field when whole records or subsections are sensitive. The residual cleanup switches do not infer identity from names or infer semantic relationships. There is no guarantee of de-identification or removal of data that is not represented by exact values and selected fields.

## Privacy and analytics

Imported and reference-only files, rules and output never leave the browser through this tool. Data is held in memory until the page is closed or refreshed. The theme preference may be stored locally. The included Buildiful Analytics v2.1.0 module is independent of processing; only the allowlisted action names `import_files`, `export_csv`, and `export_xlsx` may be sent, as well as standard page measurement where enabled. See [Privacy](privacy.html) and [ANALYTICS.md](ANALYTICS.md). Deployed GA4 and regional configuration should be verified separately.

## Tests

Run the synthetic, dependency-free format and filtering tests with `node tests/filters.mjs` from this directory (Node.js 22+).

## Licensing

Application source is MIT licensed. Buildiful® names, logos and other brand assets are excluded; see [TRADEMARKS.md](TRADEMARKS.md).
