import { describe, expect, test } from "@jest/globals";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  removeExcludedSimulatorArchitectures,
  withDefaultInfoPlist,
  withViroTelemetryInfoPlist,
} from "../plugins/withViroIos";
import { withViroAndroid } from "../plugins/withViroAndroid";
import {
  noInfoPlistDefinitionsAppConfigAfter,
  noInfoPlistDefinitionsAppConfigBefore,
  pluginConfigs,
} from "./noInfoPlistDefined";
import {
  infoPlistDefinedAppConfigAfter,
  infoPlistDefinedAppConfigBefore,
  infoPlistDefinedTestPluginConfigs,
} from "./infoPlistDefined";

describe("Android prebuilt AAR wrappers", () => {
  test.each(["react_viro", "viro_renderer"])(
    "%s keeps lint artifacts enabled for all device variants",
    (module) => {
      const gradle = readFileSync(resolve(__dirname, "../android", module, "build.gradle"), "utf8");
      expect(gradle).toContain("!it.name.endsWith('LocalLintAar')");
    }
  );
});

describe("withViro", () => {
  test("should correctly set InfoPlist config if no InfoPlist values are configured", () => {
    for (const configuration of pluginConfigs) {
      noInfoPlistDefinitionsAppConfigBefore.plugins = [configuration];
      noInfoPlistDefinitionsAppConfigAfter.plugins = [configuration];
      expect(
        withDefaultInfoPlist(
          noInfoPlistDefinitionsAppConfigBefore,
          undefined as any
        )
      ).toStrictEqual(noInfoPlistDefinitionsAppConfigAfter);
    }
  });

  test("should correctly set InfoPlist config if InfoPlist values are configured", () => {
    for (const scenario of infoPlistDefinedTestPluginConfigs) {
      infoPlistDefinedAppConfigBefore.ios.infoPlist = undefined;
      infoPlistDefinedAppConfigBefore.plugins = [scenario.config];
      infoPlistDefinedAppConfigAfter.plugins = [scenario.config];
      infoPlistDefinedAppConfigAfter.ios.infoPlist = scenario.afterInfoPlist;
      expect(
        withDefaultInfoPlist(infoPlistDefinedAppConfigBefore, undefined as any)
      ).toStrictEqual(infoPlistDefinedAppConfigAfter);
    }
  });

  // TODO: Testing that withViro updates files correctly (Podfile, Android files, etc.)
});

import {
  addSimulatorX86_64Exclusion,
  applyViroPodfile,
  removeSimulatorArm64Exclusion,
} from "../plugins/withViroIos";

const basePodfile = [
  "platform :ios, '15.1'",
  "",
  "target 'App' do",
  "  use_expo_modules!",
  "",
  "  post_install do |installer|",
  "    react_native_post_install(installer)",
  "  end",
  "end",
  "",
].join("\n");

describe("applyViroPodfile", () => {
  const options = { viroIosRoot: "../node_modules/@reactvision/react-viro/ios" };

  test("wraps every Viro pod in the VIRO_IOS_PODS skip guard", () => {
    const podfile = applyViroPodfile(basePodfile, options);
    const guardStart = podfile.indexOf("if ENV['VIRO_IOS_PODS'] != 'skip'");
    const guardEnd = podfile.indexOf("# @generated end react-viro-pods");
    expect(guardStart).toBeGreaterThan(-1);
    for (const pod of ["'ViroReact'", "'ViroReactExternalVideo'", "'ViroKit'"]) {
      const at = podfile.indexOf(`pod ${pod}`);
      expect(at).toBeGreaterThan(guardStart);
      expect(at).toBeLessThan(guardEnd);
    }
    expect(podfile.indexOf("post_install do |installer|")).toBeGreaterThan(guardEnd);
  });

  test("puts ARCore pods inside the guard too", () => {
    const podfile = applyViroPodfile(basePodfile, { ...options, includeARCore: true });
    const guardStart = podfile.indexOf("if ENV['VIRO_IOS_PODS'] != 'skip'");
    const guardEnd = podfile.indexOf("# @generated end react-viro-pods");
    const arcore = podfile.indexOf("pod 'ARCore/CloudAnchors'");
    expect(arcore).toBeGreaterThan(guardStart);
    expect(arcore).toBeLessThan(guardEnd);
  });

  test("is idempotent across repeated prebuilds", () => {
    for (const extra of [{}, { includeARCore: true }, { iosLinkage: "static" as const }]) {
      const once = applyViroPodfile(basePodfile, { ...options, ...extra });
      expect(applyViroPodfile(once, { ...options, ...extra })).toBe(once);
      expect(once.match(/pod 'ViroReact',/g)).toHaveLength(1);
    }
  });

  test("replaces pod lines written by older plugin versions, hand-edited or not", () => {
    const legacy = basePodfile.replace(
      "  post_install do |installer|",
      [
        "  # ViroReact with integrated New Architecture (Fabric) support",
        "  # Automatically includes Fabric components when RCT_NEW_ARCH_ENABLED=1",
        "  if ENV['HARLEM_VIRO'] != 'skip'",
        "    pod 'ViroReact', :path => '../old'",
        "    pod 'ViroKit', :path => '../old/dist/ViroRenderer/'",
        "  end",
        "",
        "  # Enforce New Architecture requirement",
        "  # ViroReact 2.43.1+ requires React Native New Architecture",
        "  if ENV['RCT_NEW_ARCH_ENABLED'] != '1'",
        '    raise "ViroReact requires New Architecture to be enabled. Please set RCT_NEW_ARCH_ENABLED=1 in ios/.xcode.env"',
        "  end",
        "  post_install do |installer|",
      ].join("\n")
    );
    const podfile = applyViroPodfile(legacy, options);
    expect(podfile).not.toContain("../old");
    expect(podfile).not.toContain("HARLEM_VIRO");
    expect(podfile.match(/pod 'ViroReact',/g)).toHaveLength(1);
    expect(podfile).toBe(applyViroPodfile(basePodfile, options));
  });

  test("fails loudly when the Podfile has no post_install block", () => {
    expect(() => applyViroPodfile("target 'App' do\nend\n", options)).toThrow(/post_install/);
  });
});

