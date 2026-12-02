"""Build public React assets and hydrate the pinned local inference model."""

import shutil
import subprocess
import sys
from pathlib import Path


def main():
    root = Path(__file__).resolve().parents[1]
    npm = "npm.cmd" if sys.platform == "win32" else "npm"
    subprocess.run([npm, "ci", "--prefix", "frontend"], cwd=root, check=True)
    subprocess.run([npm, "run", "build", "--prefix", "frontend"], cwd=root, check=True)
    shutil.copytree(root / "frontend" / "dist", root / "public", dirs_exist_ok=True)
    subprocess.run([sys.executable, "-m", "app.cli", "fetch-model"], cwd=root, check=True)


if __name__ == "__main__":
    main()
