import {
  AndroidConfig,
  ConfigPlugin,
  ExportedConfigWithProps,
  withAndroidManifest,
  withAppBuildGradle,
  withDangerousMod,
  withFinalizedMod,
  withGradleProperties,
  withProjectBuildGradle,
  withSettingsGradle,
} from "@expo/config-plugins";
import type { ExpoConfig } from "@expo/config-types";
import fs from "fs";
import path from "path";
import { removeGeneratedBlock, wrapGeneratedBlock } from "./util/generatedBlock";
import { insertLinesHelper } from "./util/insertLinesHelper";
import { resolveViroOptions } from "./util/viroPluginOptions";
import {
  assertOneLauncherTileOnDisk,
  removeMainActionFromActivity,
  VR_ACTIVITY_ACTION,
  VR_ACTIVITY_NAME,
} from "./util/launcherTiles";
import { addQuestRenderModelEntries } from "./util/questRenderModel";
import {
  META_SPATIAL_LAYOUT_FLAVOR_WARNING,
  removeMetaSpatialLayoutFromFlavoredApp,
  renderMetaSpatialLayoutDependencies,
} from "./util/metaSpatialLayoutGradle";
import {
  disabledQuestEntryNames,
  isMetaOnlyName,
  syncQuestFlavorManifest,
} from "./util/questFlavorManifest";
import {
  OPENXR_RENDER_QUALITY_META_NAMES,
  resolveOpenXRRenderQualityMetaData,
} from "./util/openxrRenderQuality";
import { ViroConfigurationOptions, XrMode } from "./withViro";
import { assertMetaVrGlassesXrMode, resolveMetaDefaultDeviceTargets } from "./metaTargeting";

const XR_MODES: readonly string[] = ["AR", "GVR", "OVR_MOBILE", "QUEST", "PICO", "ANDROID_XR"];

/**
 * The selected Android xRModes, deduplicated. ANDROID_XR selects the Google
 * runtime's launch contract and the `androidxr` renderer flavor, so it must
 * be the only mode in its build.
 */
export const resolveXrModes = (options: ViroConfigurationOptions): string[] => {
  const xrMode = options.android?.xRMode as XrMode | XrMode[] | undefined;
  const modes = Array.isArray(xrMode)
    ? xrMode.filter((mode) => XR_MODES.includes(mode))
    : typeof xrMode === "string" && XR_MODES.includes(xrMode)
      ? [xrMode]
      : ["AR", "GVR"];
  if (modes.includes("ANDROID_XR") && modes.some((mode) => mode !== "ANDROID_XR")) {
    throw new Error(
      "[Viro] ANDROID_XR requires its own Android build; do not combine it with other xRMode values."
    );
  }
  return [...new Set(modes)];
};

/**
 * Only the AR mode runs on ARCore. A build without it (GVR, OVR_MOBILE, QUEST
 * or PICO without AR) leaves out the ARCore AAR, which also keeps ARCore's
 * manifest entries out of the app. iOS does the same with its ARCore pods.
 *
 * gvr_common stays in every build: the renderer links libgvr, and audio on
 * Quest runs on GVR audio.
 */
export const xrModesUseARCore = (xrModes: string[]): boolean => xrModes.includes("AR");