describe("removeSimulatorArm64Exclusion", () => {
  test("drops both spellings of the arm64 simulator exclusion and keeps other values", () => {
    const section: Record<string, any> = {
      a: { buildSettings: { PRODUCT_NAME: "App", '"EXCLUDED_ARCHS[sdk=iphonesimulator*]"': '"arm64"' } },
      b: { buildSettings: { PRODUCT_NAME: "App", "EXCLUDED_ARCHS[sdk=iphonesimulator*]": "arm64" } },
      c: { buildSettings: { "EXCLUDED_ARCHS[sdk=iphonesimulator*]": "i386" } },
      a_comment: "Debug",
    };
    const project = { pbxXCBuildConfigurationSection: () => section } as any;
    removeSimulatorArm64Exclusion(project);
    expect(section.a.buildSettings).toEqual({ PRODUCT_NAME: "App" });
    expect(section.b.buildSettings).toEqual({ PRODUCT_NAME: "App" });
    expect(section.c.buildSettings["EXCLUDED_ARCHS[sdk=iphonesimulator*]"]).toBe("i386");
  });
});

describe("addSimulatorX86_64Exclusion", () => {
  const KEY = '"EXCLUDED_ARCHS[sdk=iphonesimulator*]"';
  const BARE = "EXCLUDED_ARCHS[sdk=iphonesimulator*]";

  test("adds x86_64 to app target configurations and keeps the archs already listed", () => {
    const section: Record<string, any> = {
      none: { buildSettings: { PRODUCT_NAME: "App" } },
      tflite: { buildSettings: { PRODUCT_NAME: "App", [KEY]: '"i386"' } },
      bare: { buildSettings: { PRODUCT_NAME: "App", [BARE]: "i386" } },
      already: { buildSettings: { PRODUCT_NAME: "App", [KEY]: '"x86_64"' } },
      project: { buildSettings: { SDKROOT: "iphoneos" } },
      none_comment: "Debug",
    };
    addSimulatorX86_64Exclusion({ pbxXCBuildConfigurationSection: () => section } as any);
    expect(section.none.buildSettings[KEY]).toBe('"$(inherited) x86_64"');
    expect(section.tflite.buildSettings[KEY]).toBe('"$(inherited) i386 x86_64"');
    expect(section.bare.buildSettings).toEqual({ PRODUCT_NAME: "App", [KEY]: '"$(inherited) i386 x86_64"' });
    expect(section.already.buildSettings[KEY]).toBe('"$(inherited) x86_64"');
    expect(section.project.buildSettings).toEqual({ SDKROOT: "iphoneos" });
  });

  test("gives the same project when run twice", () => {
    const section: Record<string, any> = {
      a: { buildSettings: { PRODUCT_NAME: "App", [KEY]: '"i386"' } },
    };
    const project = { pbxXCBuildConfigurationSection: () => section } as any;
    addSimulatorX86_64Exclusion(project);
    addSimulatorX86_64Exclusion(project);
    expect(section.a.buildSettings[KEY]).toBe('"$(inherited) i386 x86_64"');
  });

  test("runs after the arm64 cleanup, so an old arm64 exclusion becomes x86_64", () => {
    const section: Record<string, any> = {
      a: { buildSettings: { PRODUCT_NAME: "App", [KEY]: '"arm64"' } },
    };
    const project = { pbxXCBuildConfigurationSection: () => section } as any;
    addSimulatorX86_64Exclusion(removeSimulatorArm64Exclusion(project));
    expect(section.a.buildSettings[KEY]).toBe('"$(inherited) x86_64"');
  });
});

