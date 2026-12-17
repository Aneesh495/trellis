"""Check the distribution metadata and copied license from the installed wheel."""

from importlib.metadata import distribution
from pathlib import Path

from trellis import __version__


def main():
    sdk = distribution("trellis-sdk")
    metadata = sdk.metadata
    assert metadata["Version"] == __version__
    assert metadata["License-Expression"] == "MIT"
    assert metadata["Description-Content-Type"] == "text/markdown"
    assert metadata["Description"].startswith("# Trellis Python SDK\n")
    assert metadata.get_all("License-File") == ["LICENSE"]
    notices = [
        sdk.locate_file(path)
        for path in sdk.files or []
        if path.as_posix().endswith(".dist-info/licenses/LICENSE")
    ]
    assert len(notices) == 1
    source_license = Path(__file__).resolve().parents[1] / "LICENSE"
    assert notices[0].read_bytes() == source_license.read_bytes()


if __name__ == "__main__":
    main()