const withBranchAndroid: ConfigPlugin<ViroConfigurationOptions> = (config, props) => {
  const viroPluginConfig = resolveXrModes(resolveViroOptions(config, props));
  // Directly edit MainApplication.java
  return withDangerousMod(config, [
    "android",
    async (config) => {
      let mainApplicationPath = "";
      let isJava: boolean;
      const mainApplicationPrefix = path.join(
        config.modRequest.platformProjectRoot,
        "app",
        "src",
        "main",
        "java",
        ...(config?.android?.package?.split?.(".") || [])
      );
      const mainApplicationPathJava = path.join(
        mainApplicationPrefix,
        "MainApplication.java"
      );
      const mainApplicationPathKotlin = path.join(
        mainApplicationPrefix,
        "MainApplication.kt"
      );
      if (fs.existsSync(mainApplicationPathJava)) {
        isJava = true;
        mainApplicationPath = mainApplicationPathJava;
      } else if (fs.existsSync(mainApplicationPathKotlin)) {
        isJava = false;
        mainApplicationPath = mainApplicationPathKotlin;
      } else {
        throw new Error(
          "MainApplication.kt or MainApplication.java file not found."
        );
      }

      const packageName = config?.android?.package;
      let data = await fs.promises.readFile(mainApplicationPath, "utf-8");
      if (isJava) {
        data = insertLinesHelper(
          "import com.viromedia.bridge.ReactViroPackage;",
          `package ${packageName};`,
          data
        );
      } else {
        // Handle Backticks in package names for Kotlin
        const packageMatch = data.match(/package\s+[\w.`]+/);
        if (!packageMatch) {
          throw new Error(
            "Package declaration not found in MainApplication.kt"
          );
        }
        data = insertLinesHelper(
          "import com.viromedia.bridge.ReactViroPackage",
          packageMatch[0],
          data
        );
      }

      // A prebuild over an existing android/ keeps the packages an earlier
      // xRMode registered. Remove every Viro package line and write the
      // selected set again, or a QUEST to ANDROID_XR switch registers both
      // platforms in one APK.
      data = data
        .split("\n")
        .filter(
          (line) =>
            !/^\s*(?:packages\.)?add\((?:new )?ReactViroPackage\(ReactViroPackage\.ViroPlatform\.\w+\)\);?\s*$/.test(
              line
            )
        )
        .join("\n");

      let target = "";
      for (const viroConfig of viroPluginConfig) {
        if (isJava) {
          target =
            target +
            `      packages.add(new ReactViroPackage(ReactViroPackage.ViroPlatform.${viroConfig}));\n`;
        } else {
          // Use proper Kotlin syntax for newer formats
          target =
            target +
            `            add(ReactViroPackage(ReactViroPackage.ViroPlatform.${viroConfig}))\n`;
        }
      }

      if (isJava) {
        data = insertLinesHelper(
          target,
          "List<ReactPackage> packages = new PackageList(this).getPackages();",
          data
        );
      } else {
        // Handle various MainApplication.kt formats
        if (data.includes("// packages.add(new MyReactNativePackage());")) {
          data = insertLinesHelper(
            target,
            "// packages.add(new MyReactNativePackage());",
            data
          );
        } else if (data.includes("// add(MyReactNativePackage())")) {
          data = insertLinesHelper(
            target,
            "// add(MyReactNativePackage())",
            data
          );
        } else if (data.includes("// packages.add(MyReactNativePackage())")) {
          // Handle newer Expo format: // packages.add(MyReactNativePackage())
          data = insertLinesHelper(
            target,
            "// packages.add(MyReactNativePackage())",
            data
          );
        } else if (
          data.includes("val packages = PackageList(this).packages")
        ) {
          // Handle newer format where packages is declared as val
          data = insertLinesHelper(
            target,
            "val packages = PackageList(this).packages",
            data
          );
        } else {
          throw new Error(
            "Unable to insert Android packages into package list. Please create a new issue on GitHub and reference this message! " +
              "Expected to find one of: '// packages.add(new MyReactNativePackage());', '// add(MyReactNativePackage())', " +
              "'// packages.add(MyReactNativePackage())', or 'val packages = PackageList(this).packages'"
          );
        }
      }

      await fs.promises.writeFile(mainApplicationPath, data, "utf-8");
      return config;
    },
  ]);
};

/**
 * The renderer and bridge AARs declare minSdk 24. Raises a lower literal
 * `minSdkVersion` in the root build.gradle to 24 and leaves a higher one (a
 * Quest or Android XR app) alone. Expo SDK 58 sets minSdk through
 * expo-root-project instead, so its template has no line to change.
 */
export const VIRO_MIN_SDK = 24;

export function applyViroProjectBuildGradle(contents: string): string {
  return contents.replace(
    /(minSdkVersion\s*=\s*)(\d+)/,
    (match, prefix: string, value: string) =>
      Number(value) < VIRO_MIN_SDK ? `${prefix}${VIRO_MIN_SDK}` : match
  );
}

const withViroProjectBuildGradle = (config: ExpoConfig) =>
  withProjectBuildGradle(config, async (newConfig) => {
    newConfig.modResults.contents = applyViroProjectBuildGradle(newConfig.modResults.contents);
    return newConfig;
  });

function assertDirectAppDependency(projectRoot: string, packageName: string): void {
  const packageJsonPath = path.join(projectRoot, "package.json");
  let appPackage: any;
  try {
    appPackage = JSON.parse(fs.readFileSync(packageJsonPath, "utf8"));
  } catch {
    throw new Error(
      `[Viro] metaSpatialLayout requires a readable app package.json at ${packageJsonPath}.`
    );
  }
  const sections = [
    appPackage.dependencies,
    appPackage.optionalDependencies,
    appPackage.devDependencies,
  ];
  if (!sections.some((section) => section?.[packageName])) {
    throw new Error(
      `[Viro] metaSpatialLayout requires ${packageName} as a direct app dependency. ` +
        "Install both @metavr/layout-compat and @metavr/layout-window-compat before expo prebuild."
    );
  }
}

const VIRO_DEPENDENCIES_TAG = "viro-dependencies";

// Written before the begin/end markers existed. Removed so a prebuild over an
// older android/ directory does not end up with a second copy.
const LEGACY_DEPENDENCIES_BLOCK =
  /\n[ \t]*\/\/ =+\n[ \t]*\/\/ ViroReact New Architecture \(Fabric\) Dependencies[\s\S]*?\n[ \t]*\/\/ =+/g;

/**
 * Returns app/build.gradle with one marked block of Viro dependencies after
 * the React Native dependency line, replacing the block an earlier prebuild
 * wrote. `extraDependencies` goes inside the block (the metaSpatialLayout
 * lines). Applying it twice gives the same file.
 */
export function applyViroAppBuildGradle(
  contents: string,
  includeARCore = true,
  extraDependencies = ""
): string {
  // ViroReact New Architecture (Fabric) Dependencies
  const viroNewArchDependencies =
    "\n" +
    wrapGeneratedBlock(
      VIRO_DEPENDENCIES_TAG,
      `    // ViroReact New Architecture (Fabric) Dependencies
    // https://viro-community.readme.io/docs/installation-instructions
    implementation project(':gvr_common')${includeARCore ? "\n    implementation project(':arcore_client')" : ""}
    implementation project(path: ':react_viro')
    implementation project(path: ':viro_renderer')
    // GVR's sdk-common classes are generated protobuf-nano messages.
    implementation 'com.google.protobuf.nano:protobuf-javanano:3.1.0'${
      includeARCore
        ? "\n    // ARCore's Geospatial API reads the device location through this.\n    implementation 'com.google.android.gms:play-services-location:21.4.0'"
        : ""
    }${extraDependencies}`,
      "//",
      "    "
    );

  contents = removeGeneratedBlock(contents, VIRO_DEPENDENCIES_TAG, "//").replace(
    LEGACY_DEPENDENCIES_BLOCK,
    ""
  );

  // Add Viro dependencies for legacy architecture (fallback)
  contents = contents.replace(
    /implementation "com.facebook.react:react-native:\+"  \/\/ From node_modules/,
    `implementation "com.facebook.react:react-native:+"  // From node_modules${viroNewArchDependencies}`
  );

  // Add Viro dependencies for new architecture (primary). Code after the
  // anchor on the same line (`dependencies { implementation(...) }`) moves
  // below the end marker; left in place it would sit inside that comment.
  contents = contents.replace(
    /implementation\("com.facebook.react:react-android"\)([^\n]*)/,
    (_match, tail: string) =>
      `implementation("com.facebook.react:react-android")${viroNewArchDependencies}` +
      (tail.trim() ? `\n${tail}` : tail)
  );
  return contents;
}

/**
 * :react_viro and :viro_renderer declare a "device" flavor dimension (mobile,
 * pico, quest, androidxr). An app without that dimension cannot pick a variant, so this
 * defaults it from xRMode. An app that defines its own device flavors, or
 * already has the line, is left alone.
 */
export function applyViroDeviceDimension(contents: string, xrModes: string[]): string {
  if (
    contents.includes("missingDimensionStrategy 'device'") ||
    /flavorDimensions[^\n]*"device"/.test(contents)
  ) {
    return contents;
  }
  const device = xrModes.includes("ANDROID_XR")
    ? "androidxr"
    : xrModes.includes("QUEST")
      ? "quest"
      : xrModes.includes("PICO")
        ? "pico"
        : "mobile";
  return contents.replace(
    /defaultConfig\s*\{/,
    (match) => `${match}\n        missingDimensionStrategy 'device', '${device}'`
  );
}

const withViroAppBuildGradle = (
  config: ExpoConfig,
  props?: ViroConfigurationOptions
) =>
  withAppBuildGradle(config, async (config) => {
    const options = resolveViroOptions(config, props);
    const xrModes = resolveXrModes(options);
    let metaSpatialDependencies = "";
    if (options.android?.metaSpatialLayout) {
      if (!xrModes.includes("QUEST")) {
        throw new Error(
          '[Viro] android.metaSpatialLayout requires android.xRMode to include "QUEST".'
        );
      }
      assertDirectAppDependency(config.modRequest.projectRoot, "@metavr/layout-compat");
      assertDirectAppDependency(config.modRequest.projectRoot, "@metavr/layout-window-compat");
      const bomVersion =
        options.android.metaSpatialLayoutBomVersion ?? "1.2026.1.0";
      metaSpatialDependencies = renderMetaSpatialLayoutDependencies(bomVersion);
    }

    config.modResults.contents = applyViroDeviceDimension(
      applyViroAppBuildGradle(
        config.modResults.contents,
        xrModesUseARCore(xrModes),
        metaSpatialDependencies
      ),
      xrModes
    );
    return config;
  });

/**
 * Resolve the on-disk `@reactvision/react-viro/android` directory as a path
 * relative to the Android project root (where `settings.gradle` lives).
 *
 * Hardcoding `../node_modules/...` assumes react-viro is installed in the app's
 * own `node_modules`. That is false under pnpm/yarn workspaces (and npm
 * workspaces), where the package is hoisted to the monorepo root or nested
 * under `.pnpm`, so Gradle fails with "Configuring project ':gvr_common'
 * without an existing directory is not allowed". Resolving via Node follows
 * symlinks/hoisting and works in both flat and workspace layouts.
 */
export function resolveViroAndroidRelativePath(projectRoot: string, androidRoot: string): string {
  const fallback = "../node_modules/@reactvision/react-viro/android";
  try {
    const pkgJson = require.resolve("@reactvision/react-viro/package.json", {
      paths: [projectRoot],
    });
    const viroAndroidDir = path.join(path.dirname(pkgJson), "android");
    // Gradle resolves relative File(...) against the settings.gradle dir (androidRoot).
    // Always emit POSIX separators — Gradle accepts them on every platform.
    return path.relative(androidRoot, viroAndroidDir).split(path.sep).join("/");
  } catch {
    return fallback;
  }
}

const VIRO_SETTINGS_TAG = "viro-settings";

// Appended before the begin/end markers existed.
const LEGACY_SETTINGS_BLOCK =
  /\n?include ':react_viro', ':arcore_client', ':gvr_common', ':viro_renderer'\n(?:project\(':(?:arcore_client|gvr_common|viro_renderer|react_viro)'\)\.projectDir = [^\n]*\n?)+[ \t]*/g;

/**
 * Returns settings.gradle with one marked block that includes the Viro
 * modules, replacing the block an earlier prebuild wrote. `:arcore_client`
 * is included only when `includeARCore` is set. Applying it twice gives the
 * same file.
 */
export function applyViroSettingsGradle(
  contents: string,
  viroAndroidRoot: string,
  includeARCore = true
): string {
  contents = removeGeneratedBlock(contents, VIRO_SETTINGS_TAG, "//")
    .replace(LEGACY_SETTINGS_BLOCK, "")
    .trimEnd();
  return (
    contents +
    "\n\n" +
    wrapGeneratedBlock(
      VIRO_SETTINGS_TAG,
      `${
        includeARCore
          ? "include ':react_viro', ':arcore_client', ':gvr_common', ':viro_renderer'"
          : "include ':react_viro', ':gvr_common', ':viro_renderer'"
      }${
        includeARCore
          ? `\nproject(':arcore_client').projectDir = new File('${viroAndroidRoot}/arcore_client')`
          : ""
      }
project(':gvr_common').projectDir = new File('${viroAndroidRoot}/gvr_common')
project(':viro_renderer').projectDir = new File('${viroAndroidRoot}/viro_renderer')
project(':react_viro').projectDir = new File('${viroAndroidRoot}/react_viro')`,
      "//"
    ) +
    "\n"
  );
}

const withViroSettingsGradle = (config: ExpoConfig, props?: ViroConfigurationOptions) =>
  withSettingsGradle(config, async (config) => {
    const includeARCore = xrModesUseARCore(resolveXrModes(resolveViroOptions(config, props)));
    const viroAndroidRoot = resolveViroAndroidRelativePath(
      config.modRequest.projectRoot,
      config.modRequest.platformProjectRoot
    );
    config.modResults.contents = applyViroSettingsGradle(
      config.modResults.contents,
      viroAndroidRoot,
      includeARCore
    );
    return config;
  });

const manifestEntryKey = (item: any): string | undefined =>
  item?.$?.["android:name"] ??
  (item?.$?.["android:glEsVersion"] ? "glEsVersion" : undefined);

// Replaces the entry with the same name, or appends it, so a second prebuild keeps
// entries other plugins and app.json added and picks up changed values.
const upsertByName = (list: any[], item: any) => {
  const key = manifestEntryKey(item);
  const index = list.findIndex((existing) => manifestEntryKey(existing) === key);
  if (index === -1) list.push(item);
  else list[index] = item;
};

/**
 * uses-feature entries the manifest mod writes only for Quest builds. A
 * prebuild without QUEST removes them, so an android/ left by an earlier
 * Quest prebuild does not keep them. android.hardware.vr.headtracking is
 * kept when PICO is a mode, since PICO builds declare it as well.
 */
const questFeatureNames = (xrModes: string[]) => [
  "oculus.software.handtracking",
  "com.oculus.feature.PASSTHROUGH",
  "oculus.software.eye_tracking",
  "com.oculus.feature.RENDER_MODEL",
  ...(xrModes.includes("PICO") ? [] : ["android.hardware.vr.headtracking"]),
];

const withViroManifest = (config: ExpoConfig, props?: ViroConfigurationOptions) =>
  withAndroidManifest(
    config,
    async (newConfig: ExportedConfigWithProps<any>) => {
      // TODO(pico): PICO manifest block + activity registration — see docs/pico, gated on device facts
      const contents = newConfig.modResults;
      contents.manifest.$["xmlns:tools"] = "http://schemas.android.com/tools";
      if (!contents.manifest["uses-permission"]) contents.manifest["uses-permission"] = [];

      // Initialize meta-data array if it doesn't exist
      if (!contents?.manifest?.application?.[0]["meta-data"]) {
        contents.manifest.application[0]["meta-data"] = [];
      }

      // Each meta-data entry is replaced by name, so a second prebuild does not
      // duplicate it and a changed value does not leave the old one behind.
      const metaApplication = contents.manifest.application[0];
      const setMetaData = (name: string, value: string) => {
        AndroidConfig.Manifest.addMetaDataItemToMainApplication(metaApplication, name, value);
      };

      const pluginOptions = resolveViroOptions(config, props);

      // The XR modes come from the options: withBranchAndroid's
      // withDangerousMod runs after the manifest mods.
      const activeXrModes = resolveXrModes(pluginOptions);

      // ARCore is declared only when AR is a mode. Quest/PICO ship their own AR
      // runtimes via OpenXR, and declaring ARCore there makes the SDK launch
      // the Google Play Services for AR install activity at runtime even
      // though value="optional".
      const usesArcore = xrModesUseARCore(activeXrModes);
      if (usesArcore) {
        setMetaData("com.google.ar.core", "optional");
      } else {
        // Left by an earlier prebuild that had the AR mode.
        AndroidConfig.Manifest.removeMetaDataItemFromMainApplication(
          metaApplication,
          "com.google.ar.core"
        );
      }

      const questBuild = activeXrModes.includes("QUEST");
      const androidXrBuild = activeXrModes.includes("ANDROID_XR");
      const questFeatures = pluginOptions.android?.questFeatures;
      const questPassthroughCamera = questFeatures?.passthroughCamera !== false;

      // Resolve unified provider prop; old geospatialAnchorProvider overrides for backward compat.
      // Default to "reactvision" only when rvApiKey is present (implies RV intent) but provider
      // is not explicitly set — avoids injecting location permissions for apps with no credentials.
      const legacyOpts = pluginOptions as { geospatialAnchorProvider?: string };
      const geospatialAnchorProvider = legacyOpts.geospatialAnchorProvider
        ?? pluginOptions.provider
        ?? (pluginOptions.rvApiKey ? "reactvision" : undefined);

      // Add Google Cloud API key for ARCore Cloud Anchors and Geospatial API if configured
      if (pluginOptions.googleCloudApiKey) {
        setMetaData("com.google.android.ar.API_KEY", pluginOptions.googleCloudApiKey);
      }
      if (pluginOptions.rvApiKey) {
        setMetaData("com.reactvision.RVApiKey", pluginOptions.rvApiKey);
      }
      if (pluginOptions.rvProjectId) {
        setMetaData("com.reactvision.RVProjectId", pluginOptions.rvProjectId);
      }
      if (pluginOptions.rvEndpoint) {
        setMetaData("com.reactvision.RVEndpoint", pluginOptions.rvEndpoint);
      }

      // Add location permissions when geospatial provider is active. A Quest
      // has no GPS, so a Quest build (headset-only, see android.hardware.vr.headtracking
      // below) would declare location it can never use.
      if (
        (geospatialAnchorProvider === "arcore" || geospatialAnchorProvider === "reactvision") &&
        !questBuild
      ) {
        const existingPermissions: string[] = (contents.manifest["uses-permission"] || [])
          .map((p: any) => p.$?.["android:name"]);
        if (!existingPermissions.includes("android.permission.ACCESS_FINE_LOCATION")) {
          contents.manifest["uses-permission"].push({
            $: { "android:name": "android.permission.ACCESS_FINE_LOCATION" },
          });
        }
        if (!existingPermissions.includes("android.permission.ACCESS_COARSE_LOCATION")) {
          contents.manifest["uses-permission"].push({
            $: { "android:name": "android.permission.ACCESS_COARSE_LOCATION" },
          });
        }
      }

      // Removed before it is written, or a later `telemetry: true` would leave "false" behind.
      const telemetry = pluginOptions.telemetry;
      const application = contents.manifest.application[0];
      application["meta-data"] = (application["meta-data"] as any[]).filter(
        (meta) => meta.$?.["android:name"] !== "com.reactvision.ViroTelemetryEnabled"
      );
      if (telemetry === false) {
        application["meta-data"].push({
          $: {
            "android:name": "com.reactvision.ViroTelemetryEnabled",
            "android:value": "false",
          },
        });
      }

      if (
        activeXrModes.includes("GVR") ||
        activeXrModes.includes("OVR_MOBILE")
      ) {
        const launcherCategories =
          contents?.manifest?.application?.[0]?.activity[0]["intent-filter"][0];
        if (!launcherCategories.category) launcherCategories.category = [];
        for (const name of [
          "com.google.intent.category.CARDBOARD",
          "com.google.intent.category.DAYDREAM",
        ]) {
          const present = launcherCategories.category.some(
            (item: any) => item.$?.["android:name"] === name
          );
          if (!present) launcherCategories.category.push({ $: { "android:name": name } });
        }
      }

      // android.permission.SYSTEM_ALERT_WINDOW is merged in from React Native's
      // debug manifest and is rejected by the Meta Quest Store.
      contents.manifest["uses-permission"] = contents.manifest["uses-permission"].filter(
        (p: any) => p.$?.["android:name"] !== "android.permission.SYSTEM_ALERT_WINDOW"
      );

      // Added to the app's <queries>, not replacing it: the template's https
      // intent there is what lets Linking.canOpenURL see a browser, and other
      // platform plugins (notably @expo-pico/core's OpenXR broker query) add
      // entries of their own, so the result must not depend on plugin order.
      // Without AR, only the com.google.ar.core package entry is removed.
      const isArCorePackage = (pkg: any) => pkg.$?.["android:name"] === "com.google.ar.core";
      if (usesArcore) {
        if (!contents.manifest.queries) contents.manifest.queries = [{}];
        const hasArCoreQuery = contents.manifest.queries.some((query: any) =>
          query.package?.some(isArCorePackage)
        );
        if (!hasArCoreQuery) {
          const queries = contents.manifest.queries[0];
          if (!queries.package) queries.package = [];
          queries.package.push({ $: { "android:name": "com.google.ar.core" } });
        }
      } else if (contents.manifest.queries) {
        for (const query of contents.manifest.queries) {
          if (!query.package) continue;
          query.package = query.package.filter((pkg: any) => !isArCorePackage(pkg));
          if (query.package.length === 0) delete query.package;
        }
      }

      // Other plugins and app.json may declare features too, so entries are
      // merged by name instead of replacing the list.
      const features: any[] = contents.manifest["uses-feature"] ?? [];
      contents.manifest["uses-feature"] = questBuild
        ? features
        : features.filter(
            (feature) => !questFeatureNames(activeXrModes).includes(feature.$?.["android:name"])
          );

      // On a Quest build the camera is only the passthrough Camera2 feed, and
      // not every Quest has one, so the feature is never required there.
      const hasCameraPermission = contents.manifest["uses-permission"].some(
        (p: any) => p.$?.["android:name"] === "android.permission.CAMERA"
      );
      // Android XR's basic scene needs no camera: passthrough is composited by
      // the runtime, and raw camera access is a separate opt-in.
      if (!hasCameraPermission && !androidXrBuild && (!questBuild || questPassthroughCamera)) {
        contents.manifest["uses-permission"].push({
          $: {
            "android:name": "android.permission.CAMERA",
          },
        });
      }
      upsertByName(contents.manifest["uses-feature"], {
        $: questBuild || androidXrBuild
          ? {
              "android:name": "android.hardware.camera",
              "android:required": "false",
              "tools:replace": "required",
            }
          : {
              "android:name": "android.hardware.camera",
            },
      });
      upsertByName(contents.manifest["uses-feature"], {
        $: {
          "android:name": "android.hardware.camera.autofocus",
          "android:required": "false",
          "tools:replace": "required",
        },
      });

      // The Quest Store validator only counts a *required* GLES/Vulkan
      // declaration; required=false is reported as "no graphics API". Every
      // Quest has GLES 3, so require it there and keep it optional on phones.
      upsertByName(contents.manifest["uses-feature"], {
        $: {
          "android:glEsVersion": "0x00030000",
          "android:required": questBuild || androidXrBuild ? "true" : "false",
          "tools:replace": "required",
        },
      });
      upsertByName(contents.manifest["uses-feature"], {
        $: {
          "android:name": "android.hardware.sensor.accelerometer",
          "android:required": "false",
          "tools:replace": "required",
        },
      });
      upsertByName(contents.manifest["uses-feature"], {
        $: {
          "android:name": "android.hardware.sensor.gyroscope",
          "android:required": "false",
          "tools:replace": "required",
        },
      });

      // Viro owns these Android XR entries: they are removed first so a later
      // prebuild for another mode over the same android/ drops them. The
      // bridge's library manifest keeps its required="false" declarations.
      contents.manifest["uses-feature"] = contents.manifest["uses-feature"].filter(
        (feature: any) => feature.$?.["android:name"] !== "android.software.xr.api.openxr"
      );
      if (application["uses-native-library"]) {
        application["uses-native-library"] = application["uses-native-library"].filter(
          (entry: any) => entry.$?.["android:name"] !== "libopenxr.google.so"
        );
        if (application["uses-native-library"].length === 0) delete application["uses-native-library"];
      }
      if (androidXrBuild) {
        contents.manifest["uses-feature"].push({
          $: { "android:name": "android.software.xr.api.openxr", "android:required": "true" },
        });
        application["uses-native-library"] = [
          ...(application["uses-native-library"] ?? []),
          { $: { "android:name": "libopenxr.google.so", "android:required": "false" } },
        ];
      }

      // Quest-specific features and permissions — after uses-feature is initialized
      if (questBuild) {
        upsertByName(contents.manifest["uses-feature"], {
          $: {
            "android:name": "android.hardware.vr.headtracking",
            // A combined ["AR", "QUEST"] APK must remain installable on phones.
            // Quest-only binaries can require head tracking for store targeting.
            "android:required": activeXrModes.includes("AR") ? "false" : "true",
            "android:version": "1",
          },
        });
        upsertByName(contents.manifest["uses-feature"], {
          $: {
            "android:name": "oculus.software.handtracking",
            "android:required": "false",
          },
        });
        // XR_FB_passthrough requires this uses-feature; without it the OpenXR
        // runtime silently strips the extension. required=false so apps that
        // only render fully-virtual scenes still install on Quest 2 etc.
        upsertByName(contents.manifest["uses-feature"], {
          $: {
            "android:name": "com.oculus.feature.PASSTHROUGH",
            "android:required": "false",
          },
        });
        // Required when com.oculus.permission.EYE_TRACKING is declared. The
        // viro_renderer AAR no longer declares either (virocore #109), so an
        // opt-out just leaves them out.
        const eyeTracking = questFeatures?.eyeTracking !== false;
        if (eyeTracking) {
          upsertByName(contents.manifest["uses-feature"], {
            $: { "android:name": "oculus.software.eye_tracking", "android:required": "false" },
          });
        }
        // Drop the opted-out entries, and the tools:node="remove" markers
        // older versions wrote for eye tracking, so a second prebuild without
        // --clean follows the current options.
        const disabledNames = disabledQuestEntryNames(questFeatures);
        const keepEntry = (p: any) =>
          !disabledNames.includes(p.$?.["android:name"]) &&
          !(isMetaOnlyName(p.$?.["android:name"]) && p.$?.["tools:node"] === "remove");
        contents.manifest["uses-permission"] = contents.manifest["uses-permission"].filter(keepEntry);
        contents.manifest["uses-feature"] = contents.manifest["uses-feature"].filter(keepEntry);
        const existingPermissions: string[] = (contents.manifest["uses-permission"] || [])
          .map((p: any) => p.$?.["android:name"]);
        // Both names: the Horizon Store's upload check refuses an APK that
        // declares oculus.software.handtracking without the old name, and Horizon
        // OS asks for the new one. Its runtime treats the two as one permission,
        // and logs the old name as deprecated whichever is declared.
        for (const name of [
          "com.oculus.permission.HAND_TRACKING",
          "horizonos.permission.HAND_TRACKING",
        ]) {
          if (!existingPermissions.includes(name)) {
            contents.manifest["uses-permission"].push({ $: { "android:name": name } });
          }
        }
        if (eyeTracking && !existingPermissions.includes("com.oculus.permission.EYE_TRACKING")) {
          contents.manifest["uses-permission"].push({
            $: eyeTracking
              ? { "android:name": "com.oculus.permission.EYE_TRACKING" }
              : { "android:name": "com.oculus.permission.EYE_TRACKING", "tools:node": "remove" },
          });
        }
        // The viro_renderer AAR declares NFC to detect a Cardboard viewer.
        if (!existingPermissions.includes("android.permission.NFC")) {
          contents.manifest["uses-permission"].push({
            $: { "android:name": "android.permission.NFC", "tools:node": "remove" },
          });
        }
        // Gives an app targeting API 30+ no storage access, and a Quest build's
        // minSdk is 32. Media libraries declare it anyway, and the store's
        // review asks for a reason for every declared permission.
        if (!existingPermissions.includes("android.permission.WRITE_EXTERNAL_STORAGE")) {
          contents.manifest["uses-permission"].push({
            $: { "android:name": "android.permission.WRITE_EXTERNAL_STORAGE", "tools:node": "remove" },
          });
        }
        // Spatial Data / Scene permissions — required for the Meta OpenXR runtime
        // to expose the scene & spatial-entity extensions (XR_FB_scene,
        // XR_FB_spatial_entity*, XR_FB_scene_capture). Without USE_ANCHOR_API the
        // runtime skips those extensions, so plane / anchor data is unavailable on
        // Quest. These are runtime permissions — also require a grant at runtime.
        const sceneAnchorPerms = [
          "horizonos.permission.USE_ANCHOR_API",  // gates XR_FB_scene / XR_FB_spatial_entity on current Horizon OS
          "com.oculus.permission.USE_SCENE",      // legacy Scene permission (older OS)
          // Meta Passthrough Camera API (Quest 3 / 3S, Horizon OS v74+): grants the
          // app the headset RGB cameras via Camera2, used by ViroObjectDetector to
          // run on-device object detection over passthrough. Runtime-granted.
          ...(questPassthroughCamera ? ["horizonos.permission.HEADSET_CAMERA"] : []),
          // Co-location (CL-H). Without this the Meta runtime does not merely
          // refuse the calls — it hides the extension from
          // xrEnumerateInstanceExtensionProperties entirely, logging
          // "skipping extension=XR_META_spatial_entity_group_sharing due to:
          // missing uses-permission string ...". So the app sees a headset that
          // does not support shared anchors, which is indistinguishable from an
          // older device. Found on a Quest 3; it is not visible from the code.
          ...(questFeatures?.colocation !== false
            ? ["horizonos.permission.IMPORT_EXPORT_IOT_MAP_DATA"]
            : []),
          // Hidden the same way without this: XR_META_boundary_visibility, which
          // the renderer uses to hide the boundary while passthrough is on.
          "com.oculus.permission.BOUNDARY_VISIBILITY",
        ];
        for (const perm of sceneAnchorPerms) {
          if (!existingPermissions.includes(perm)) {
            contents.manifest["uses-permission"].push({ $: { "android:name": perm } });
          }
        }
        // XR_FB_render_model controller GLBs. Not in the viro_renderer AAR
        // manifest, which would carry them into PICO builds.
        addQuestRenderModelEntries(contents.manifest, activeXrModes, questFeatures?.renderModel);
      }

      return newConfig;
    }
  );

// ── OpenXR VRActivity generation ───────────────────────────────────────────────

/**
 * Generate the shared immersive React host for Quest and Android XR. The
 * manifest selects the runtime's launch contract; the React root stays stable.
 *
 * VRActivity is a ReactActivity that mounts "VRQuestScene" — a root component
 * the app must register via AppRegistry. Running in a separate Activity with the
 * VR intent category causes Horizon OS to grant exclusive OpenXR display access.
 */
const withViroImmersiveActivity: ConfigPlugin<ViroConfigurationOptions> = (config, props) => {
  // The modes come from the options, not from state set while mods apply: that
  // would still hold the defaults here and the QUEST mods would be skipped.
  const options = resolveViroOptions(config, props);
  const xrModes = resolveXrModes(options);
  // Meta Horizon immersive mode still uses the historical QUEST enum because
  // it selects Viro's Android OpenXR + Horizon launch path. Meta VR Glasses run
  // the same OS/SDK family; do not add a fake device id to supportedDevices.
  assertMetaVrGlassesXrMode(xrModes, options.android);
  const androidXrBuild = xrModes.includes("ANDROID_XR");
  if (!xrModes.includes("QUEST") && !androidXrBuild) return config;

  // 1. Generate VRActivity.kt
  config = withDangerousMod(config, [
    "android",
    async (config) => {
      const packageName = config?.android?.package ?? "";
      const packagePath = packageName.split(".");
      const activityDir = path.join(
        config.modRequest.platformProjectRoot,
        "app", "src", "main", "java",
        ...packagePath
      );

      if (!fs.existsSync(activityDir)) {
        fs.mkdirSync(activityDir, { recursive: true });
      }

      const activityPath = path.join(activityDir, "VRActivity.kt");

      // Never regenerate an existing activity. Migrate only the old generated delegate.
      if (!fs.existsSync(activityPath)) {
        const kotlinContent = `package ${packageName}

import android.app.Activity
import android.app.Application
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultReactActivityDelegate
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.runtime.ReactHostImpl

/**
 * VRActivity — generated by @reactvision/react-viro Expo plugin.
 * Its manifest selects the platform's immersive OpenXR launch mode.
 * Mounts the "VRQuestScene" React root component on Quest and Android XR.
 * Launch via NativeModules.VRLauncher.launchVRScene().
 *
 * Lifecycle (requires React Native >= 0.83 / Expo >= 55):
 *   VRActivity and MainActivity share one ReactHostImpl singleton. On Quest,
 *   VRActivity launches into a separate task (FLAG_ACTIVITY_NEW_TASK), so
 *   MainActivity.onPause is dispatched *later* via ActivityManager IPC —
 *   often after VRActivity.onResume has already promoted the host to RESUMED
 *   with currentActivity = VRActivity. When that delayed onPause arrives,
 *   the standard delegate calls onHostPause(MainActivity); the identity-
 *   mismatch assertion is downgraded to a warning by
 *   skipActivityIdentityAssertionOnHostPause (set in VRLauncherModule before
 *   startActivity), but the rest of onHostPause runs unconditionally:
 *   devSupport is disabled and JavaTimerManager clears its TIMERS_EVENTS
 *   callback. Result: timers / requestAnimationFrame stop, Metro Fast Refresh
 *   dies.
 *
 *   We catch this by listening for that delayed MainActivity.onPause via
 *   Application.ActivityLifecycleCallbacks.onActivityPaused(other) and re-
 *   promoting the host on the main looper. A Handler.post inside our own
 *   onResume would fire too early (the ActivityManager hasn't queued
 *   MainActivity.onPause yet), which is why we hook the actual pause event.
 *
 *   On exit, VRActivity.onPause runs while currentActivity == this, so the
 *   identity assertion passes; MainActivity.onResume then re-promotes via
 *   its standard delegate. We do *not* re-promote on a self-pause — the
 *   onActivityPaused callback skips when other === this.
 *
 * Mutual exclusion with MainActivity:
 *   Quest will happily run MainActivity (panel) and VRActivity (immersive) at
 *   the same time if the user taps the app icon in the dock while VR is
 *   running. The same Application.ActivityLifecycleCallbacks finishes self
 *   when any other Activity in this app resumes — returning the user cleanly
 *   to the panel.
 *
 * Surface cleanup on destroy:
 *   When VRActivity is destroyed we unload its React surface (reactSurface.stop()
 *   in bridgeless arch) so its component tree — including all VRT* components
 *   — is unmounted. Without this, the React surface stayed alive in the shared
 *   ReactHost across VR re-entries, and on the second/third VR launch each
 *   stale surface remounted alongside the fresh one. The C++ scene-graph
 *   resolves a click hit to a single viewTag, but multiple VRTComponents
 *   claimed it across surfaces — most with a ReactContext bound to a
 *   destroyed VRActivity. Click events to the stale ReactContexts crashed in
 *   ComponentEventDelegate as IllegalArgumentException SoftExceptions and were
 *   silently dropped, so onClick took dozens of presses to register.
 *   We still no-op the *delegate* onDestroy() so MainActivity keeps its
 *   ReactHost; we only stop the surface explicitly.
 */
class VRActivity : ReactActivity() {

    private val mainHandler = Handler(Looper.getMainLooper())
    private var lifecycleCallbacks: Application.ActivityLifecycleCallbacks? = null

    // Set true on every VRActivity.onResume; consumed by the first
    // onActivityPaused(other) that follows. One-shot — defends against the
    // single MainActivity.onPause that the NEW_TASK ordering schedules late.
    // Without one-shot semantics, every subsequent foreign pause would re-fire
    // ReactHostImpl.onHostResume, which re-fires every LifecycleEventListener
    // and sends JS a spurious AppState "active".
    private var expectingForeignPause = false

    override fun getMainComponentName(): String = "VRQuestScene"

    override fun createReactActivityDelegate(): ReactActivityDelegate =
        object : DefaultReactActivityDelegate(this, mainComponentName) {
            // VRActivity destruction MUST NOT tear down the shared ReactHost.
            // MainActivity is still alive (and re-foreground after VR exit) and
            // depends on the same ReactContext. The standard delegate's
            // onDestroy forwards to ReactHostImpl.onHostDestroy(VR), which
            // fires LifecycleEventListener.onHostDestroy on every native module
            // — releasing native resources MainActivity still uses. The next
            // Cmd+R reload then runs the JS bundle re-init against a partially
            // destroyed native side and fails with
            //   [runtime not ready]: TypeError: Cannot read property
            //   'EventEmitter' of undefined
            // followed by AppRegistryBinding::stopSurface failed and the
            // surface never recovers. By no-op'ing onDestroy here, host
            // destruction is left to MainActivity's standard delegate (the real
            // last activity). The surface itself is stopped explicitly in
            // VRActivity.onDestroy() below.
            override fun onDestroy() {
                // intentionally no-op — see comment above
            }
        }

    override fun onResume() {
        super.onResume()  // delegate.onResume() -> reactHost.onHostResume(this)
        expectingForeignPause = true
    }

    // onPause not overridden: the default delegate forwards to
    // reactHost.onHostPause(this) while currentActivity matches us, which is
    // what we want.

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val callbacks = object : Application.ActivityLifecycleCallbacks {
            override fun onActivityResumed(other: Activity) {
                if (other !== this@VRActivity && !isFinishing && !isDestroyed) {
                    finish()
                }
            }
            override fun onActivityPaused(other: Activity) {
                if (other === this@VRActivity || isFinishing || isDestroyed) return
                if (!expectingForeignPause) return
                expectingForeignPause = false
                // MainActivity.onPause was dispatched after our onResume (the
                // NEW_TASK race). The standard delegate already called
                // onHostPause(MainActivity), demoting the host to PAUSED and
                // disabling devSupport / clearing JavaTimerManager's frame
                // callback. Re-promote so VR keeps timers + Fast Refresh.
                mainHandler.post {
                    if (isFinishing || isDestroyed) return@post
                    (reactHost as? ReactHostImpl)?.onHostResume(this@VRActivity)
                }
            }
            override fun onActivityCreated(a: Activity, b: Bundle?) {}
            override fun onActivityStarted(a: Activity) {}
            override fun onActivityStopped(a: Activity) {}
            override fun onActivitySaveInstanceState(a: Activity, b: Bundle) {}
            override fun onActivityDestroyed(a: Activity) {}
        }
        application.registerActivityLifecycleCallbacks(callbacks)
        lifecycleCallbacks = callbacks
    }

    override fun onDestroy() {
        // Stop the React surface attached to this VRActivity so its component
        // tree unmounts cleanly. In bridgeless arch this calls
        // reactSurface.stop() + reactSurface = null, leaving the shared
        // ReactHost intact for MainActivity. Without this the React tree from
        // each VR session piles up across re-entries and stale VRTComponents
        // intercept hit-tested viewTags with dead ReactContexts, breaking
        // onClick / onHover until you press dozens of times.
        //
        // Tell JS the immersive activity is gone before unloading the
        // surface. Horizon can finish VRActivity directly (Meta-button quit
        // confirm, OS reclaim) without exitVRScene() running, so this emit
        // is the only signal that clears VRQuestNavigatorBridge's vrActive
        // flag on that path — without it the AppState relaunch resurrects
        // VR on the next foreground edge and the user has to quit
        // repeatedly.
        try {
            reactHost?.currentReactContext
                ?.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                ?.emit("VRLauncher.vrDestroyed", null)
        } catch (t: Throwable) {
            android.util.Log.w("VRActivity", "emit VRLauncher.vrDestroyed failed", t)
        }
        try {
            reactDelegate?.unloadApp()
        } catch (t: Throwable) {
            android.util.Log.w("VRActivity", "reactDelegate.unloadApp() failed", t)
        }
        lifecycleCallbacks?.let { application.unregisterActivityLifecycleCallbacks(it) }
        lifecycleCallbacks = null
        mainHandler.removeCallbacksAndMessages(null)
        super.onDestroy()
    }
}
`;
        fs.writeFileSync(activityPath, kotlinContent, "utf-8");
      } else {
        // RN 0.89 removed fabricEnabled. Keep custom code and line endings
        // when the app upgrades without deleting its Android project.
        const original = fs.readFileSync(activityPath, "utf-8");
        const legacyDelegate = "DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)";
        if (original.includes("VRActivity — generated by @reactvision/react-viro Expo plugin.") &&
            original.includes(legacyDelegate)) {
          const migrated = original
            .replace(legacyDelegate, "DefaultReactActivityDelegate(this, mainComponentName)")
            .replace(/^import com\.facebook\.react\.defaults\.DefaultNewArchitectureEntryPoint\.fabricEnabled\r?\n/m, "");
          fs.writeFileSync(activityPath, migrated, "utf-8");
        }
      }

      return config;
    },
  ]);

  // 2. Quest Store packaging. Expo's template resolves targetSdk through
  // rootProject.ext from gradle.properties (`android.targetSdkVersion`), so a
  // rewrite of app/build.gradle never matched anything. Only ever lower it.
  // Quest hardware is arm64-only; the other ABIs roughly double the APK and the
  // store warns on 32-bit libraries. The store's upload check rejects a
  // minSdkVersion outside 29-34, and React Native's default is 24; only ever
  // raise it.
  if (androidXrBuild) {
    // The bundled renderer's OpenXR library is available for arm64. The
    // Android XR emulator cannot execute this OpenXR path.
    config = withGradleProperties(config, (config) => {
      AndroidConfig.BuildProperties.updateAndroidBuildProperty(
        config.modResults, "reactNativeArchitectures", "arm64-v8a"
      );
      return config;
    });
  } else {
    const questTargetSdk = options.android?.questTargetSdkVersion ?? 34;
    const questMinSdk = options.android?.questMinSdkVersion ?? 32;
    const questArm64Only = options.android?.questArm64Only ?? true;
    config = withGradleProperties(config, (config) => {
      const readSdk = (key: string) => {
        const item = config.modResults.find(
          (item) => item.type === "property" && item.key === key
        );
        return item?.type === "property" ? parseInt(item.value, 10) : NaN;
      };
      const currentSdk = readSdk("android.targetSdkVersion");
      if (Number.isNaN(currentSdk) || currentSdk > questTargetSdk) {
        AndroidConfig.BuildProperties.updateAndroidBuildProperty(
          config.modResults,
          "android.targetSdkVersion",
          String(questTargetSdk)
        );
      }
      const currentMinSdk = readSdk("android.minSdkVersion");
      if (Number.isNaN(currentMinSdk) || currentMinSdk < questMinSdk) {
        AndroidConfig.BuildProperties.updateAndroidBuildProperty(
          config.modResults,
          "android.minSdkVersion",
          String(questMinSdk)
        );
      }
      if (questArm64Only) {
        AndroidConfig.BuildProperties.updateAndroidBuildProperty(
          config.modResults,
          "reactNativeArchitectures",
          "arm64-v8a"
        );
      }
      return config;
    });
  }

  // 3. Add VRActivity to AndroidManifest
  config = withAndroidManifest(config, async (config) => {
    const app = config.modResults.manifest.application?.[0];
    if (!app) return config;

    if (!app.activity) app.activity = [];

    const alreadyAdded = app.activity.some(
      (a: any) => a.$?.["android:name"] === VR_ACTIVITY_NAME
    );

    if (!alreadyAdded) {
      (app.activity as any[]).push({
        $: {
          "android:name": VR_ACTIVITY_NAME,
          "android:screenOrientation": "landscape",
          "android:exported": "false",
          // Meta's recommended set: a change missing from it recreates the
          // activity, which tears down the running scene.
          "android:configChanges":
            "density|keyboard|keyboardHidden|navigation|orientation|screenLayout|screenSize|uiMode",
          "android:launchMode": "singleTask",
        },
        // Never android.intent.action.MAIN: Horizon OS and PICO OS list every
        // MAIN activity with a VR category as its own library tile, and
        // VRLauncher starts this activity with an explicit intent anyway.
        "intent-filter": [
          {
            action: [{ $: { "android:name": VR_ACTIVITY_ACTION } }],
            category: [
              {
                $: {
                  "android:name": androidXrBuild
                    ? "org.khronos.openxr.intent.category.IMMERSIVE_HMD"
                    : "com.oculus.intent.category.VR",
                },
              },
            ],
          },
        ],
        "meta-data": androidXrBuild ? [] : [
          {
            $: {
              "android:name": "com.oculus.vr.focusaware",
              "android:value": "true",
            },
          },
        ],
      });
    }
    // An android/ from an older plugin version still has MAIN here.
    const vrActivity = app.activity.find(
      (a: any) => a.$?.["android:name"] === VR_ACTIVITY_NAME
    );
    if (vrActivity) removeMainActionFromActivity(vrActivity as any);

    // The entry above is only written once, so an android/ prebuilt for the
    // other runtime keeps its launch declarations. Rewrite them for this mode.
    const immersiveActivity = vrActivity as any;
    const propertyName = "android.window.PROPERTY_XR_ACTIVITY_START_MODE";
    if (immersiveActivity) {
      const launchCategories = [
        "com.oculus.intent.category.VR",
        "org.khronos.openxr.intent.category.IMMERSIVE_HMD",
      ];
      for (const filter of immersiveActivity["intent-filter"] ?? []) {
        if (!filter.action?.some((a: any) => a.$?.["android:name"] === VR_ACTIVITY_ACTION)) continue;
        filter.category = [
          ...(filter.category ?? []).filter(
            (c: any) => !launchCategories.includes(c.$?.["android:name"])
          ),
          { $: { "android:name": launchCategories[androidXrBuild ? 1 : 0] } },
        ];
      }
      immersiveActivity["meta-data"] = (immersiveActivity["meta-data"] ?? []).filter(
        (entry: any) => entry.$?.["android:name"] !== "com.oculus.vr.focusaware"
      );
      if (!androidXrBuild) {
        immersiveActivity["meta-data"].push({
          $: { "android:name": "com.oculus.vr.focusaware", "android:value": "true" },
        });
      }
      immersiveActivity.property = (immersiveActivity.property ?? []).filter(
        (entry: any) => entry.$?.["android:name"] !== propertyName
      );
      if (immersiveActivity.property.length === 0) delete immersiveActivity.property;
    }

    if (androidXrBuild && immersiveActivity) {
      immersiveActivity.property = [
        ...(immersiveActivity.property ?? []),
        {
          $: {
            "android:name": propertyName,
            "android:value": "XR_ACTIVITY_START_MODE_FULL_SPACE_UNMANAGED",
          },
        },
      ];
      // An explicit secondary activity hosts Full Space. MainActivity keeps
      // the only launcher entry and remains an ordinary Android panel.
      return config;
    }

    // Quest store validator requires all activities to be landscape.
    // Only apply when targeting Quest (questAppId present); AR/phone apps use portrait.
    const questAppId = options.android?.questAppId;
    const mainActivity = app.activity?.[0];
    if (questAppId && mainActivity?.$ && mainActivity.$["android:name"] !== ".VRActivity") {
      mainActivity.$["android:screenOrientation"] = "landscape";
    }

    // The store's manifest rules require excludeFromRecents on the activity
    // that launches the app, and Horizon OS reads from each activity's intent
    // filter whether it renders in a panel (2D) or an immersive view (VR).
    const hasName = (items: any[] | undefined, name: string) =>
      items?.some((item: any) => item.$?.["android:name"] === name) ?? false;
    for (const activity of app.activity as any[]) {
      const launcherFilter = activity["intent-filter"]?.find(
        (filter: any) =>
          hasName(filter.action, "android.intent.action.MAIN") &&
          hasName(filter.category, "android.intent.category.LAUNCHER")
      );
      if (!launcherFilter) continue;
      activity.$["android:excludeFromRecents"] = "true";
      if (!hasName(launcherFilter.category, "com.oculus.intent.category.2D")) {
        launcherFilter.category.push({
          $: { "android:name": "com.oculus.intent.category.2D" },
        });
      }
    }

    // Inject com.oculus.app_id into <application> for Meta Quest App Name
    if (questAppId) {
      if (!app["meta-data"]) app["meta-data"] = [];
      const alreadyHasAppId = (app["meta-data"] as any[]).some(
        (m: any) => m.$?.["android:name"] === "com.oculus.app_id"
      );
      if (!alreadyHasAppId) {
        (app["meta-data"] as any[]).push({
          $: {
            "android:name": "com.oculus.app_id",
            "android:value": questAppId,
          },
        });
      }
    }

    // Without this the store assumes every headset, including the retired
    // Quest 1, and warns on upload.
    const supportedDevices =
      options.android?.questSupportedDevices ?? "quest2|questpro|quest3|quest3s";
    if (!app["meta-data"]) app["meta-data"] = [];
    const alreadyHasDevices = (app["meta-data"] as any[]).some(
      (m: any) => m.$?.["android:name"] === "com.oculus.supportedDevices"
    );
    if (!alreadyHasDevices) {
      (app["meta-data"] as any[]).push({
        $: {
          "android:name": "com.oculus.supportedDevices",
          "android:value": supportedDevices,
        },
      });
    }

    // Store delivery targeting is separate from compatibility-mode identity.
    // Meta VR Glasses do not currently have a public com.oculus.supportedDevices
    // identifier. Meta documents "quest3+" as including Quest 3 family,
    // Meta VR Glasses, and future devices.
    const metaDefaultDeviceTargets = resolveMetaDefaultDeviceTargets(options.android);
    if (metaDefaultDeviceTargets) {
      const alreadyHasDefaultTargets = (app["meta-data"] as any[]).some(
        (m: any) => m.$?.["android:name"] === "com.meta.store.defaultDeviceTargets"
      );
      if (!alreadyHasDefaultTargets) {
        (app["meta-data"] as any[]).push({
          $: {
            "android:name": "com.meta.store.defaultDeviceTargets",
            "android:value": metaDefaultDeviceTargets,
          },
        });
      }
    }

    const manifest = config.modResults.manifest as any;
    // Required by the store's manifest check, to allow installs to an SD card.
    if (!manifest.$["android:installLocation"]) {
      manifest.$["android:installLocation"] = "auto";
    }

    // Horizon OS logs that an app without this "must fix this to continue to
    // access this SDK" when it first reads a Horizon SDK manager. Meta now
    // documents <metavr:uses-metavr-sdk> and still accepts this older element,
    // which headsets on an OS from before the rename also read, so the fork keeps
    // it (upstream 3.1.0 switched to the metavr element). syncQuestFlavorManifest
    // moves this element into the quest flavor. 69 is the first version with
    // hybrid (panel + immersive) apps.
    manifest.$["xmlns:horizonos"] = "http://schemas.horizonos/sdk";
    if (!manifest["horizonos:uses-horizonos-sdk"]) {
      const minSdkVersion = options.android?.questHorizonOsSdk?.minSdkVersion ?? 69;
      manifest["horizonos:uses-horizonos-sdk"] = [
        {
          $: {
            "horizonos:minSdkVersion": String(minSdkVersion),
            "horizonos:targetSdkVersion": String(
              options.android?.questHorizonOsSdk?.targetSdkVersion ?? minSdkVersion
            ),
          },
        },
      ];
    }

    return config;
  });

  if (androidXrBuild) return config;

  // 4. The store requires a network security config (VRC.Quest.Packaging.4).
  // On API 24+ one overrides android:usesCleartextTraffic, so each source set
  // gets a copy holding its own manifest's value: plain http stays allowed in
  // the debug builds, which load the JS bundle over it, and blocked wherever it
  // was. A finalized mod, so it sees that value whichever plugin set it.
  config = withFinalizedMod(config, [
    "android",
    async (config) => {
      const srcDir = path.join(config.modRequest.platformProjectRoot, "app", "src");
      const mainManifestPath = path.join(srcDir, "main", "AndroidManifest.xml");
      const mainManifest = await AndroidConfig.Manifest.readAndroidManifestAsync(mainManifestPath);
      const mainApp = mainManifest.manifest.application?.[0] as any;
      const resource = "@xml/viro_network_security_config";
      const existing = mainApp?.$?.["android:networkSecurityConfig"];
      // The app's own config is left alone.
      if (!mainApp || (existing && existing !== resource)) return config;

      for (const sourceSet of fs.readdirSync(srcDir)) {
        const manifestPath = path.join(srcDir, sourceSet, "AndroidManifest.xml");
        if (!fs.existsSync(manifestPath)) continue;
        const manifest =
          sourceSet === "main"
            ? mainManifest
            : await AndroidConfig.Manifest.readAndroidManifestAsync(manifestPath);
        const cleartext = (manifest.manifest.application?.[0] as any)?.$?.[
          "android:usesCleartextTraffic"
        ];
        if (sourceSet !== "main" && cleartext === undefined) continue;
        const xmlDir = path.join(srcDir, sourceSet, "res", "xml");
        fs.mkdirSync(xmlDir, { recursive: true });
        fs.writeFileSync(
          path.join(xmlDir, "viro_network_security_config.xml"),
          `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="${cleartext === "true"}" />
</network-security-config>
`,
          "utf-8"
        );
      }

      if (!existing) {
        mainApp.$["android:networkSecurityConfig"] = resource;
        await AndroidConfig.Manifest.writeAndroidManifestAsync(mainManifestPath, mainManifest);
      }
      return config;
    },
  ]);

  return config;
};

/**
 * Moves the Meta-only entries the mods above wrote into main over to
 * app/src/quest/AndroidManifest.xml when app/build.gradle has a quest flavor,
 * so the mobile and pico flavors build without them.
 *
 * A finalized mod, because expo-horizon-core writes the quest manifest from
 * scratch in a dangerous mod and the flavors in an app build.gradle mod; only
 * a finalized mod is sure to see both on disk, and the main manifest written.
 */
const withViroQuestFlavorManifest: ConfigPlugin<ViroConfigurationOptions> = (config, props) => {
  const options = resolveViroOptions(config, props);
  if (!resolveXrModes(options).includes("QUEST")) return config;
  const disabled = disabledQuestEntryNames(options.android?.questFeatures);
  return withFinalizedMod(config, [
    "android",
    async (config) => {
      await syncQuestFlavorManifest(config.modRequest.platformProjectRoot, disabled);
      return config;
    },
  ]);
};

/**
 * Keeps android.metaSpatialLayout out of flavored apps. See
 * util/metaSpatialLayoutGradle.ts for why a quest flavor needs @expo-pico/core's
 * metaLayoutSdk instead of these lines.
 */
const withViroMetaSpatialLayoutFlavors: ConfigPlugin<ViroConfigurationOptions> = (
  config,
  props
) => {
  if (!resolveViroOptions(config, props).android?.metaSpatialLayout) return config;
  return withFinalizedMod(config, [
    "android",
    async (config) => {
      if (removeMetaSpatialLayoutFromFlavoredApp(config.modRequest.platformProjectRoot)) {
        console.warn(META_SPATIAL_LAYOUT_FLAVOR_WARNING);
      }
      return config;
    },
  ]);
};

/**
 * Writes android.openxr as com.viro.openxr.* meta-data. Validation runs when
 * the plugin is applied, so a bad value fails `expo prebuild` (and `expo
 * config`) before any native file is touched. Existing entries with the same
 * names are replaced, so a prebuild over an existing android/ stays idempotent.
 */
const withViroOpenXRRenderQuality: ConfigPlugin<ViroConfigurationOptions> = (
  config,
  props
) => {
  const options = resolveViroOptions(config, props);
  const entries = resolveOpenXRRenderQualityMetaData(
    options.android?.openxr,
    resolveXrModes(options)
  );
  return withAndroidManifest(config, async (config) => {
    const application = config.modResults.manifest.application?.[0];
    if (!application) return config;
    const kept = (application["meta-data"] ?? []).filter(
      (entry) => !OPENXR_RENDER_QUALITY_META_NAMES.includes(entry.$["android:name"])
    );
    application["meta-data"] = [
      ...kept,
      ...entries.map((entry) => ({
        $: { "android:name": entry.name, "android:value": entry.value },
      })),
    ];
    return config;
  });
};

const ONE_LAUNCHER_TILE_MARKER = "// @reactvision/react-viro: one launcher tile check";

/**
 * Returns app/build.gradle with exactly one `apply from:` line for
 * android/one-launcher-tile.gradle, placed at the end. `scriptPath` is
 * relative to the app module directory. Idempotent.
 */
export function applyOneLauncherTileGradle(contents: string, scriptPath: string): string {
  const kept = contents
    .split("\n")
    .filter((line, i, lines) => {
      if (line.trim() === ONE_LAUNCHER_TILE_MARKER) return false;
      return !(lines[i - 1]?.trim() === ONE_LAUNCHER_TILE_MARKER && line.includes("one-launcher-tile.gradle"));
    })
    .join("\n")
    .replace(/\n+$/, "");
  return `${kept}\n\n${ONE_LAUNCHER_TILE_MARKER}\napply from: "${scriptPath}"\n`;
}

/**
 * Keeps every Viro app at one headset library tile. VRActivity never gets
 * android.intent.action.MAIN (an older android/ is cleaned), the prebuild
 * fails when the main manifest, alone or with any flavor manifest, has more
 * than one launcher-visible activity, and app/build.gradle applies the
 * Gradle check that reads each variant's merged manifest, library manifests
 * included. Runs for every xRMode: the second tile came from a PICO build.
 */
const withViroOneLauncherTile: ConfigPlugin<ViroConfigurationOptions> = (config) => {
  config = withAndroidManifest(config, (config) => {
    const app = config.modResults.manifest.application?.[0];
    const vrActivity = app?.activity?.find(
      (a: any) => a.$?.["android:name"] === VR_ACTIVITY_NAME
    );
    if (vrActivity) removeMainActionFromActivity(vrActivity as any);
    return config;
  });
  config = withAppBuildGradle(config, (config) => {
    const viroAndroidRoot = resolveViroAndroidRelativePath(
      config.modRequest.projectRoot,
      path.join(config.modRequest.platformProjectRoot, "app")
    );
    config.modResults.contents = applyOneLauncherTileGradle(
      config.modResults.contents,
      `${viroAndroidRoot}/one-launcher-tile.gradle`
    );
    return config;
  });
  return withFinalizedMod(config, [
    "android",
    async (config) => {
      await assertOneLauncherTileOnDisk(config.modRequest.platformProjectRoot);
      return config;
    },
  ]);
};

export const withViroAndroid: ConfigPlugin<ViroConfigurationOptions> = (
  config,
  props
) => {
  // Registered first so its mods run last: Expo runs the most recently
  // registered mod of each type first, then the earlier ones.
  config = withViroOneLauncherTile(config, props) as typeof config;
  config = withBranchAndroid(config, props) as typeof config;
  config = withViroProjectBuildGradle(config) as typeof config;
  config = withViroManifest(config, props) as typeof config;
  config = withViroOpenXRRenderQuality(config, props) as typeof config;
  config = withViroSettingsGradle(config, props) as typeof config;
  config = withViroAppBuildGradle(config, props) as typeof config;
  config = withViroImmersiveActivity(config, props) as typeof config;
  config = withViroQuestFlavorManifest(config, props) as typeof config;
  config = withViroMetaSpatialLayoutFlavors(config, props) as typeof config;
  return config;
};
