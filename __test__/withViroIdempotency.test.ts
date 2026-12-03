import { describe, expect, test } from "@jest/globals";
import fs from "fs";
import os from "os";
import path from "path";
import {
  applyViroAppBuildGradle,
  applyViroProjectBuildGradle,
  applyViroSettingsGradle,
  withViroAndroid,
} from "../plugins/withViroAndroid";
import { applyViroPodfile, withViroIos } from "../plugins/withViroIos";
import { insertLinesHelper } from "../plugins/util/insertLinesHelper";
import { resolveViroOptions } from "../plugins/util/viroPluginOptions";

const PLUGIN = "@reactvision/react-viro";

function modRequest(platform: string, modName: string, root = "/") {
  return { platform, modName, projectRoot: root, platformProjectRoot: root, introspect: false };
}

function appConfig(options?: Record<string, unknown>): any {
  return { name: "app", slug: "app", plugins: [options ? [PLUGIN, options] : PLUGIN] };
}

function baseManifest(): any {
  return {
    manifest: {
      $: {},
      "uses-permission": [],
      "uses-feature": [{ $: { "android:name": "android.hardware.location.gps" } }],
      application: [
        {
          $: {},
          activity: [{ "intent-filter": [{ category: [] }] }],
          "meta-data": [],
        },
      ],
    },
  };
}

async function runMod(config: any, platform: string, modName: string, modResults: any, root?: string) {
  const result = await config.mods[platform][modName]({
    ...config,
    modResults,
    modRequest: modRequest(platform, modName, root),
  });
  return result.modResults;
}

const names = (items: any[]) => items.map((item) => item.$["android:name"]);

describe("android manifest mod run twice", () => {
  const options = {
    googleCloudApiKey: "g-key",
    rvApiKey: "rv-1",
    rvProjectId: "project",
    rvEndpoint: "https://staging.example",
    android: { xRMode: ["GVR", "AR"] },
  };

  test("does not duplicate meta-data, launcher categories or features", async () => {
    const config: any = withViroAndroid(appConfig(options), options);
    const once = await runMod(config, "android", "manifest", baseManifest());
    const snapshot = JSON.parse(JSON.stringify(once));
    const twice = await runMod(config, "android", "manifest", once);

    expect(twice).toEqual(snapshot);
    const app = twice.manifest.application[0];
    const metaNames = names(app["meta-data"]);
    expect(new Set(metaNames).size).toBe(metaNames.length);
    expect(metaNames).toEqual(
      expect.arrayContaining([
        "com.google.ar.core",
        "com.google.android.ar.API_KEY",
        "com.reactvision.RVApiKey",
        "com.reactvision.RVProjectId",
        "com.reactvision.RVEndpoint",
      ])
    );
    const categories = names(app.activity[0]["intent-filter"][0].category);
    expect(categories).toEqual([
      "com.google.intent.category.CARDBOARD",
      "com.google.intent.category.DAYDREAM",
    ]);
    const featureKeys = twice.manifest["uses-feature"].map(
      (f: any) => f.$["android:name"] ?? f.$["android:glEsVersion"]
    );
    expect(new Set(featureKeys).size).toBe(featureKeys.length);
  });

  test("a changed rvApiKey replaces the previous one", async () => {
    const first: any = withViroAndroid(appConfig(options), options);
    const once = await runMod(first, "android", "manifest", baseManifest());
    const changed = { ...options, rvApiKey: "rv-2" };
    const second: any = withViroAndroid(appConfig(changed), changed);
    const twice = await runMod(second, "android", "manifest", once);
    const keys = twice.manifest.application[0]["meta-data"].filter(
      (m: any) => m.$["android:name"] === "com.reactvision.RVApiKey"
    );
    expect(keys.map((m: any) => m.$["android:value"])).toEqual(["rv-2"]);
  });

  test("keeps uses-feature entries declared elsewhere", async () => {
    const config: any = withViroAndroid(appConfig(options), options);
    const result = await runMod(config, "android", "manifest", baseManifest());
    expect(names(result.manifest["uses-feature"].filter((f: any) => f.$["android:name"]))).toContain(
      "android.hardware.location.gps"
    );
  });

  test("works when the plugin is registered without options", async () => {
    const config: any = withViroAndroid(appConfig(), undefined);
    const result = await runMod(config, "android", "manifest", baseManifest());
    expect(names(result.manifest.application[0]["meta-data"])).toEqual(["com.google.ar.core"]);
  });
});