describe("telemetry option", () => {
  const TELEMETRY_META = "com.reactvision.ViroTelemetryEnabled";

  function appConfig(telemetry?: boolean): any {
    return { name: "app", slug: "app", plugins: [["@reactvision/react-viro", { telemetry }]] };
  }

  function modRequest(platform: string, modName: string) {
    return { platform, modName, projectRoot: "/", platformProjectRoot: "/", introspect: false };
  }

  async function infoPlistAfter(telemetry: boolean | undefined, before: Record<string, unknown>) {
    const config: any = withViroTelemetryInfoPlist(appConfig(telemetry));
    const result = await config.mods.ios.infoPlist({
      ...config,
      modResults: { ...before },
      modRequest: modRequest("ios", "infoPlist"),
    });
    return result.modResults;
  }

  async function telemetryMetaAfter(telemetry: boolean | undefined, before: string[]) {
    const config: any = withViroAndroid(appConfig(telemetry), { telemetry });
    const manifest = {
      manifest: {
        $: {},
        "uses-permission": [],
        application: [
          {
            $: {},
            activity: [{ "intent-filter": [{ category: [] }] }],
            "meta-data": before.map((value) => ({
              $: { "android:name": TELEMETRY_META, "android:value": value },
            })),
          },
        ],
      },
    };
    const result = await config.mods.android.manifest({
      ...config,
      modResults: manifest,
      modRequest: modRequest("android", "manifest"),
    });
    return result.modResults.manifest.application[0]["meta-data"]
      .filter((meta: any) => meta.$["android:name"] === TELEMETRY_META)
      .map((meta: any) => meta.$["android:value"]);
  }

  test("false turns the ping off in Info.plist and the manifest", async () => {
    expect((await infoPlistAfter(false, {})).ViroTelemetryEnabled).toBe(false);
    expect(await telemetryMetaAfter(false, ["false"])).toEqual(["false"]);
  });

  test("true or omitted removes what an earlier prebuild wrote", async () => {
    for (const telemetry of [true, undefined]) {
      expect(await infoPlistAfter(telemetry, { ViroTelemetryEnabled: false })).not.toHaveProperty(
        "ViroTelemetryEnabled"
      );
      expect(await telemetryMetaAfter(telemetry, ["false"])).toEqual([]);
    }
  });
});

describe("simulator architectures", () => {
  const KEY = '"EXCLUDED_ARCHS[sdk=iphonesimulator*]"';

  function projectWith(settings: Record<string, string>[]): any {
    const section: Record<string, unknown> = {};
    settings.forEach((buildSettings, index) => {
      section[`ID${index}`] = { isa: "XCBuildConfiguration", buildSettings };
      section[`ID${index}_comment`] = "Debug";
    });
    return { pbxXCBuildConfigurationSection: () => section };
  }

  test("removes the arm64 exclusion earlier versions wrote, and keeps any other value", () => {
    const project = projectWith([
      { PRODUCT_NAME: "app", [KEY]: '"arm64"' },
      { PRODUCT_NAME: "app", [KEY]: "arm64" },
      { PRODUCT_NAME: "app", [KEY]: '"x86_64"' },
      { PRODUCT_NAME: "app" },
    ]);
    const section = removeExcludedSimulatorArchitectures(project).pbxXCBuildConfigurationSection();
    expect(section.ID0.buildSettings).not.toHaveProperty(KEY);
    expect(section.ID1.buildSettings).not.toHaveProperty(KEY);
    expect(section.ID2.buildSettings[KEY]).toBe('"x86_64"');
    expect(section.ID3.buildSettings).toEqual({ PRODUCT_NAME: "app" });
  });
});

describe("Quest permissions", () => {
  async function permissionsAfter(xRMode: string[]) {
    const props = { android: { xRMode } };
    const config: any = withViroAndroid(
      { name: "app", slug: "app", plugins: [["@reactvision/react-viro", props]] } as any,
      props as any
    );
    const result = await config.mods.android.manifest({
      ...config,
      modResults: {
        manifest: {
          $: {},
          "uses-permission": [],
          application: [{ $: {}, activity: [{ "intent-filter": [{ category: [] }] }] }],
        },
      },
      modRequest: {
        platform: "android",
        modName: "manifest",
        projectRoot: "/",
        platformProjectRoot: "/",
        introspect: false,
      },
    });
    return result.modResults.manifest["uses-permission"].map((p: any) => p.$);
  }

  test("a Quest build declares both hand tracking names and removes WRITE_EXTERNAL_STORAGE", async () => {
    const permissions = await permissionsAfter(["AR", "QUEST"]);
    expect(permissions).toContainEqual({ "android:name": "com.oculus.permission.HAND_TRACKING" });
    expect(permissions).toContainEqual({ "android:name": "horizonos.permission.HAND_TRACKING" });
    expect(permissions).toContainEqual({
      "android:name": "android.permission.WRITE_EXTERNAL_STORAGE",
      "tools:node": "remove",
    });
  });

  test("a phone build leaves WRITE_EXTERNAL_STORAGE alone", async () => {
    const names = (await permissionsAfter(["AR"])).map((p: any) => p["android:name"]);
    expect(names).not.toContain("android.permission.WRITE_EXTERNAL_STORAGE");
  });
});
