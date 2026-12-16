#!/usr/bin/env python3
"""Vendor Google's ARCore client AAR for :arcore_client, minus libarcore_sdk_c.so.

The renderer AAR built by ViroCore already packs libarcore_sdk_c.so for
arm64-v8a and armeabi-v7a from its own `com.google.ar:core` dependency.
Shipping a second copy for those ABIs makes an app's mergeNativeLibs fail on
the duplicate path, so they are removed here; other ABIs keep Google's copy.
This module carries everything else: the Java classes, libarcore_sdk_jni.so,
resources and R8 rules.
Both halves must come from the same ARCore release; scripts/build-pico-package.py
refuses to pair a renderer whose ARCore version differs from this one.

Usage: python3 scripts/vendor-arcore-client.py 1.51.0
Downloads only from Google Maven and checks Google's published SHA-1 before use.
"""

import argparse
import hashlib
import io
import json
from pathlib import Path
import re
import sys
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parent.parent
CLIENT = ROOT / "android/arcore_client"
BRIDGE_GRADLE = ROOT / "android/viro_bridge/build.gradle"
MAVEN = "https://dl.google.com/android/maven2/com/google/ar/core"
# ViroCore's viroreact module packs libarcore_sdk_c.so for exactly these ABIs
# (its abiFilters). Every other ABI keeps Google's copy, or that ABI's
# libarcore_sdk_jni.so would have no libarcore_sdk_c.so to load.
RENDERER_ABIS = ("arm64-v8a", "armeabi-v7a")
STRIP = re.compile(r"jni/(%s)/libarcore_sdk_c\.so\Z" % "|".join(map(re.escape, RENDERER_ABIS)))
VERSION = re.compile(r"[0-9]+\.[0-9]+\.[0-9]+\Z")


def fetch(url):
    with urllib.request.urlopen(url, timeout=60) as response:
        return response.read()


def strip_c_api(upstream):
    """Copy every entry except the C API libraries, keeping order and metadata."""
    removed, out = [], io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(upstream)) as source, \
         zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as target:
        for info in source.infolist():
            if STRIP.match(info.filename):
                removed.append(info.filename)
                continue
            target.writestr(info, source.read(info.filename))
    if not removed:
        raise ValueError("Upstream AAR has no libarcore_sdk_c.so to remove; check the layout")
    if len(removed) != len(RENDERER_ABIS):
        raise ValueError(f"Expected libarcore_sdk_c.so for {RENDERER_ABIS}, removed {removed}")
    return out.getvalue(), removed


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("version")
    version = parser.parse_args().version
    if not VERSION.fullmatch(version):
        parser.error("version must look like 1.51.0")

    url = f"{MAVEN}/{version}/core-{version}.aar"
    upstream = fetch(url)
    expected_sha1 = fetch(url + ".sha1").decode().split()[0].strip()
    if hashlib.sha1(upstream).hexdigest() != expected_sha1:
        raise SystemExit(f"SHA-1 mismatch for {url}")
    stripped, removed = strip_c_api(upstream)

    for old in CLIENT.glob("core-*.aar"):
        old.unlink()
    name = f"core-{version}.aar"
    (CLIENT / name).write_bytes(stripped)
    (CLIENT / "build.gradle").write_text(
        'configurations.maybeCreate("default")\n'
        f"artifacts.add(\"default\", file('{name}'))\n"
    )
    (CLIENT / "arcore-client.json").write_text(json.dumps({
        "upstream": url,
        "upstreamSha1": expected_sha1,
        "upstreamSha256": hashlib.sha256(upstream).hexdigest(),
        "removed": removed,
        "reason": "The ViroCore renderer AAR packs libarcore_sdk_c.so from the same ARCore release.",
        "artifact": name,
        "sha256": hashlib.sha256(stripped).hexdigest(),
    }, indent=2) + "\n")

    gradle = BRIDGE_GRADLE.read_text()
    updated, count = re.subn(r"compileOnly 'com\.google\.ar:core:[0-9.]+'",
                             f"compileOnly 'com.google.ar:core:{version}'", gradle)
    if count != 1:
        raise SystemExit("Expected exactly one ARCore compileOnly line in viro_bridge/build.gradle")
    BRIDGE_GRADLE.write_text(updated)
    print(f"Vendored {name} ({hashlib.sha256(stripped).hexdigest()}); removed {len(removed)} C API libraries")


if __name__ == "__main__":
    sys.exit(main())