describe("gradle mods run twice", () => {
  test("settings.gradle gets one Viro block, updated in place", async () => {
    const config: any = withViroAndroid(appConfig(), undefined);
    const settings = { contents: "rootProject.name = 'app'\n", language: "groovy" };
    const once = await runMod(config, "android", "settingsGradle", settings, "/proj/android");
    const twice = await runMod(config, "android", "settingsGradle", { ...once }, "/proj/android");
    expect(twice.contents).toBe(once.contents);
    expect(twice.contents.match(/include ':react_viro'/g)).toHaveLength(1);
  });

  test("settings.gradle written by an earlier version is not repeated", async () => {
    const config: any = withViroAndroid(appConfig(), undefined);
    const legacy =
      "rootProject.name = 'app'\n" +
      "\ninclude ':react_viro', ':arcore_client', ':gvr_common', ':viro_renderer'\n" +
      "project(':arcore_client').projectDir = new File('../node_modules/x/android/arcore_client')\n" +
      "project(':gvr_common').projectDir = new File('../node_modules/x/android/gvr_common')\n" +
      "project(':viro_renderer').projectDir = new File('../node_modules/x/android/viro_renderer')\n" +
      "project(':react_viro').projectDir = new File('../node_modules/x/android/react_viro')\n    ";
    const result = await runMod(
      config,
      "android",
      "settingsGradle",
      { contents: legacy, language: "groovy" },
      "/proj/android"
    );
    expect(result.contents.match(/include ':react_viro'/g)).toHaveLength(1);
  });

  test("app/build.gradle gets the dependencies once", async () => {
    const config: any = withViroAndroid(appConfig(), undefined);
    const gradle = {
      contents: 'dependencies {\n    implementation("com.facebook.react:react-android")\n    other()\n}\n',
      language: "groovy",
    };
    const once = await runMod(config, "android", "appBuildGradle", gradle);
    const twice = await runMod(config, "android", "appBuildGradle", { ...once });
    expect(twice.contents).toBe(once.contents);
    expect(twice.contents.match(/project\(':gvr_common'\)/g)).toHaveLength(1);
    expect(twice.contents).toContain("other()");
  });
});

