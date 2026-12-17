# Trellis Python SDK

The SDK provides in-memory spreadsheet models, Trellis binary workbook encoding,
and optional pandas and Polars conversion. Install from this directory with
`python -m pip install .`. For DataFrame conversion, install `.[pandas]` or
`.[polars]`.

Read and write a workbook without a running server:

```python
from trellis import BinaryCodec, Workbook

workbook = Workbook("Sheet1")
workbook.active_sheet.set_cell(0, 0, "42", 42)
encoded = BinaryCodec.serialize(workbook)
restored = BinaryCodec.deserialize(encoded)
assert restored.active_sheet.get_cell(0, 0).value == 42
```

Rows and columns are zero-indexed. The SDK stores cell values and formulas; it
does not recalculate formulas in this offline example.

## 1.0.1 preview changes

This SDK version preserves explicit `None` values separately from empty
strings, including through a binary workbook round-trip. DataFrame conversion
rejects duplicate exported or imported column labels instead of combining
columns, and rejects negative header rows. These changes concern the Python
SDK; the JavaScript workspace and the C kernel have separate build outputs.
