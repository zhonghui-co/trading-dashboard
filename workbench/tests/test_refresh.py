"""Legacy refresh commands use only the independent pipeline."""
import contextlib
import io
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from workbench import refresh


class RefreshTests(unittest.TestCase):
    def test_preview_and_apply(self):
        output = io.StringIO()
        with patch("market_pipeline.worker.run") as run, contextlib.redirect_stdout(output), \
                patch("market_pipeline.status", return_value={"stage":"blocked"}):
            self.assertEqual(refresh.main([]), 0)
            run.assert_not_called()
            self.assertIn("只读预览", output.getvalue())
            self.assertEqual(refresh.main(["--apply"]), 65)
            run.assert_called_once_with(recheck=False)
            with patch("market_pipeline.status", return_value={"stage":"ready"}):
                self.assertEqual(refresh.main(["--apply", "--verify-only"]), 0)
                run.assert_called_with(recheck=True)

    def test_data_only_installation(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {"TRADING_MARKET_HOME":tmp}), \
                contextlib.redirect_stdout(io.StringIO()) as out:
            self.assertEqual(refresh.main(["--apply"]), 65)
            self.assertIn("暂无本机行情", out.getvalue())
            self.assertFalse((Path(tmp)/"current.json").exists())
