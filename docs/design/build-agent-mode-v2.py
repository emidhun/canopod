#!/usr/bin/env python3
"""Build the standalone Agent mode prototype from its editable source files.

Run from any directory:
    python3 docs/design/build-agent-mode-v2.py
    python3 docs/design/build-agent-mode-v2.py --check

The template retains the document, font licenses, and app mount points.
styles.css includes the embedded fonts and all prototype styles. JavaScript
files are concatenated in dependency order without inserted whitespace.
The app source deliberately keeps the shared task, workflow, parallel-session,
and focus-dock logic in the same closure.
"""

from __future__ import annotations

import argparse
import hashlib
from pathlib import Path


DESIGN_DIR = Path(__file__).resolve().parent
SOURCE_DIR = DESIGN_DIR / "agent-mode-v2"
DEFAULT_OUTPUT = DESIGN_DIR / "canopod-agent-mode-v2.html"
SCRIPT_FILES = (
    "vendor.js",
    "data.js",
    "sessions-data.js",
    "terminal.js",
    "run-events.js",
    "app.js",
)
STYLE_FILES = (
    "styles.css", "agent-navigator.css", "terminal-viewport.css",
    "combined-workbench.css", "worktree-management.css", "workspace-shell.css", "compact-terminal.css", "web-preview.css", "run-workflow.css",
)
APP_MODULES = {
    b"/* AGENT_NAVIGATOR_IMPLEMENTATION */": "agent-navigator.js",
    b"/* COMBINED_WORKBENCH_IMPLEMENTATION */": "combined-workbench.js",
    b"/* WORKTREE_MANAGEMENT_IMPLEMENTATION */": "worktree-management.js",
    b"/* WORKSPACE_SHELL_IMPLEMENTATION */": "workspace-shell.js",
    b"/* COMPACT_TERMINAL_IMPLEMENTATION */": "compact-terminal.js",
    b"/* RUN_WORKFLOW_IMPLEMENTATION */": "run-workflow.js",
}


def script_bytes(filename: str) -> bytes:
    content = (SOURCE_DIR / filename).read_bytes()
    if filename == "app.js":
        for marker, module in APP_MODULES.items():
            if content.count(marker) != 1:
                raise ValueError(f"app.js must contain exactly one {marker.decode()}")
            content = content.replace(marker, (SOURCE_DIR / module).read_bytes())
    return content


def build_bytes() -> bytes:
    """Assemble the document without rewriting encoding or line endings."""
    template = (SOURCE_DIR / "template.html").read_bytes()
    replacements = {
        b"{{CANOPOD_STYLE}}": b"\n".join((SOURCE_DIR / filename).read_bytes() for filename in STYLE_FILES),
        b"{{CANOPOD_SCRIPT}}": b"".join(script_bytes(filename) for filename in SCRIPT_FILES),
    }
    for marker, content in replacements.items():
        if template.count(marker) != 1:
            raise ValueError(
                f"template.html must contain exactly one {marker.decode()} placeholder"
            )
        template = template.replace(marker, content, 1)
    return template


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--check",
        action="store_true",
        help="Verify that the saved HTML matches the sources; do not write files.",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=DEFAULT_OUTPUT,
        help="Output HTML path (default: docs/design/canopod-agent-mode-v2.html).",
    )
    args = parser.parse_args()
    try:
        result = build_bytes()
    except (OSError, ValueError) as error:
        parser.exit(1, f"Build failed: {error}\n")

    output = args.output.resolve()
    existing = output.read_bytes() if output.exists() else None
    digest = hashlib.sha256(result).hexdigest()
    if args.check:
        if existing != result:
            parser.exit(1, f"Out of date: {output}\nRun this builder to regenerate it.\n")
        print(f"Byte-identical: {output} ({len(result):,} bytes; SHA256 {digest})")
        return 0

    if existing == result:
        print(f"Up to date: {output} ({len(result):,} bytes)")
        return 0

    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_bytes(result)
    print(f"Built: {output} ({len(result):,} bytes; SHA256 {digest})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
