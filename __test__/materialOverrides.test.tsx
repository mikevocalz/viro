/**
 * `materialOverrides` is read by the iOS and Android view managers as one map from a model
 * material's name to the registered material names merged into it. These check that the map
 * reaches the native view as the caller wrote it, and that the native bridges declare the prop
 * the component sends, which is the half a JS test can see of a prop the native side drops.
 */
import * as fs from "fs";
import * as path from "path";
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock("react-native", () => ({
  NativeModules: {},
  Platform: { OS: "ios", constants: {}, select: (o: Record<string, unknown>) => o.ios ?? o.default },
  Image: { resolveAssetSource: (source: unknown) => source },
  findNodeHandle: () => 1,
  // A string type renders as a host node, so the test can see what would reach the native side.
  requireNativeComponent: (name: string) => name,
}));

import { Viro3DObject } from "../components/Viro3DObject";

const consoleError = console.error;
beforeAll(() => {
  jest.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    if (String(args[0]).includes("react-test-renderer is deprecated")) return;
    consoleError(...args);
  });
});
afterAll(() => (console.error as jest.Mock).mockRestore());

describe("Viro3DObject materialOverrides", () => {
  it("reaches the native view unchanged", () => {
    const overrides = { Upholstery: "clothBlend", Cushion: ["clothBlend", "wear"] };
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <Viro3DObject type="GLB" source={{ uri: "https://example.test/sofa.glb" }} materialOverrides={overrides} />
      );
    });
    const host = renderer.root.findByType("VRT3DObject" as unknown as React.ElementType);
    expect(host.props.materialOverrides).toEqual(overrides);
  });

  it("is declared by both native view managers", () => {
    const root = path.resolve(__dirname, "..");
    const ios = fs.readFileSync(path.join(root, "ios/ViroReact/VRT3DObjectManager.mm"), "utf-8");
    const android = fs.readFileSync(
      path.join(
        root,
        "android/viro_bridge/src/main/java/com/viromedia/bridge/component/node/control/VRT3DObjectManager.java"
      ),
      "utf-8"
    );
    expect(ios).toContain("RCT_EXPORT_VIEW_PROPERTY(materialOverrides, NSDictionary)");
    expect(android).toContain('@ReactProp(name = "materialOverrides")');
  });

  // virocore's VROShaderFactory puts a custom surface modifier before pbr_surface, which copies
  // _surface into `albedo` and `F0`. A macro of either name left in the modifier would rewrite
  // those declarations, and any fragment modifier's own use of the names.
  it("hands shader modifiers to the renderer without macros of its own", () => {
    const root = path.resolve(__dirname, "..");
    for (const file of [
      "ios/ViroReact/Modules/VRTMaterialManager.mm",
      "ios/ViroReact/Views/VRTNode.mm",
      "android/viro_bridge/src/main/java/com/viromedia/bridge/module/MaterialManager.java",
    ]) {
      expect(fs.readFileSync(path.join(root, file), "utf-8")).not.toMatch(/#\s*define\s+(albedo|F0)\b/);
    }
  });

  // The native half has no iOS unit-test target, so these read the source. Android's merge order
  // is covered by UniformLayersTest.
  it("holds no raw pointers to the materials and nodes of a model that can be replaced", () => {
    const node = fs.readFileSync(path.resolve(__dirname, "../ios/ViroReact/Views/VRTNode.mm"), "utf-8");
    expect(node).toContain("std::weak_ptr<VROMaterial> material;");
    expect(node).toContain("std::owner_less<std::weak_ptr<VRONode>>");
    expect(node).not.toMatch(/valueWithPointer|unordered_map<VRONode\s*\*/);
  });

  it("copies only the updated uniform to the merged copies, samplers included", () => {
    const root = path.resolve(__dirname, "..");
    const read = (file: string) => fs.readFileSync(path.join(root, file), "utf-8");

    const manager = read("ios/ViroReact/Modules/VRTMaterialManager.mm");
    expect(manager).toContain("[VRTNode updateUniform:uniformName ofMaterial:materialName source:vroMaterial];");
    const node = read("ios/ViroReact/Views/VRTNode.mm");
    for (const type of ["Floats", "Vec2s", "Vec3s", "Vec4s", "Mat4s", "Textures"]) {
      expect(node).toContain(`VRTUpdateUniform(source.getShaderUniform${type}(), uniformName,`);
    }

    const android = "android/viro_bridge/src/main/java/com/viromedia/bridge/";
    const merged = read(android + "component/node/VRTNode.java");
    expect(merged).toContain("MaterialManager.setShaderUniform(merged.material, uniformName, uniformType, value);");
    expect(merged).not.toContain("copyShaderUniforms(");
    expect(read(android + "module/MaterialManager.java")).toContain(
      "material.setShaderUniform(uniformName, (Texture) value);"
    );
  });
});
