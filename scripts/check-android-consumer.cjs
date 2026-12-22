#!/usr/bin/env node
"use strict";

// Production consumer check for the Android packages. Packs this checkout,
// installs the tarball into a fresh Expo SDK 59 app, runs `expo prebuild` with
// the Viro plugin, and builds a release APK with R8 minification on (the
// template's android.enableMinifyInReleaseBuilds=true is left as is). Then it
// reads the APK: one copy of each native library, 16 KB-aligned arm64 ELF
// segments, and the bridge and renderer classes that JNI and reflection find
// by name still present after shrinking.
//
//   node scripts/check-android-consumer.cjs --out <new dir> [--xr-mode AR] [--skip-build]
//
// Needs ANDROID_HOME, a JDK 17 and network access to npm and Maven.
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const repo = path.resolve(__dirname, "..");
const arg = (name, fallback) => {
  const index = process.argv.indexOf(name);
  if (index === -1) return fallback;
  const value = process.argv[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`${name} needs a value`);
  return value;
};
const out = path.resolve(arg("--out", path.join(repo, "build", "android-consumer")));
const xrModes = arg("--xr-mode", "AR,GVR").split(",");
const skipBuild = process.argv.includes("--skip-build");
assert(!fs.existsSync(out), `Output already exists: ${out}. Choose a new --out directory.`);
assert(fs.existsSync(path.join(repo, "dist", "plugins", "withViro.js")), "Run npm run build first.");
fs.mkdirSync(path.join(out, "vendor"), { recursive: true });

function run(command, args, cwd = out, extraEnv = {}) {
  execFileSync(command, args, { cwd, stdio: "inherit", env: { ...process.env, CI: "1", ...extraEnv } });
}
const installedVersion = (name) =>
  JSON.parse(fs.readFileSync(path.join(repo, "node_modules", name, "package.json"), "utf8")).version;
const sha256 = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

function packTarball() {
  const output = execFileSync(
    "npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", path.join(out, "vendor")],
    { cwd: repo, encoding: "utf8" }
  );
  const parsed = JSON.parse(output);
  // npm 11 prints a list, npm 12 an object keyed by package name.
  const entries = Array.isArray(parsed) ? parsed : Object.values(parsed);
  assert.equal(entries.length, 1, "npm pack must produce one package");
  return entries[0].filename;
}

// ELF64 program headers: every PT_LOAD must be aligned to at least 16 KB.
function minLoadAlign(buffer) {
  assert.equal(buffer.readUInt32BE(0), 0x7f454c46, "not an ELF file");
  assert.equal(buffer[4], 2, "expected ELF64");
  const phoff = Number(buffer.readBigUInt64LE(0x20));
  const phentsize = buffer.readUInt16LE(0x36);
  const phnum = buffer.readUInt16LE(0x38);
  let min = Infinity;
  for (let i = 0; i < phnum; i++) {
    const base = phoff + i * phentsize;
    if (buffer.readUInt32LE(base) !== 1) continue; // PT_LOAD
    min = Math.min(min, Number(buffer.readBigUInt64LE(base + 0x30)));
  }
  return min;
}

function unzipList(apk) {
  return execFileSync("unzip", ["-Z1", apk], { encoding: "utf8" }).split("\n").filter(Boolean);
}

