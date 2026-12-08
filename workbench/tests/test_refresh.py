"""The preview never launches a job. Apply delegates just one allowed action."""
import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from workbench import refresh


class RefreshTests(unittest.TestCase):
    def test_preview_and_apply(self):
        with tempfile.TemporaryDirectory(prefix="行情 测试 ") as tmp:
            root = Path(tmp).resolve()
            log = root / "invocation.json"
            (root / "jobs.py").write_text(
                'import json, os, sys\n'
                'from pathlib import Path\n'
                'Path("invocation.json").write_text(json.dumps([os.getcwd(), sys.argv[1:]]))\n'
                'sys.exit(65)\n', encoding="utf8",
            )
            with patch.object(refresh.store, "ROOT", root), contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(refresh.main([]), 0)
                self.assertFalse(log.exists())
                for options, action in ((["--apply"], "daily"), (["--apply", "--verify-only"], "verify")):
                    self.assertEqual(refresh.main(options), 65)
                    self.assertEqual(json.loads(log.read_text()), [str(root), [action]])

    def test_data_only_installation(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(refresh.store, "ROOT", Path(tmp)):
            with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit) as failure:
                refresh.main(["--apply"])
            self.assertEqual(failure.exception.code, 2)