describe("ARCore only with the AR xRMode", () => {
  const gradle = () => ({
    contents: 'dependencies {\n    implementation("com.facebook.react:react-android")\n}\n',
    language: "groovy",
  });
  const settings = () => ({ contents: "rootProject.name = 'app'\n", language: "groovy" });
  const queried = (manifest: any) =>
    names(manifest.manifest.queries?.[0]?.package ?? []).includes("com.google.ar.core");
  const meta = (manifest: any) => names(manifest.manifest.application[0]["meta-data"]);

  test("a Quest-only build leaves ARCore out and keeps gvr_common", async () => {
    const options = { android: { xRMode: "QUEST" } };
    const config: any = withViroAndroid(appConfig(options), options);
    const app = await runMod(config, "android", "appBuildGradle", gradle());
    const set = await runMod(config, "android", "settingsGradle", settings(), "/proj/android");
    const manifest = await runMod(config, "android", "manifest", baseManifest());

    expect(app.contents).not.toContain(":arcore_client");
    expect(app.contents).toContain("project(':gvr_common')");
    expect(set.contents).not.toContain("arcore_client");
    expect(set.contents).toContain("include ':react_viro', ':gvr_common', ':viro_renderer'");
    expect(meta(manifest)).not.toContain("com.google.ar.core");
    expect(queried(manifest)).toBe(false);
  });

  test("a build that also targets phones keeps ARCore", async () => {
    const options = { android: { xRMode: ["AR", "QUEST"] } };
    const config: any = withViroAndroid(appConfig(options), options);
    const app = await runMod(config, "android", "appBuildGradle", gradle());
    const set = await runMod(config, "android", "settingsGradle", settings(), "/proj/android");
    const manifest = await runMod(config, "android", "manifest", baseManifest());

    expect(app.contents).toContain("implementation project(':arcore_client')");
    expect(set.contents).toContain("project(':arcore_client').projectDir");
    expect(meta(manifest)).toContain("com.google.ar.core");
    expect(queried(manifest)).toBe(true);
  });

  test("dropping AR on a later prebuild removes what the earlier one added", async () => {
    const withAR = { android: { xRMode: ["AR", "GVR"] } };
    const without = { android: { xRMode: ["GVR"] } };
    const first: any = withViroAndroid(appConfig(withAR), withAR);
    const second: any = withViroAndroid(appConfig(without), without);

    const app = await runMod(second, "android", "appBuildGradle", await runMod(first, "android", "appBuildGradle", gradle()));
    const set = await runMod(
      second,
      "android",
      "settingsGradle",
      await runMod(first, "android", "settingsGradle", settings(), "/proj/android"),
      "/proj/android"
    );
    const manifest = await runMod(second, "android", "manifest", await runMod(first, "android", "manifest", baseManifest()));

    expect(app.contents).not.toContain("arcore_client");
    expect(set.contents).not.toContain("arcore_client");
    expect(meta(manifest)).not.toContain("com.google.ar.core");
    expect(queried(manifest)).toBe(false);
  });

  test("a PICO-only build leaves ARCore out", async () => {
    const options = { android: { xRMode: ["PICO"] } };
    const config: any = withViroAndroid(appConfig(options), options);
    const app = await runMod(config, "android", "appBuildGradle", gradle());
    const set = await runMod(config, "android", "settingsGradle", settings(), "/proj/android");
    const manifest = await runMod(config, "android", "manifest", baseManifest());

    expect(app.contents).not.toContain("arcore_client");
    expect(set.contents).not.toContain("arcore_client");
    expect(meta(manifest)).not.toContain("com.google.ar.core");
    expect(queried(manifest)).toBe(false);
  });

  test("an AR-only build links ARCore", async () => {
    const options = { android: { xRMode: ["AR"] } };
    const config: any = withViroAndroid(appConfig(options), options);
    const app = await runMod(config, "android", "appBuildGradle", gradle());
    const set = await runMod(config, "android", "settingsGradle", settings(), "/proj/android");
    const manifest = await runMod(config, "android", "manifest", baseManifest());

    expect(app.contents).toContain("implementation project(':arcore_client')");
    expect(set.contents).toContain("include ':react_viro', ':arcore_client', ':gvr_common', ':viro_renderer'");
    expect(meta(manifest)).toContain("com.google.ar.core");
    expect(queried(manifest)).toBe(true);
  });

  test("dropping AR removes only ARCore's <queries> entry", async () => {
    const withAR = { android: { xRMode: ["AR", "PICO"] } };
    const without = { android: { xRMode: ["PICO"] } };
    const start = baseManifest();
    // What @expo-pico/core adds next to Viro's entry.
    start.manifest.queries = [
      { package: [{ $: { "android:name": "com.pico.openxr.broker" } }], intent: [{ action: [] }] },
    ];
    const first: any = withViroAndroid(appConfig(withAR), withAR);
    const second: any = withViroAndroid(appConfig(without), without);
    const manifest = await runMod(second, "android", "manifest", await runMod(first, "android", "manifest", start));

    expect(queried(manifest)).toBe(false);
    expect(names(manifest.manifest.queries[0].package)).toEqual(["com.pico.openxr.broker"]);
    expect(manifest.manifest.queries[0].intent).toHaveLength(1);
  });
});