function main() {
  const sourceCommit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim();
  const sourceDirty = Boolean(execFileSync("git", ["status", "--porcelain"], { cwd: repo, encoding: "utf8" }).trim());
  const tarball = packTarball();

  fs.writeFileSync(path.join(out, "package.json"), JSON.stringify({
    name: "viro-android-consumer",
    version: "1.0.0",
    private: true,
    main: "index.js",
    dependencies: {
      "@reactvision/react-viro": `file:vendor/${tarball}`,
      expo: installedVersion("expo"),
      // Keep the asset module and its network reporter on the same SDK patch set.
      "expo-asset": installedVersion("expo-asset"),
      "expo-modules-core": installedVersion("expo-modules-core"),
      react: installedVersion("react"),
      "react-native": installedVersion("react-native"),
      zustand: installedVersion("zustand"),
    },
  }, null, 2) + "\n");
  fs.writeFileSync(path.join(out, "app.json"), JSON.stringify({
    expo: {
      name: "Viro Consumer",
      slug: "viro-consumer",
      version: "1.0.0",
      platforms: ["android"],
      android: { package: "com.viro.consumercheck" },
      plugins: [["@reactvision/react-viro", { telemetry: false, android: { xRMode: xrModes } }]],
    },
  }, null, 2) + "\n");
  fs.writeFileSync(path.join(out, "index.js"), [
    'import { registerRootComponent } from "expo";',
    'import { ViroARSceneNavigator, ViroARScene, ViroText } from "@reactvision/react-viro";',
    'import * as React from "react";',
    "const Scene = () => React.createElement(ViroARScene, null,",
    '  React.createElement(ViroText, { text: "consumer", position: [0, 0, -1] }));',
    "registerRootComponent(() => React.createElement(ViroARSceneNavigator, { initialScene: { scene: Scene } }));",
    "",
  ].join("\n"));

  run("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund", "--loglevel=error"]);
  const expo = path.join(out, "node_modules", "expo", "bin", "cli");
  run(process.execPath, [expo, "prebuild", "--platform", "android", "--no-install", "--clean"]);
  const properties = fs.readFileSync(path.join(out, "android", "gradle.properties"), "utf8");
  assert.match(properties, /^android\.enableMinifyInReleaseBuilds=true$/m, "template no longer minifies release builds");

  const report = {
    sourceCommit, sourceDirty, xrModes,
    packageSha256: sha256(path.join(out, "vendor", tarball)),
    prebuild: "passed",
  };
  if (!skipBuild) {
    run(path.join(out, "android", "gradlew"), [
      ":app:assembleRelease", "--no-daemon", "-PreactNativeArchitectures=arm64-v8a",
    ], path.join(out, "android"));
    const apkDir = path.join(out, "android", "app", "build", "outputs", "apk", "release");
    const apks = fs.readdirSync(apkDir).filter((file) => file.endsWith(".apk"));
    assert.equal(apks.length, 1, "Expected one release APK");
    const apk = path.join(apkDir, apks[0]);
    const entries = unzipList(apk);
    const libs = entries.filter((entry) => /^lib\/arm64-v8a\/[^/]+\.so$/.test(entry));
    for (const required of ["libviro_renderer.so", "libc++_shared.so", "libopenxr_loader.so", "libgvr.so"]) {
      assert(libs.includes(`lib/arm64-v8a/${required}`), `APK lacks ${required}`);
    }
    assert.equal(new Set(libs).size, libs.length, "duplicate native library paths in the APK");

    const extracted = path.join(out, "apk-lib");
    fs.mkdirSync(extracted);
    execFileSync("unzip", ["-q", apk, "lib/arm64-v8a/*", "-d", extracted]);
    const alignment = {};
    for (const lib of libs) {
      const align = minLoadAlign(fs.readFileSync(path.join(extracted, lib)));
      alignment[path.basename(lib)] = align;
      assert(align >= 16384, `${lib}: PT_LOAD alignment ${align} is below 16 KB`);
    }

    // R8 must keep what native code looks up by name.
    const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
    assert(sdk, "Set ANDROID_HOME");
    const analyzer = fs.readdirSync(path.join(sdk, "cmdline-tools"))
      .map((version) => path.join(sdk, "cmdline-tools", version, "bin", "apkanalyzer"))
      .find((file) => fs.existsSync(file));
    assert(analyzer, "Install the Android SDK command-line tools (apkanalyzer)");
    const classes = execFileSync(analyzer, ["dex", "packages", "--defined-only", apk], {
      encoding: "utf8", maxBuffer: 256 * 1024 * 1024,
    });
    for (const name of [
      "com.viro.core.ViroViewARCore",
      "com.viro.core.ViroViewOpenXR",
      "com.viromedia.bridge.module.VpsScanUploadWorker",
      "androidx.work.impl.WorkDatabase_Impl",
    ]) {
      assert(new RegExp(`^C\\s.*\\s${name.replace(/\./g, "\\.")}$`, "m").test(classes), `R8 removed ${name}`);
    }
    // The renderer's native code finds com.viro.* classes by name. Code that
    // only Java calls (ReactViroPackage, view managers) may be renamed.
    const mapping = fs.readFileSync(
      path.join(out, "android", "app", "build", "outputs", "mapping", "release", "mapping.txt"), "utf8"
    );
    const renamed = [...mapping.matchAll(/^(com\.viro\.[\w.$]+) -> ([\w.$]+):$/gm)]
      // D8 generates $$ExternalSynthetic lambda classes in the app; they are not in the AAR.
      .filter(([, from, to]) => from !== to && !from.includes("$$ExternalSynthetic"))
      .map(([, from, to]) => `${from} -> ${to}`);
    assert.deepEqual(renamed, [], "R8 renamed com.viro classes that JNI looks up by name");
    Object.assign(report, {
      apkBuild: "passed",
      minified: true,
      apkSha256: sha256(apk),
      nativeLibraries: libs.length,
      minLoadAlignment: alignment,
    });
  }
  report.device = "not-run";
  fs.writeFileSync(path.join(out, "validation.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
}

main();
