import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

WORKFLOW_PY = Path(__file__).resolve().parent.parent / "tools" / "workflow.py"

USERJS_TEMPLATE = """// ==UserScript==
// @name         {name}
// @namespace    https://github.com/test/userscripts
// @version      1.0.0
// @description  Test script
// @author       Test
// @match        https://example.com/*
// @grant        none
// ==/UserScript==

(function() {{
    'use strict';
    console.log('{name}', '{body}');
}})();
"""


class WorkflowReleaseTests(unittest.TestCase):
    def _run(self, cmd, cwd: Path, check: bool = True, input_text: str | None = None) -> subprocess.CompletedProcess:
        return subprocess.run(
            cmd,
            cwd=cwd,
            text=True,
            encoding="utf-8",
            capture_output=True,
            check=check,
            input=input_text,
        )

    def _setup_repo(self, tmp: Path) -> tuple[Path, Path]:
        remote = tmp / "origin.git"
        repo = tmp / "repo"
        self._run(["git", "init", "--bare", str(remote)], cwd=tmp)
        self._run(["git", "clone", str(remote), str(repo)], cwd=tmp)
        self._run(["git", "config", "user.email", "test@example.com"], cwd=repo)
        self._run(["git", "config", "user.name", "Test User"], cwd=repo)

        self._run(["git", "checkout", "-b", "main"], cwd=repo)
        (repo / "src").mkdir()
        (repo / "tools").mkdir()
        (repo / "src" / "script-a.user.js").write_text(
            USERJS_TEMPLATE.format(name="Script A", body="v1"), encoding="utf-8"
        )
        (repo / "src" / "script-b.user.js").write_text(
            USERJS_TEMPLATE.format(name="Script B", body="v1"), encoding="utf-8"
        )
        (repo / "tools" / "other.py").write_text("x = 1\n", encoding="utf-8")
        shutil.copy2(WORKFLOW_PY, repo / "tools" / "workflow.py")
        self._run(["git", "add", "."], cwd=repo)
        self._run(["git", "commit", "-m", "chore: initial"], cwd=repo)
        self._run(["git", "push", "-u", "origin", "main"], cwd=repo)

        self._run(["git", "checkout", "-b", "dev"], cwd=repo)
        self._run(["git", "push", "-u", "origin", "dev"], cwd=repo)
        return remote, repo

    def test_release_does_not_prompt_abort_on_unrelated_uncommitted_files(self) -> None:
        with tempfile.TemporaryDirectory(prefix="wf_rel_") as tmp_dir:
            _, repo = self._setup_repo(Path(tmp_dir))

            (repo / "src" / "script-a.user.js").write_text(
                USERJS_TEMPLATE.format(name="Script A", body="v2"), encoding="utf-8"
            )
            self._run(["git", "add", "src/script-a.user.js"], cwd=repo)
            self._run(["git", "commit", "-m", "fix(script-a): update a"], cwd=repo)

            (repo / "docs").mkdir()
            (repo / "docs" / "notes.md").write_text("wip notes\n", encoding="utf-8")

            # Interactive prompts: select script 1, patch bump 1, apply & push y.
            # If workflow.py prompts about uncommitted docs/notes.md first, '1' != 'y' and it aborts.
            res = self._run(
                [sys.executable, str(repo / "tools" / "workflow.py"), "release"],
                cwd=repo,
                check=False,
                input_text="1\n1\ny\n",
            )
            self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
            self.assertNotIn("files not managed by the release workflow", res.stdout)
            self.assertEqual((repo / "docs" / "notes.md").read_text(encoding="utf-8"), "wip notes\n")
            main_a = self._run(["git", "show", "origin/main:src/script-a.user.js"], cwd=repo).stdout
            self.assertIn("'v2'", main_a)

    def test_release_single_script_with_infra_commits_keeps_infra_on_dev(self) -> None:
        with tempfile.TemporaryDirectory(prefix="wf_rel_") as tmp_dir:
            _, repo = self._setup_repo(Path(tmp_dir))

            (repo / "src" / "script-a.user.js").write_text(
                USERJS_TEMPLATE.format(name="Script A", body="v2"), encoding="utf-8"
            )
            self._run(["git", "add", "src/script-a.user.js"], cwd=repo)
            self._run(["git", "commit", "-m", "fix(script-a): update a"], cwd=repo)

            (repo / "tools" / "other.py").write_text("x = 2\n", encoding="utf-8")
            self._run(["git", "add", "tools/other.py"], cwd=repo)
            self._run(["git", "commit", "-m", "chore(tools): wip tool"], cwd=repo)

            res = self._run(
                [
                    sys.executable,
                    str(repo / "tools" / "workflow.py"),
                    "release",
                    "--non-interactive",
                    "--scripts",
                    "1",
                    "--bump-type",
                    "patch",
                    "--push",
                ],
                cwd=repo,
                check=False,
            )
            self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
            main_a = self._run(["git", "show", "origin/main:src/script-a.user.js"], cwd=repo).stdout
            main_other = self._run(["git", "show", "origin/main:tools/other.py"], cwd=repo).stdout
            dev_other = self._run(["git", "show", "dev:tools/other.py"], cwd=repo).stdout
            self.assertIn("'v2'", main_a)
            self.assertEqual(main_other.strip(), "x = 1")
            self.assertEqual(dev_other.strip(), "x = 2")

    def test_release_selective_mixed_commit_does_not_leak_other_files_to_main(self) -> None:
        with tempfile.TemporaryDirectory(prefix="wf_rel_") as tmp_dir:
            _, repo = self._setup_repo(Path(tmp_dir))

            (repo / "src" / "script-a.user.js").write_text(
                USERJS_TEMPLATE.format(name="Script A", body="v2"), encoding="utf-8"
            )
            (repo / "tools" / "other.py").write_text("x = 2\n", encoding="utf-8")
            self._run(["git", "add", "src/script-a.user.js", "tools/other.py"], cwd=repo)
            self._run(["git", "commit", "-m", "fix(script-a): update a and touch other.py"], cwd=repo)

            (repo / "src" / "script-b.user.js").write_text(
                USERJS_TEMPLATE.format(name="Script B", body="v2"), encoding="utf-8"
            )
            self._run(["git", "add", "src/script-b.user.js"], cwd=repo)
            self._run(["git", "commit", "-m", "feat(script-b): update b"], cwd=repo)

            res = self._run(
                [
                    sys.executable,
                    str(repo / "tools" / "workflow.py"),
                    "release",
                    "--non-interactive",
                    "--scripts",
                    "1",
                    "--bump-type",
                    "patch",
                    "--push",
                ],
                cwd=repo,
                check=False,
            )
            self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
            main_a = self._run(["git", "show", "origin/main:src/script-a.user.js"], cwd=repo).stdout
            main_b = self._run(["git", "show", "origin/main:src/script-b.user.js"], cwd=repo).stdout
            main_other = self._run(["git", "show", "origin/main:tools/other.py"], cwd=repo).stdout
            dev_other = self._run(["git", "show", "dev:tools/other.py"], cwd=repo).stdout
            self.assertIn("'v2'", main_a)
            self.assertIn("'v1'", main_b)
            self.assertEqual(main_other.strip(), "x = 1")
            self.assertEqual(dev_other.strip(), "x = 2")

    def test_release_infra_only_selective_files_flag(self) -> None:
        with tempfile.TemporaryDirectory(prefix="wf_rel_") as tmp_dir:
            _, repo = self._setup_repo(Path(tmp_dir))

            (repo / "tools" / "other.py").write_text("x = 2\n", encoding="utf-8")
            self._run(["git", "add", "tools/other.py"], cwd=repo)
            self._run(["git", "commit", "-m", "chore(tools): wip tool"], cwd=repo)

            (repo / "LICENSE").write_text("Copyright (c) 2025 chaban\n", encoding="utf-8")
            self._run(["git", "add", "LICENSE"], cwd=repo)
            self._run(["git", "commit", "-m", "docs(repo): add LICENSE"], cwd=repo)

            res = self._run(
                [
                    sys.executable,
                    str(repo / "tools" / "workflow.py"),
                    "release",
                    "--non-interactive",
                    "--files",
                    "LICENSE",
                    "--push",
                ],
                cwd=repo,
                check=False,
            )
            self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
            main_license = self._run(["git", "show", "origin/main:LICENSE"], cwd=repo).stdout
            main_other = self._run(["git", "show", "origin/main:tools/other.py"], cwd=repo).stdout
            dev_other = self._run(["git", "show", "dev:tools/other.py"], cwd=repo).stdout
            self.assertEqual(main_license.strip(), "Copyright (c) 2025 chaban")
            self.assertEqual(main_other.strip(), "x = 1")
            self.assertEqual(dev_other.strip(), "x = 2")

    def test_release_infra_only_requires_files_in_non_interactive(self) -> None:
        with tempfile.TemporaryDirectory(prefix="wf_rel_") as tmp_dir:
            _, repo = self._setup_repo(Path(tmp_dir))

            (repo / "LICENSE").write_text("Copyright (c) 2025 chaban\n", encoding="utf-8")
            self._run(["git", "add", "LICENSE"], cwd=repo)
            self._run(["git", "commit", "-m", "docs(repo): add LICENSE"], cwd=repo)
            main_before = self._run(["git", "rev-parse", "origin/main"], cwd=repo).stdout.strip()

            res = self._run(
                [
                    sys.executable,
                    str(repo / "tools" / "workflow.py"),
                    "release",
                    "--non-interactive",
                    "--push",
                ],
                cwd=repo,
                check=False,
            )
            self.assertNotEqual(res.returncode, 0)
            main_after = self._run(["git", "rev-parse", "origin/main"], cwd=repo).stdout.strip()
            self.assertEqual(main_after, main_before)

    def test_release_infra_only_interactive_selection(self) -> None:
        with tempfile.TemporaryDirectory(prefix="wf_rel_") as tmp_dir:
            _, repo = self._setup_repo(Path(tmp_dir))

            (repo / "tools" / "other.py").write_text("x = 2\n", encoding="utf-8")
            self._run(["git", "add", "tools/other.py"], cwd=repo)
            self._run(["git", "commit", "-m", "chore(tools): wip tool"], cwd=repo)

            (repo / "LICENSE").write_text("Copyright (c) 2025 chaban\n", encoding="utf-8")
            self._run(["git", "add", "LICENSE"], cwd=repo)
            self._run(["git", "commit", "-m", "docs(repo): add LICENSE"], cwd=repo)

            # Sorted order: 1) LICENSE, 2) tools/other.py
            res = self._run(
                [sys.executable, str(repo / "tools" / "workflow.py"), "release"],
                cwd=repo,
                check=False,
                input_text="1\ny\n",
            )
            self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
            main_license = self._run(["git", "show", "origin/main:LICENSE"], cwd=repo).stdout
            main_other = self._run(["git", "show", "origin/main:tools/other.py"], cwd=repo).stdout
            dev_other = self._run(["git", "show", "dev:tools/other.py"], cwd=repo).stdout
            self.assertEqual(main_license.strip(), "Copyright (c) 2025 chaban")
            self.assertEqual(main_other.strip(), "x = 1")
            self.assertEqual(dev_other.strip(), "x = 2")

    def test_release_script_none_with_files_flag(self) -> None:
        with tempfile.TemporaryDirectory(prefix="wf_rel_") as tmp_dir:
            _, repo = self._setup_repo(Path(tmp_dir))

            (repo / "src" / "script-a.user.js").write_text(
                USERJS_TEMPLATE.format(name="Script A", body="v2"), encoding="utf-8"
            )
            self._run(["git", "add", "src/script-a.user.js"], cwd=repo)
            self._run(["git", "commit", "-m", "fix(script-a): update a"], cwd=repo)

            (repo / "LICENSE").write_text("Copyright (c) 2025 chaban\n", encoding="utf-8")
            self._run(["git", "add", "LICENSE"], cwd=repo)
            self._run(["git", "commit", "-m", "docs(repo): add LICENSE"], cwd=repo)

            res = self._run(
                [
                    sys.executable,
                    str(repo / "tools" / "workflow.py"),
                    "release",
                    "--non-interactive",
                    "--scripts",
                    "none",
                    "--files",
                    "LICENSE",
                    "--push",
                ],
                cwd=repo,
                check=False,
            )
            self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
            main_license = self._run(["git", "show", "origin/main:LICENSE"], cwd=repo).stdout
            main_a = self._run(["git", "show", "origin/main:src/script-a.user.js"], cwd=repo).stdout
            dev_a = self._run(["git", "show", "dev:src/script-a.user.js"], cwd=repo).stdout
            self.assertEqual(main_license.strip(), "Copyright (c) 2025 chaban")
            self.assertIn("'v1'", main_a)
            self.assertIn("'v2'", dev_a)

    def test_release_mixed_commit_with_files_isolates_other_files(self) -> None:
        with tempfile.TemporaryDirectory(prefix="wf_rel_") as tmp_dir:
            _, repo = self._setup_repo(Path(tmp_dir))

            (repo / "LICENSE").write_text("Copyright (c) 2025 chaban\n", encoding="utf-8")
            (repo / "tools" / "other.py").write_text("x = 2\n", encoding="utf-8")
            self._run(["git", "add", "LICENSE", "tools/other.py"], cwd=repo)
            self._run(["git", "commit", "-m", "docs(repo): add LICENSE and touch other.py"], cwd=repo)

            res = self._run(
                [
                    sys.executable,
                    str(repo / "tools" / "workflow.py"),
                    "release",
                    "--non-interactive",
                    "--files",
                    "LICENSE",
                    "--push",
                ],
                cwd=repo,
                check=False,
            )
            self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
            main_license = self._run(["git", "show", "origin/main:LICENSE"], cwd=repo).stdout
            main_other = self._run(["git", "show", "origin/main:tools/other.py"], cwd=repo).stdout
            dev_other = self._run(["git", "show", "dev:tools/other.py"], cwd=repo).stdout
            self.assertEqual(main_license.strip(), "Copyright (c) 2025 chaban")
            self.assertEqual(main_other.strip(), "x = 1")
            self.assertEqual(dev_other.strip(), "x = 2")

    def test_release_files_rejects_unknown_or_dirty_path_and_normalizes_backslashes(self) -> None:
        with tempfile.TemporaryDirectory(prefix="wf_rel_") as tmp_dir:
            _, repo = self._setup_repo(Path(tmp_dir))

            (repo / "LICENSE").write_text("Copyright (c) 2025 chaban\n", encoding="utf-8")
            (repo / "tools" / "other.py").write_text("x = 2\n", encoding="utf-8")
            self._run(["git", "add", "LICENSE", "tools/other.py"], cwd=repo)
            self._run(["git", "commit", "-m", "docs(repo): add LICENSE and update other.py"], cwd=repo)
            main_before = self._run(["git", "rev-parse", "origin/main"], cwd=repo).stdout.strip()

            res_missing = self._run(
                [
                    sys.executable,
                    str(repo / "tools" / "workflow.py"),
                    "release",
                    "--non-interactive",
                    "--files",
                    "missing.txt",
                    "--push",
                ],
                cwd=repo,
                check=False,
            )
            self.assertNotEqual(res_missing.returncode, 0)
            self.assertEqual(self._run(["git", "rev-parse", "origin/main"], cwd=repo).stdout.strip(), main_before)

            (repo / "LICENSE").write_text("dirty edit\n", encoding="utf-8")
            res_dirty = self._run(
                [
                    sys.executable,
                    str(repo / "tools" / "workflow.py"),
                    "release",
                    "--non-interactive",
                    "--files",
                    "LICENSE",
                    "--push",
                ],
                cwd=repo,
                check=False,
            )
            self.assertNotEqual(res_dirty.returncode, 0)
            self.assertEqual(self._run(["git", "rev-parse", "origin/main"], cwd=repo).stdout.strip(), main_before)

            (repo / "LICENSE").write_text("Copyright (c) 2025 chaban\n", encoding="utf-8")
            res_backslash = self._run(
                [
                    sys.executable,
                    str(repo / "tools" / "workflow.py"),
                    "release",
                    "--non-interactive",
                    "--files",
                    r"tools\other.py",
                    "--push",
                ],
                cwd=repo,
                check=False,
            )
            self.assertEqual(res_backslash.returncode, 0, res_backslash.stdout + res_backslash.stderr)
            main_other = self._run(["git", "show", "origin/main:tools/other.py"], cwd=repo).stdout
            self.assertEqual(main_other.strip(), "x = 2")

    def test_release_files_all_releases_committed_infra_only(self) -> None:
        with tempfile.TemporaryDirectory(prefix="wf_rel_") as tmp_dir:
            _, repo = self._setup_repo(Path(tmp_dir))

            (repo / "tools" / "other.py").write_text("x = 2\n", encoding="utf-8")
            self._run(["git", "add", "tools/other.py"], cwd=repo)
            self._run(["git", "commit", "-m", "chore(tools): update other"], cwd=repo)

            (repo / "LICENSE").write_text("Copyright (c) 2025 chaban\n", encoding="utf-8")
            self._run(["git", "add", "LICENSE"], cwd=repo)
            self._run(["git", "commit", "-m", "docs(repo): add LICENSE"], cwd=repo)

            (repo / "docs").mkdir()
            (repo / "docs" / "wip.md").write_text("untracked\n", encoding="utf-8")

            res = self._run(
                [
                    sys.executable,
                    str(repo / "tools" / "workflow.py"),
                    "release",
                    "--non-interactive",
                    "--files",
                    "all",
                    "--push",
                ],
                cwd=repo,
                check=False,
            )
            self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
            self.assertEqual(self._run(["git", "show", "origin/main:LICENSE"], cwd=repo).stdout.strip(), "Copyright (c) 2025 chaban")
            self.assertEqual(self._run(["git", "show", "origin/main:tools/other.py"], cwd=repo).stdout.strip(), "x = 2")
            untracked_on_main = self._run(["git", "ls-tree", "-r", "--name-only", "origin/main"], cwd=repo).stdout
            self.assertNotIn("docs/wip.md", untracked_on_main)

    def test_release_combined_script_and_files(self) -> None:
        with tempfile.TemporaryDirectory(prefix="wf_rel_") as tmp_dir:
            _, repo = self._setup_repo(Path(tmp_dir))

            (repo / "src" / "script-a.user.js").write_text(
                USERJS_TEMPLATE.format(name="Script A", body="v2"), encoding="utf-8"
            )
            (repo / "src" / "script-b.user.js").write_text(
                USERJS_TEMPLATE.format(name="Script B", body="v2"), encoding="utf-8"
            )
            (repo / "LICENSE").write_text("Copyright (c) 2025 chaban\n", encoding="utf-8")
            (repo / "tools" / "other.py").write_text("x = 2\n", encoding="utf-8")
            self._run(["git", "add", "."], cwd=repo)
            self._run(["git", "commit", "-m", "feat: update scripts and repo files"], cwd=repo)

            res = self._run(
                [
                    sys.executable,
                    str(repo / "tools" / "workflow.py"),
                    "release",
                    "--non-interactive",
                    "--scripts",
                    "1",
                    "--bump-type",
                    "patch",
                    "--files",
                    "LICENSE",
                    "--push",
                ],
                cwd=repo,
                check=False,
            )
            self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
            self.assertIn("'v2'", self._run(["git", "show", "origin/main:src/script-a.user.js"], cwd=repo).stdout)
            self.assertIn("'v1'", self._run(["git", "show", "origin/main:src/script-b.user.js"], cwd=repo).stdout)
            self.assertEqual(self._run(["git", "show", "origin/main:LICENSE"], cwd=repo).stdout.strip(), "Copyright (c) 2025 chaban")
            self.assertEqual(self._run(["git", "show", "origin/main:tools/other.py"], cwd=repo).stdout.strip(), "x = 1")
            self.assertEqual(self._run(["git", "show", "dev:tools/other.py"], cwd=repo).stdout.strip(), "x = 2")

    def test_release_files_rejects_untracked_and_unchanged_paths(self) -> None:
        with tempfile.TemporaryDirectory(prefix="wf_rel_") as tmp_dir:
            _, repo = self._setup_repo(Path(tmp_dir))

            (repo / "LICENSE").write_text("Copyright (c) 2025 chaban\n", encoding="utf-8")
            self._run(["git", "add", "LICENSE"], cwd=repo)
            self._run(["git", "commit", "-m", "docs(repo): add LICENSE"], cwd=repo)
            (repo / "untracked.txt").write_text("wip\n", encoding="utf-8")
            main_before = self._run(["git", "rev-parse", "origin/main"], cwd=repo).stdout.strip()

            for bad_path in ("untracked.txt", "tools/other.py"):
                res = self._run(
                    [
                        sys.executable,
                        str(repo / "tools" / "workflow.py"),
                        "release",
                        "--non-interactive",
                        "--files",
                        bad_path,
                        "--push",
                    ],
                    cwd=repo,
                    check=False,
                )
                self.assertNotEqual(res.returncode, 0)
                self.assertEqual(self._run(["git", "rev-parse", "origin/main"], cwd=repo).stdout.strip(), main_before)

    def test_release_files_with_deleted_script_keeps_deleted_script_and_userscripts_md_isolated(self) -> None:
        with tempfile.TemporaryDirectory(prefix="wf_rel_") as tmp_dir:
            _, repo = self._setup_repo(Path(tmp_dir))
            shutil.copy2(WORKFLOW_PY.parent / "build_list.py", repo / "tools" / "build_list.py")
            (repo / "docs").mkdir()
            (repo / "docs" / "USERSCRIPTS.md").write_text("Script A\nScript B\n", encoding="utf-8")
            self._run(["git", "checkout", "main"], cwd=repo)
            shutil.copy2(WORKFLOW_PY.parent / "build_list.py", repo / "tools" / "build_list.py")
            (repo / "docs").mkdir(exist_ok=True)
            (repo / "docs" / "USERSCRIPTS.md").write_text("Script A\nScript B\n", encoding="utf-8")
            self._run(["git", "add", "tools/build_list.py", "docs/USERSCRIPTS.md"], cwd=repo)
            self._run(["git", "commit", "-m", "chore: add build_list and initial USERSCRIPTS.md"], cwd=repo)
            self._run(["git", "push", "origin", "main"], cwd=repo)
            self._run(["git", "checkout", "dev"], cwd=repo)
            self._run(["git", "rebase", "main"], cwd=repo)

            (repo / "src" / "script-b.user.js").unlink()
            (repo / "LICENSE").write_text("Copyright (c) 2025 chaban\n", encoding="utf-8")
            (repo / "NOTICE").write_text("Notice text\n", encoding="utf-8")
            self._run(["git", "add", "-A"], cwd=repo)
            self._run(["git", "commit", "-m", "chore: remove script-b and add LICENSE and NOTICE"], cwd=repo)

            res = self._run(
                [
                    sys.executable,
                    str(repo / "tools" / "workflow.py"),
                    "release",
                    "--non-interactive",
                    "--files",
                    "LICENSE",
                    "--push",
                ],
                cwd=repo,
                check=False,
            )
            self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
            self.assertEqual(self._run(["git", "show", "origin/main:LICENSE"], cwd=repo).stdout.strip(), "Copyright (c) 2025 chaban")
            self.assertIn("'Script B'", self._run(["git", "show", "origin/main:src/script-b.user.js"], cwd=repo).stdout)
            self.assertEqual(self._run(["git", "show", "origin/main:docs/USERSCRIPTS.md"], cwd=repo).stdout.strip(), "Script A\nScript B")

            res_none = self._run(
                [
                    sys.executable,
                    str(repo / "tools" / "workflow.py"),
                    "release",
                    "--non-interactive",
                    "--scripts",
                    "none",
                    "--files",
                    "NOTICE",
                    "--push",
                ],
                cwd=repo,
                check=False,
            )
            self.assertEqual(res_none.returncode, 0, res_none.stdout + res_none.stderr)
            self.assertEqual(self._run(["git", "show", "origin/main:NOTICE"], cwd=repo).stdout.strip(), "Notice text")
            self.assertIn("'Script B'", self._run(["git", "show", "origin/main:src/script-b.user.js"], cwd=repo).stdout)
            self.assertEqual(self._run(["git", "show", "origin/main:docs/USERSCRIPTS.md"], cwd=repo).stdout.strip(), "Script A\nScript B")

    def test_release_invalid_files_on_topic_branch_does_not_mutate_dev(self) -> None:
        with tempfile.TemporaryDirectory(prefix="wf_rel_") as tmp_dir:
            _, repo = self._setup_repo(Path(tmp_dir))
            dev_before = self._run(["git", "rev-parse", "dev"], cwd=repo).stdout.strip()

            self._run(["git", "checkout", "-b", "topic/license"], cwd=repo)
            (repo / "LICENSE").write_text("Copyright (c) 2025 chaban\n", encoding="utf-8")
            self._run(["git", "add", "LICENSE"], cwd=repo)
            self._run(["git", "commit", "-m", "docs(repo): add LICENSE"], cwd=repo)

            res_bad = self._run(
                [
                    sys.executable,
                    str(repo / "tools" / "workflow.py"),
                    "release",
                    "--non-interactive",
                    "--files",
                    "missing.txt",
                    "--push",
                ],
                cwd=repo,
                check=False,
            )
            self.assertNotEqual(res_bad.returncode, 0)
            self.assertEqual(self._run(["git", "branch", "--show-current"], cwd=repo).stdout.strip(), "topic/license")
            self.assertEqual(self._run(["git", "rev-parse", "dev"], cwd=repo).stdout.strip(), dev_before)

            (repo / "LICENSE").write_text("dirty edit\n", encoding="utf-8")
            res_dirty = self._run(
                [
                    sys.executable,
                    str(repo / "tools" / "workflow.py"),
                    "release",
                    "--non-interactive",
                    "--files",
                    "LICENSE",
                    "--push",
                ],
                cwd=repo,
                check=False,
            )
            self.assertNotEqual(res_dirty.returncode, 0)
            self.assertEqual(self._run(["git", "branch", "--show-current"], cwd=repo).stdout.strip(), "topic/license")
            self.assertEqual(self._run(["git", "rev-parse", "dev"], cwd=repo).stdout.strip(), dev_before)

    def test_release_reuses_existing_clean_main_worktree(self) -> None:
        with tempfile.TemporaryDirectory(prefix="wf_rel_") as tmp_dir:
            tmp_path = Path(tmp_dir)
            _, repo = self._setup_repo(tmp_path)
            main_wt = tmp_path / "main_wt"

            self._run(["git", "checkout", "dev"], cwd=repo)
            self._run(["git", "worktree", "add", str(main_wt), "main"], cwd=repo)

            (repo / "LICENSE").write_text("Copyright (c) 2025 chaban\n", encoding="utf-8")
            self._run(["git", "add", "LICENSE"], cwd=repo)
            self._run(["git", "commit", "-m", "docs(repo): add LICENSE"], cwd=repo)
            main_before = self._run(["git", "rev-parse", "origin/main"], cwd=repo).stdout.strip()

            (main_wt / "dirty.txt").write_text("uncommitted\n", encoding="utf-8")
            res_dirty_wt = self._run(
                [
                    sys.executable,
                    str(repo / "tools" / "workflow.py"),
                    "release",
                    "--non-interactive",
                    "--files",
                    "LICENSE",
                    "--push",
                ],
                cwd=repo,
                check=False,
            )
            self.assertNotEqual(res_dirty_wt.returncode, 0)
            self.assertEqual(self._run(["git", "rev-parse", "origin/main"], cwd=repo).stdout.strip(), main_before)

            (main_wt / "dirty.txt").unlink()
            res = self._run(
                [
                    sys.executable,
                    str(repo / "tools" / "workflow.py"),
                    "release",
                    "--non-interactive",
                    "--files",
                    "LICENSE",
                    "--push",
                ],
                cwd=repo,
                check=False,
            )
            self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
            self.assertTrue(main_wt.exists())
            self.assertEqual(self._run(["git", "show", "origin/main:LICENSE"], cwd=repo).stdout.strip(), "Copyright (c) 2025 chaban")
            self.assertEqual((main_wt / "LICENSE").read_text(encoding="utf-8").strip(), "Copyright (c) 2025 chaban")

    def test_release_scripts_by_relative_path_and_backslash_normalization(self) -> None:
        with tempfile.TemporaryDirectory(prefix="wf_rel_") as tmp_dir:
            _, repo = self._setup_repo(Path(tmp_dir))

            (repo / "src" / "script-a.user.js").write_text(
                USERJS_TEMPLATE.format(name="Script A", body="v2"), encoding="utf-8"
            )
            (repo / "src" / "script-b.user.js").write_text(
                USERJS_TEMPLATE.format(name="Script B", body="v2"), encoding="utf-8"
            )
            self._run(["git", "add", "src/script-a.user.js", "src/script-b.user.js"], cwd=repo)
            self._run(["git", "commit", "-m", "fix: update both scripts"], cwd=repo)

            # Release script-b using Windows backslash relative path
            res = self._run(
                [
                    sys.executable,
                    str(repo / "tools" / "workflow.py"),
                    "release",
                    "--non-interactive",
                    "--scripts",
                    r"src\script-b.user.js",
                    "--bump-type",
                    "patch",
                    "--push",
                ],
                cwd=repo,
                check=False,
            )
            self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
            main_a = self._run(["git", "show", "origin/main:src/script-a.user.js"], cwd=repo).stdout
            main_b = self._run(["git", "show", "origin/main:src/script-b.user.js"], cwd=repo).stdout
            self.assertIn("'v1'", main_a)
            self.assertIn("'v2'", main_b)
            self.assertIn("@version      1.0.1", main_b)

    def test_release_scripts_by_slug(self) -> None:
        with tempfile.TemporaryDirectory(prefix="wf_rel_") as tmp_dir:
            _, repo = self._setup_repo(Path(tmp_dir))

            scopes_file = repo / ".agents" / "skills" / "git-workflow" / "references" / "commit-scopes.md"
            scopes_file.parent.mkdir(parents=True, exist_ok=True)
            scopes_file.write_text(
                "| `script-a.user.js` | `custom-slug-a` |\n| `script-b.user.js` | `custom-slug-b` |\n",
                encoding="utf-8",
            )
            (repo / "src" / "script-a.user.js").write_text(
                USERJS_TEMPLATE.format(name="Script A", body="v2"), encoding="utf-8"
            )
            (repo / "src" / "script-b.user.js").write_text(
                USERJS_TEMPLATE.format(name="Script B", body="v2"), encoding="utf-8"
            )
            self._run(["git", "add", "src/script-a.user.js", "src/script-b.user.js"], cwd=repo)
            self._run(["git", "commit", "-m", "fix: update both scripts"], cwd=repo)

            res = self._run(
                [
                    sys.executable,
                    str(repo / "tools" / "workflow.py"),
                    "release",
                    "--non-interactive",
                    "--scripts",
                    "custom-slug-b",
                    "--bump-type",
                    "patch",
                    "--push",
                ],
                cwd=repo,
                check=False,
            )
            self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
            main_a = self._run(["git", "show", "origin/main:src/script-a.user.js"], cwd=repo).stdout
            main_b = self._run(["git", "show", "origin/main:src/script-b.user.js"], cwd=repo).stdout
            self.assertIn("'v1'", main_a)
            self.assertIn("'v2'", main_b)

    def test_release_scripts_invalid_input_returns_nonzero(self) -> None:
        with tempfile.TemporaryDirectory(prefix="wf_rel_") as tmp_dir:
            _, repo = self._setup_repo(Path(tmp_dir))

            (repo / "src" / "script-a.user.js").write_text(
                USERJS_TEMPLATE.format(name="Script A", body="v2"), encoding="utf-8"
            )
            self._run(["git", "add", "src/script-a.user.js"], cwd=repo)
            self._run(["git", "commit", "-m", "fix(script-a): update a"], cwd=repo)
            main_before = self._run(["git", "rev-parse", "origin/main"], cwd=repo).stdout.strip()
            dev_before = self._run(["git", "rev-parse", "dev"], cwd=repo).stdout.strip()

            for bad_arg in ("src/nonexistent.user.js", "99"):
                res = self._run(
                    [
                        sys.executable,
                        str(repo / "tools" / "workflow.py"),
                        "release",
                        "--non-interactive",
                        "--scripts",
                        bad_arg,
                        "--bump-type",
                        "patch",
                        "--push",
                    ],
                    cwd=repo,
                    check=False,
                )
                self.assertNotEqual(res.returncode, 0, f"Expected non-zero for --scripts {bad_arg}: {res.stdout}")
                self.assertEqual(self._run(["git", "rev-parse", "origin/main"], cwd=repo).stdout.strip(), main_before)
                self.assertEqual(self._run(["git", "rev-parse", "dev"], cwd=repo).stdout.strip(), dev_before)

    def test_bump_scripts_filters_target_only(self) -> None:
        with tempfile.TemporaryDirectory(prefix="wf_rel_") as tmp_dir:
            _, repo = self._setup_repo(Path(tmp_dir))

            (repo / "src" / "script-a.user.js").write_text(
                USERJS_TEMPLATE.format(name="Script A", body="v2"), encoding="utf-8"
            )
            (repo / "src" / "script-b.user.js").write_text(
                USERJS_TEMPLATE.format(name="Script B", body="v2"), encoding="utf-8"
            )
            self._run(["git", "add", "src/script-a.user.js", "src/script-b.user.js"], cwd=repo)
            self._run(["git", "commit", "-m", "fix: update both"], cwd=repo)

            res = self._run(
                [
                    sys.executable,
                    str(repo / "tools" / "workflow.py"),
                    "bump",
                    "--bump-type",
                    "patch",
                    "--scripts",
                    "src/script-a.user.js",
                ],
                cwd=repo,
                check=False,
            )
            self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
            a_text = (repo / "src" / "script-a.user.js").read_text(encoding="utf-8")
            b_text = (repo / "src" / "script-b.user.js").read_text(encoding="utf-8")
            self.assertIn("@version      1.0.1", a_text)
            self.assertIn("@version      1.0.0", b_text)

            res_bad = self._run(
                [
                    sys.executable,
                    str(repo / "tools" / "workflow.py"),
                    "bump",
                    "--bump-type",
                    "patch",
                    "--scripts",
                    "src/missing.user.js",
                ],
                cwd=repo,
                check=False,
            )
            self.assertNotEqual(res_bad.returncode, 0, res_bad.stdout + res_bad.stderr)

    def test_check_json_includes_index_and_slug(self) -> None:
        with tempfile.TemporaryDirectory(prefix="wf_rel_") as tmp_dir:
            _, repo = self._setup_repo(Path(tmp_dir))

            scopes_file = repo / ".agents" / "skills" / "git-workflow" / "references" / "commit-scopes.md"
            scopes_file.parent.mkdir(parents=True, exist_ok=True)
            scopes_file.write_text(
                "| `script-a.user.js` | `custom-slug-a` |\n| `script-b.user.js` | `custom-slug-b` |\n",
                encoding="utf-8",
            )
            (repo / "src" / "script-a.user.js").write_text(
                USERJS_TEMPLATE.format(name="Script A", body="v2"), encoding="utf-8"
            )
            (repo / "src" / "script-b.user.js").write_text(
                USERJS_TEMPLATE.format(name="Script B", body="v2"), encoding="utf-8"
            )
            self._run(["git", "add", "src/script-a.user.js", "src/script-b.user.js"], cwd=repo)
            self._run(["git", "commit", "-m", "fix: update both"], cwd=repo)

            res = self._run(
                [sys.executable, str(repo / "tools" / "workflow.py"), "check", "--json"],
                cwd=repo,
                check=False,
            )
            data = json.loads(res.stdout)
            self.assertEqual(len(data["scripts"]), 2)
            self.assertEqual(data["scripts"][0]["index"], 1)
            self.assertEqual(data["scripts"][0]["slug"], "custom-slug-a")
            self.assertEqual(data["scripts"][1]["index"], 2)
            self.assertEqual(data["scripts"][1]["slug"], "custom-slug-b")

    def test_selective_release_rebuilds_userscripts_md_from_main_only(self) -> None:
        with tempfile.TemporaryDirectory(prefix="wf_rel_") as tmp_dir:
            _, repo = self._setup_repo(Path(tmp_dir))
            shutil.copy2(WORKFLOW_PY.parent / "build_list.py", repo / "tools" / "build_list.py")

            # Add build_list.py + initial USERSCRIPTS.md on main and rebase dev onto main
            self._run(["git", "checkout", "main"], cwd=repo)
            shutil.copy2(WORKFLOW_PY.parent / "build_list.py", repo / "tools" / "build_list.py")
            (repo / "docs").mkdir(exist_ok=True)
            self._run([sys.executable, str(repo / "tools" / "build_list.py")], cwd=repo)
            self._run(["git", "add", "tools/build_list.py", "docs/USERSCRIPTS.md"], cwd=repo)
            self._run(["git", "commit", "-m", "chore: add build_list and initial USERSCRIPTS.md"], cwd=repo)
            self._run(["git", "push", "origin", "main"], cwd=repo)
            self._run(["git", "checkout", "dev"], cwd=repo)
            self._run(["git", "rebase", "main"], cwd=repo)

            # Create an unreleased WIP script on dev AND a dev commit that writes it into USERSCRIPTS.md
            (repo / "src" / "wip-script.user.js").write_text(
                USERJS_TEMPLATE.format(name="WIP Unreleased Script", body="wip"),
                encoding="utf-8",
            )
            self._run(["git", "add", "src/wip-script.user.js"], cwd=repo)
            self._run([sys.executable, str(repo / "tools" / "build_list.py")], cwd=repo)
            self._run(["git", "add", "docs/USERSCRIPTS.md"], cwd=repo)
            self._run(["git", "commit", "-m", "feat(wip): add WIP script and docs preview"], cwd=repo)

            # Modify script-a cleanly on dev
            (repo / "src" / "script-a.user.js").write_text(
                USERJS_TEMPLATE.format(name="Script A", body="v2"),
                encoding="utf-8",
            )
            self._run(["git", "add", "src/script-a.user.js"], cwd=repo)
            self._run(["git", "commit", "-m", "fix(script-a): release v2"], cwd=repo)

            # Selectively release ONLY script-a
            res = self._run(
                [
                    sys.executable,
                    str(repo / "tools" / "workflow.py"),
                    "release",
                    "--non-interactive",
                    "--scripts",
                    "src/script-a.user.js",
                    "--bump-type",
                    "patch",
                    "--push",
                ],
                cwd=repo,
                check=False,
            )
            self.assertEqual(res.returncode, 0, res.stdout + res.stderr)

            main_list = self._run(["git", "show", "origin/main:docs/USERSCRIPTS.md"], cwd=repo).stdout
            self.assertIn("## Script A", main_list)
            self.assertIn("## Script B", main_list)
            self.assertNotIn("WIP Unreleased Script", main_list)
            self.assertNotIn("wip-script.user.js", main_list)

    def test_release_files_userscripts_md_strips_leaked_section_from_main(self) -> None:
        with tempfile.TemporaryDirectory(prefix="wf_rel_") as tmp_dir:
            _, repo = self._setup_repo(Path(tmp_dir))
            shutil.copy2(WORKFLOW_PY.parent / "build_list.py", repo / "tools" / "build_list.py")

            # Main has build_list.py and a leaked WIP section in docs/USERSCRIPTS.md without its src file
            self._run(["git", "checkout", "main"], cwd=repo)
            shutil.copy2(WORKFLOW_PY.parent / "build_list.py", repo / "tools" / "build_list.py")
            (repo / "docs").mkdir(exist_ok=True)
            self._run([sys.executable, str(repo / "tools" / "build_list.py")], cwd=repo)
            leaked = (repo / "docs" / "USERSCRIPTS.md").read_text(encoding="utf-8") + "\n## Leaked WIP Script\n\nLeaked docs\n"
            (repo / "docs" / "USERSCRIPTS.md").write_text(leaked, encoding="utf-8")
            self._run(["git", "add", "tools/build_list.py", "docs/USERSCRIPTS.md"], cwd=repo)
            self._run(["git", "commit", "-m", "chore: seed main with leaked USERSCRIPTS.md"], cwd=repo)
            self._run(["git", "push", "origin", "main"], cwd=repo)
            self._run(["git", "checkout", "dev"], cwd=repo)
            self._run(["git", "rebase", "main"], cwd=repo)

            # Dev also has an unreleased WIP script in src/ so rebuilding dev directly would fail
            (repo / "src" / "wip-script.user.js").write_text(
                USERJS_TEMPLATE.format(name="WIP Unreleased Script", body="wip"),
                encoding="utf-8",
            )
            self._run(["git", "add", "src/wip-script.user.js"], cwd=repo)
            self._run(["git", "commit", "-m", "feat(wip): add WIP script"], cwd=repo)

            res = self._run(
                [
                    sys.executable,
                    str(repo / "tools" / "workflow.py"),
                    "release",
                    "--non-interactive",
                    "--scripts",
                    "none",
                    "--files",
                    "docs/USERSCRIPTS.md",
                    "--push",
                ],
                cwd=repo,
                check=False,
            )
            self.assertEqual(res.returncode, 0, res.stdout + res.stderr)

            main_list = self._run(["git", "show", "origin/main:docs/USERSCRIPTS.md"], cwd=repo).stdout
            self.assertIn("## Script A", main_list)
            self.assertIn("## Script B", main_list)
            self.assertNotIn("Leaked WIP Script", main_list)
            self.assertNotIn("WIP Unreleased Script", main_list)

    def test_selective_release_auto_resolves_userscripts_md_rebase_conflict(self) -> None:
        with tempfile.TemporaryDirectory(prefix="wf_rel_") as tmp_dir:
            _, repo = self._setup_repo(Path(tmp_dir))

            self._run(["git", "checkout", "main"], cwd=repo)
            shutil.copy2(WORKFLOW_PY.parent / "build_list.py", repo / "tools" / "build_list.py")
            (repo / "docs").mkdir(exist_ok=True)
            self._run([sys.executable, str(repo / "tools" / "build_list.py")], cwd=repo)
            leaked = (repo / "docs" / "USERSCRIPTS.md").read_text(encoding="utf-8") + "\n## WIP Unreleased Script\n\nInitial WIP docs\n"
            (repo / "docs" / "USERSCRIPTS.md").write_text(leaked, encoding="utf-8")
            self._run(["git", "add", "tools/build_list.py", "docs/USERSCRIPTS.md"], cwd=repo)
            self._run(["git", "commit", "-m", "chore: seed main with leaked USERSCRIPTS.md"], cwd=repo)
            self._run(["git", "push", "origin", "main"], cwd=repo)

            self._run(["git", "checkout", "dev"], cwd=repo)
            self._run(["git", "rebase", "main"], cwd=repo)

            # Dev has an unreleased WIP script and a commit editing both WIP docs and another file
            (repo / "src" / "wip-script.user.js").write_text(
                USERJS_TEMPLATE.format(name="WIP Unreleased Script", body="wip"),
                encoding="utf-8",
            )
            (repo / "docs" / "notes.md").write_text("wip notes\n", encoding="utf-8")
            self._run(["git", "add", "src/wip-script.user.js"], cwd=repo)
            self._run([sys.executable, str(repo / "tools" / "build_list.py")], cwd=repo)
            self._run(["git", "add", "docs/notes.md", "docs/USERSCRIPTS.md"], cwd=repo)
            self._run(["git", "commit", "-m", "feat(wip): add WIP script and update docs"], cwd=repo)

            # Simulate an earlier selective release on main that rebuilt docs/USERSCRIPTS.md without WIP script
            self._run(["git", "checkout", "main"], cwd=repo)
            self._run([sys.executable, str(repo / "tools" / "build_list.py")], cwd=repo)
            self._run(["git", "add", "docs/USERSCRIPTS.md"], cwd=repo)
            self._run(["git", "commit", "-m", "chore(docs): update userscripts list"], cwd=repo)
            self._run(["git", "push", "origin", "main"], cwd=repo)

            # Back on dev, bump and commit script-a, then selectively release only script-a
            self._run(["git", "checkout", "dev"], cwd=repo)
            updated_a = USERJS_TEMPLATE.format(name="Script A", body="v2").replace(
                "// @version      1.0.0", "// @version      1.0.1"
            )
            (repo / "src" / "script-a.user.js").write_text(updated_a, encoding="utf-8")
            self._run(["git", "add", "src/script-a.user.js"], cwd=repo)
            self._run(["git", "commit", "-m", "fix(script-a): update a"], cwd=repo)

            res = self._run(
                [
                    sys.executable,
                    str(repo / "tools" / "workflow.py"),
                    "release",
                    "--non-interactive",
                    "--scripts",
                    "script-a",
                    "--push",
                ],
                cwd=repo,
                check=False,
            )
            self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
            self.assertEqual(self._run(["git", "branch", "--show-current"], cwd=repo).stdout.strip(), "dev")

            main_a = self._run(["git", "show", "origin/main:src/script-a.user.js"], cwd=repo).stdout
            self.assertIn("'v2'", main_a)
            main_list = self._run(["git", "show", "origin/main:docs/USERSCRIPTS.md"], cwd=repo).stdout
            self.assertNotIn("WIP Unreleased Script", main_list)

            dev_list = (repo / "docs" / "USERSCRIPTS.md").read_text(encoding="utf-8")
            self.assertIn("## WIP Unreleased Script", dev_list)
            self.assertEqual((repo / "docs" / "notes.md").read_text(encoding="utf-8"), "wip notes\n")
            is_ancestor = self._run(["git", "merge-base", "--is-ancestor", "origin/main", "dev"], cwd=repo, check=False)
            self.assertEqual(is_ancestor.returncode, 0)


if __name__ == "__main__":
    unittest.main()