describe("fork modes run twice", () => {
  const gradle = () => ({
    contents:
      "android {\n    defaultConfig {\n        applicationId 'com.example'\n    }\n}\n" +
      'dependencies {\n    implementation("com.facebook.react:react-android")\n}\n',
    language: "groovy",
  });
  const settings = () => ({ contents: "rootProject.name = 'app'\n", language: "groovy" });

  async function prebuild(options: any, start?: { app: any; set: any; manifest: any }) {
    const config: any = withViroAndroid(appConfig(options), options);
    return {
      app: await runMod(config, "android", "appBuildGradle", start?.app ?? gradle()),
      set: await runMod(config, "android", "settingsGradle", start?.set ?? settings(), "/proj/android"),
      manifest: await runMod(config, "android", "manifest", start?.manifest ?? baseManifest()),
    };
  }

  const snapshot = (value: unknown) => JSON.parse(JSON.stringify(value));

  for (const xRMode of [["QUEST"], ["AR", "QUEST"], ["QUEST", "PICO"], ["PICO"], ["AR", "GVR"]]) {
    test(`xRMode ${JSON.stringify(xRMode)}: a second prebuild changes nothing`, async () => {
      const options = { rvApiKey: "rv", android: { xRMode } };
      const once = await prebuild(options);
      const frozen = snapshot(once);
      const twice = await prebuild(options, snapshot(once));

      expect(twice.app.contents).toBe(frozen.app.contents);
      expect(twice.set.contents).toBe(frozen.set.contents);
      expect(twice.manifest).toEqual(frozen.manifest);
      expect(twice.app.contents.match(/missingDimensionStrategy 'device'/g)).toHaveLength(1);
      expect(twice.app.contents.match(/@generated begin viro-dependencies/g)).toHaveLength(1);
      expect(twice.set.contents.match(/@generated begin viro-settings/g)).toHaveLength(1);
      for (const key of ["uses-permission", "uses-feature"]) {
        const keys = twice.manifest.manifest[key].map(
          (e: any) => e.$["android:name"] ?? e.$["android:glEsVersion"]
        );
        expect(new Set(keys).size).toBe(keys.length);
      }
    });
  }

  test("the device dimension follows xRMode", async () => {
    const strategy = async (xRMode: string[]) =>
      (await prebuild({ android: { xRMode } })).app.contents.match(/missingDimensionStrategy 'device', '(\w+)'/)?.[1];
    expect(await strategy(["QUEST"])).toBe("quest");
    expect(await strategy(["PICO"])).toBe("pico");
    expect(await strategy(["AR"])).toBe("mobile");
  });

  test("an eye tracking opt-out on a later prebuild removes the entries, without remove markers", async () => {
    const on = await prebuild({ android: { xRMode: ["QUEST"] } });
    const off = await prebuild(
      { android: { xRMode: ["QUEST"], questFeatures: { eyeTracking: false } } },
      snapshot(on)
    );
    const all = [...off.manifest.manifest["uses-permission"], ...off.manifest.manifest["uses-feature"]];
    expect(names(all)).not.toContain("com.oculus.permission.EYE_TRACKING");
    expect(names(all)).not.toContain("oculus.software.eye_tracking");
    expect(all.filter((e: any) => e.$["tools:node"] === "remove" && /eye/i.test(e.$["android:name"]))).toEqual([]);
  });

  test("dropping QUEST removes the Quest features and keeps PICO's head tracking", async () => {
    const quest = await prebuild({ android: { xRMode: ["QUEST", "PICO"] } });
    const pico = await prebuild({ android: { xRMode: ["PICO"] } }, snapshot(quest));
    const features = names(pico.manifest.manifest["uses-feature"].filter((f: any) => f.$["android:name"]));
    expect(features).not.toContain("oculus.software.handtracking");
    expect(features).not.toContain("com.oculus.feature.PASSTHROUGH");
    expect(features).toContain("android.hardware.vr.headtracking");
    expect(features).toContain("android.hardware.location.gps");

    const phone = await prebuild({ android: { xRMode: ["AR"] } }, snapshot(quest));
    expect(names(phone.manifest.manifest["uses-feature"].filter((f: any) => f.$["android:name"]))).not.toContain(
      "android.hardware.vr.headtracking"
    );
  });

  test("app/build.gradle written by the fork before the markers is replaced", () => {
    const legacy =
      'dependencies {\n    implementation("com.facebook.react:react-android")\n' +
      "    // ========================================================================\n" +
      "    // ViroReact New Architecture (Fabric) Dependencies\n" +
      "    implementation project(':gvr_common')\n" +
      "    implementation project(':arcore_client')\n" +
      "    implementation project(path: ':react_viro')\n" +
      "    // @reactvision/react-viro: Meta VR Layout SDK\n" +
      "    implementation 'com.meta.metavrx.layout:layout-react-compat'\n" +
      "    // @reactvision/react-viro: end Meta VR Layout SDK\n" +
      "    // ========================================================================\n" +
      "    other()\n}\n";
    const result = applyViroAppBuildGradle(legacy, false);
    expect(result.match(/project\(':gvr_common'\)/g)).toHaveLength(1);
    expect(result).not.toContain("arcore_client");
    expect(result).not.toContain("com.meta.metavrx");
    expect(result).toContain("other()");
    expect(applyViroAppBuildGradle(result, false)).toBe(result);
  });

  test("the metaSpatialLayout lines stay inside the marked block", () => {
    const once = applyViroAppBuildGradle(gradle().contents, false, "\n    implementation 'x:layout'");
    expect(applyViroAppBuildGradle(once, false, "\n    implementation 'x:layout'")).toBe(once);
    const block = once.slice(once.indexOf("@generated begin"), once.indexOf("@generated end"));
    expect(block).toContain("implementation 'x:layout'");
    expect(applyViroAppBuildGradle(once, false)).not.toContain("x:layout");
  });

  test("Play Services Location ships only with ARCore, at 21.4.0", () => {
    const withAR = applyViroAppBuildGradle(gradle().contents, true);
    const without = applyViroAppBuildGradle(gradle().contents, false);
    expect(withAR).toContain("implementation 'com.google.android.gms:play-services-location:21.4.0'");
    expect(without).not.toContain("play-services-location");
    expect(without).toContain("implementation 'com.google.protobuf.nano:protobuf-javanano:3.1.0'");
    expect(applyViroAppBuildGradle(withAR, false)).toBe(without);
  });

  test("a one-line dependencies block keeps its closing brace outside the comment", () => {
    const oneLine = 'dependencies { implementation("com.facebook.react:react-android") }\n';
    const once = applyViroAppBuildGradle(oneLine, false);
    expect(once).not.toMatch(/@generated end viro-dependencies[^\n]*\}/);
    expect(once.trimEnd().endsWith("}")).toBe(true);
    expect(applyViroAppBuildGradle(once, false)).toBe(once);
  });

  test("the root build.gradle keeps its Android Gradle plugin and a higher minSdk", () => {
    const rn =
      "buildscript {\n    ext {\n        minSdkVersion = 32\n    }\n" +
      '    dependencies {\n        classpath("com.android.tools.build:gradle")\n    }\n}\n';
    expect(applyViroProjectBuildGradle(rn)).toBe(rn);
    expect(applyViroProjectBuildGradle(rn.replace("= 32", "= 21"))).toContain("minSdkVersion = 24");
    const expo = "minSdkVersion = Integer.parseInt(findProperty('android.minSdkVersion') ?: '24')\n";
    expect(applyViroProjectBuildGradle(expo)).toBe(expo);
  });

  test("settings.gradle keeps lines other plugins added", () => {
    const once = applyViroSettingsGradle("rootProject.name = 'app'\ninclude ':pico'\n", "../v", true);
    const twice = applyViroSettingsGradle(once, "../v", false);
    expect(twice).toContain("include ':pico'");
    expect(twice).not.toContain("arcore_client");
    expect(applyViroSettingsGradle(twice, "../v", false)).toBe(twice);
  });
});

