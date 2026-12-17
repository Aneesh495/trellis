"""
Unit tests for DataFrame interop and column dictionary conversions.
"""

import unittest
from trellis import BinaryCodec, Sheet, Workbook, to_column_dict, from_column_dict, to_dataframe, from_dataframe


class TestDataFrameInterop(unittest.TestCase):
    def test_column_dict_roundtrip(self):
        records = {
            "Ticker": ["AAPL", "MSFT", "GOOG"],
            "Price": [180.5, 330.0, 135.2],
            "Volume": [10000, 25000, 15000]
        }

        sheet = from_column_dict(records, "Tickers")
        self.assertEqual(sheet.name, "Tickers")
        max_r, max_c = sheet.get_bounds()
        self.assertEqual(max_r, 3)
        self.assertEqual(max_c, 2)

        # Check headers
        self.assertEqual(sheet.get_cell(0, 0).value, "Ticker")
        self.assertEqual(sheet.get_cell(0, 1).value, "Price")
        self.assertEqual(sheet.get_cell(0, 2).value, "Volume")

        # Convert back
        recovered = to_column_dict(sheet)
        self.assertEqual(recovered["Ticker"], ["AAPL", "MSFT", "GOOG"])
        self.assertEqual(recovered["Price"], [180.5, 330.0, 135.2])
        self.assertEqual(recovered["Volume"], [10000, 25000, 15000])

    def test_export_rejects_headers_that_would_merge_columns(self):
        for left, right in (("Amount", "Amount"), ("Column_1", None), (1, "1")):
            with self.subTest(left=left, right=right):
                sheet = Sheet("Ledger")
                sheet.set_cell(0, 0, raw=str(left), value=left)
                if right is not None:
                    sheet.set_cell(0, 1, raw=str(right), value=right)
                sheet.set_cell(1, 0, raw="10", value=10)
                sheet.set_cell(1, 1, raw="20", value=20)

                with self.assertRaisesRegex(ValueError, "Duplicate column header"):
                    to_column_dict(sheet)
                with self.assertRaisesRegex(ValueError, "Duplicate column header"):
                    to_dataframe(sheet, library="dict")

    def test_export_rejects_negative_header_rows(self):
        sheet = from_column_dict({"Date": ["Monday"], "Count": [7]})
        with self.assertRaisesRegex(ValueError, "Header row must be non-negative"):
            to_column_dict(sheet, header_row=-1)
        self.assertEqual(to_column_dict(sheet, header_row=0), {"Date": ["Monday"], "Count": [7]})
        self.assertEqual(to_column_dict(sheet, header_row=1), {"Monday": [], "7": []})

    def test_roundtrip_preserves_explicit_missing_values(self):
        data = {"Note": [None, "", False, 0, None], "Count": [1, 2, 3, 4, None]}
        sheet = from_column_dict(data, "Ledger")
        self.assertEqual(to_column_dict(sheet), data)
        self.assertEqual(sheet.get_cell(1, 0).raw, "")

        workbook = Workbook()
        workbook.sheets = [sheet]
        loaded = BinaryCodec.deserialize(BinaryCodec.serialize(workbook))
        self.assertEqual(to_column_dict(loaded.active_sheet), data)

        raw_only = Sheet("Raw")
        self.assertEqual(raw_only.set_cell(0, 0, "display").value, "display")
        self.assertIsNone(raw_only.set_cell(0, 1, "display", value=None).value)

    def test_import_rejects_headers_that_collapse_to_one_name(self):
        with self.assertRaisesRegex(ValueError, "Duplicate column header"):
            from_column_dict({1: [10], "1": [20]})

    def test_pandas_import_rejects_duplicate_columns_before_conversion(self):
        try:
            import pandas as pd
        except ImportError:
            self.skipTest("pandas is not installed")

        for headers in (["Amount", "Amount"], [1, "1"]):
            with self.subTest(headers=headers):
                df = pd.DataFrame([[10, 20]], columns=headers)
                with self.assertRaisesRegex(ValueError, "Duplicate column header"):
                    from_dataframe(df)

        self.assertEqual(
            to_column_dict(from_dataframe(pd.DataFrame([[10, 20]], columns=[1, "two"]))),
            {"1": [10], "two": [20]},
        )

    def test_dataframe_export_preserves_conversion_failure(self):
        class UnreadableFrame:
            columns = ["Amount"]

            def to_dict(self, *, orient):
                raise ValueError("Cannot convert Amount column")

        with self.assertRaisesRegex(ValueError, "Cannot convert Amount column"):
            from_dataframe(UnreadableFrame())

    def test_dataframe_export_preserves_column_validation(self):
        class AmbiguousFrame:
            columns = ["Amount"]

            def to_dict(self, *, orient):
                return {1: [10], "1": [20]}

        with self.assertRaisesRegex(ValueError, "Duplicate column header"):
            from_dataframe(AmbiguousFrame())

    def test_polars_style_converter_uses_its_documented_keyword(self):
        class PolarsStyleFrame:
            columns = ["Amount"]

            def to_dict(self, *, as_series=True):
                assert not as_series
                return {"Amount": [10]}

        self.assertEqual(
            to_column_dict(from_dataframe(PolarsStyleFrame())), {"Amount": [10]}
        )

    def test_dataframe_fallback(self):
        records = {"ColA": [1, 2], "ColB": [3, 4]}
        sheet = from_dataframe(records)
        df_result = to_dataframe(sheet)
        self.assertIsNotNone(df_result)


if __name__ == "__main__":
    unittest.main()
