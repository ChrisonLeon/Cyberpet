#!/usr/bin/env python3
"""Convert the old log and SQLite export into a private Cyberpet import TSV."""

import argparse
from collections import Counter
import csv
from datetime import datetime, timezone
from hashlib import sha256
from pathlib import Path
import re
import sqlite3
import tempfile
from zoneinfo import ZoneInfo

BEIJING = ZoneInfo("Asia/Shanghai")
PLATFORMS = {"win32": "windows", "darwin": "macos", "linux": "linux", "android": "android"}
HEADER = ("registered_at", "platform", "version", "installation_id", "source", "platform_detail")
VERSION = re.compile(r"[0-9]+\.[0-9]+\.[0-9]+(?:[-+][a-zA-Z0-9.-]+)?")
UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")


def read_legacy_log(path):
    occurrences = Counter()
    records = []
    for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        stamp, raw_version, detail = line.split("\t")
        platform = PLATFORMS.get(detail.split("-", 1)[0])
        version = raw_version.lstrip("v")
        if platform is None or not re.fullmatch(r"[a-zA-Z0-9_-]{1,40}", detail):
            raise ValueError(f"Unrecognized platform on line {number}")
        if len(version) > 32 or not VERSION.fullmatch(version):
            raise ValueError(f"Invalid version on line {number}")
        timestamp = datetime.strptime(stamp, "%Y-%m-%d %H:%M:%S").replace(tzinfo=BEIJING)
        occurrences[line] += 1
        digest = sha256(f"{line}\t{occurrences[line]}".encode("utf-8")).hexdigest()
        records.append((timestamp.isoformat(), platform, version, "legacy-" + digest, "legacy-log", detail))
    return records


def read_legacy_sqlite(path):
    records = []
    with sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True) as database:
        for identifier, platform, version, stamp in database.execute(
            "SELECT installation_id, platform, version, registered_at FROM installations"
        ):
            if not UUID.fullmatch(identifier) or platform not in PLATFORMS.values():
                raise ValueError("Invalid UUID or platform in historical database")
            if len(version) > 32 or not VERSION.fullmatch(version):
                raise ValueError("Invalid version in historical database")
            timestamp = datetime.strptime(stamp, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
            records.append((timestamp.astimezone(BEIJING).isoformat(), platform, version, identifier, "legacy-sqlite", ""))
    return records


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--log", required=True, type=Path)
    parser.add_argument("--sqlite", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    options = parser.parse_args()
    legacy_log = read_legacy_log(options.log)
    legacy_db = read_legacy_sqlite(options.sqlite)
    records = sorted(legacy_log + legacy_db)
    with tempfile.NamedTemporaryFile(
        mode="w", dir=options.output.parent, encoding="utf-8", newline="", delete=False
    ) as target:
        temporary = Path(target.name)
        try:
            writer = csv.writer(target, delimiter="\t", lineterminator="\n")
            writer.writerow(HEADER)
            writer.writerows(records)
            target.close()
            temporary.replace(options.output)
        finally:
            temporary.unlink(missing_ok=True)
    print(f"Prepared {len(legacy_log)} old log rows + {len(legacy_db)} SQLite rows = {len(records)} records.")


if __name__ == "__main__":
    main()