describe("Podfile", () => {
  const podfile = [
    "platform :ios, '15.1'",
    "target 'app' do",
    "  use_react_native!(:path => config[:reactNativePath])",
    "",
    "  post_install do |installer|",
    "    react_native_post_install(installer)",
    "  end",
    "end",
    "",
  ].join("\n");
  const base = { viroIosRoot: "../node_modules/@reactvision/react-viro/ios" };

  test("applying twice gives the same Podfile", () => {
    for (const options of [
      base,
      { ...base, iosLinkage: "dynamic" as const },
      { ...base, cloudAnchorProvider: "arcore", geospatialAnchorProvider: "arcore" },
    ]) {
      const once = applyViroPodfile(podfile, options);
      expect(applyViroPodfile(once, options)).toBe(once);
      expect(once.match(/pod 'ViroReact'/g)).toHaveLength(1);
    }
  });

  test("a changed option replaces the earlier block", () => {
    const dynamic = applyViroPodfile(podfile, { ...base, iosLinkage: "dynamic" });
    const arcore = applyViroPodfile(dynamic, { ...base, includeARCore: true, iosLinkage: "static" });
    expect(arcore.match(/use_frameworks!/g)).toHaveLength(1);
    expect(arcore).toContain("use_frameworks! :linkage => :static");
    expect(arcore).toContain("pod 'ARCore/Geospatial'");
    const plain = applyViroPodfile(arcore, base);
    expect(plain).not.toContain("ARCore");
    expect(plain).not.toContain("use_frameworks!");
    expect(plain).not.toContain("weak_framework");
    expect(plain).toBe(applyViroPodfile(podfile, base));
  });

  test("does not require New Architecture in the Podfile", () => {
    expect(applyViroPodfile(podfile, base)).not.toContain("raise");
  });

  test("replaces the block an earlier version wrote, including its New Architecture check", () => {
    const legacy = podfile.replace(
      "\n  post_install",
      `  # ViroReact with integrated New Architecture (Fabric) support
  # Automatically includes Fabric components when RCT_NEW_ARCH_ENABLED=1
  pod 'ViroReact', :path => '../node_modules/@reactvision/react-viro/ios'
  pod 'ViroKit', :path => '../node_modules/@reactvision/react-viro/ios/dist/ViroRenderer/'

  # Enforce New Architecture requirement
  # ViroReact 2.43.1+ requires React Native New Architecture
  if ENV['RCT_NEW_ARCH_ENABLED'] != '1'
    raise "ViroReact requires New Architecture to be enabled. Please set RCT_NEW_ARCH_ENABLED=1 in ios/.xcode.env"
  end

  post_install`
    );
    const result = applyViroPodfile(legacy, base);
    expect(result.match(/pod 'ViroReact'/g)).toHaveLength(1);
    expect(result).not.toContain("raise");
  });

  test("throws when the insertion anchor is missing", () => {
    expect(() => applyViroPodfile("platform :ios\n", base)).toThrow(/Unable to find/);
    expect(() => insertLinesHelper("x", "missing", "a\nb")).toThrow(/Unable to find/);
  });

  test("the dangerous mod awaits file access and is repeatable", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "viro-podfile-"));
    try {
      const config: any = withViroIos(appConfig(), undefined);
      const run = () =>
        config.mods.ios.dangerous({
          ...config,
          modResults: {},
          modRequest: modRequest("ios", "dangerous", dir),
        });
      await expect(run()).rejects.toThrow(/ENOENT/);
      fs.writeFileSync(path.join(dir, "Podfile"), podfile);
      await run();
      const once = fs.readFileSync(path.join(dir, "Podfile"), "utf-8");
      await run();
      expect(fs.readFileSync(path.join(dir, "Podfile"), "utf-8")).toBe(once);
      expect(once.match(/pod 'ViroReact'/g)).toHaveLength(1);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("plugin options", () => {
  test("props win over the config.plugins entry", () => {
    expect(resolveViroOptions(appConfig({ rvApiKey: "a" }), { rvApiKey: "b" }).rvApiKey).toBe("b");
  });

  test("falls back to config.plugins, and to empty options without any", () => {
    expect(resolveViroOptions(appConfig({ rvApiKey: "a" })).rvApiKey).toBe("a");
    expect(resolveViroOptions({ plugins: [[PLUGIN]] })).toEqual({});
    expect(resolveViroOptions({})).toEqual({});
  });

  test("withViroAndroid reads the props it is called with", async () => {
    const props = { rvApiKey: "from-props" };
    const config: any = withViroAndroid({ name: "app", slug: "app" } as any, props);
    const result = await runMod(config, "android", "manifest", baseManifest());
    const meta = result.manifest.application[0]["meta-data"].find(
      (m: any) => m.$["android:name"] === "com.reactvision.RVApiKey"
    );
    expect(meta.$["android:value"]).toBe("from-props");
  });
});
