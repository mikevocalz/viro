import React, { act } from "react";
import TestRenderer from "react-test-renderer";
import { PanelButton, PanelImage, PanelText, SpatialPanel, SpatialScrollView } from "../components/Specs/premium";
import { ViroUICard } from "../components/UI/components/ViroUICard";
import { ViroUIPanel } from "../components/UI/components/ViroUIPanel";
import { ViroUIButton } from "../components/UI/components/ViroUIButton";
import { ViroUIIcon } from "../components/UI/components/ViroUIIcon";
import { ViroUIIconButton } from "../components/UI/components/ViroUIIconButton";
import { setTheme, THEME } from "../components/UI/ViroUITheme";
import { ViroUIImage } from "../components/UI/components/ViroUIImage";
import { ViroUIText } from "../components/UI/components/ViroUIText";
import { ViroUIScrollView } from "../components/UI/components/ViroUIScrollView";

jest.mock("../components/ViroNode", () => ({ ViroNode: "ViroNode" }));
jest.mock("../components/ViroQuad", () => ({ ViroQuad: "ViroQuad" }));
jest.mock("../components/ViroGeometry", () => ({ ViroGeometry: "ViroGeometry" }));
jest.mock("../components/ViroPolygon", () => ({ ViroPolygon: "ViroPolygon" }));
jest.mock("../components/ViroText", () => ({ ViroText: "ViroText" }));
jest.mock("../components/ViroImage", () => ({ ViroImage: "ViroImage" }));
jest.mock("../components/Viro3DObject", () => ({ Viro3DObject: "Viro3DObject" }));
jest.mock("../components/Animation/ViroAnimations", () => ({ ViroAnimations: { registerAnimations: jest.fn() } }));
jest.mock("../components/Material/ViroMaterials", () => ({ ViroMaterials: { createMaterials: jest.fn() } }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let tree: TestRenderer.ReactTestRenderer;
const mount = (element: React.ReactElement) => {
  act(() => { tree = TestRenderer.create(element); });
  return tree.root;
};
afterEach(() => { act(() => tree?.unmount()); });

test("a nested Specs card shares one grab bar and four corners and keeps the accessible labels", () => {
  const root = mount(<SpatialPanel title="Dashboard" label="Room" viroTag="root" width={1} height={0.6}>
    <SpatialPanel width={0.5} height={0.3}><PanelText text="Info" maxLines={2} /></SpatialPanel>
  </SpatialPanel>);
  const cards = root.findAllByType(ViroUICard);
  expect(cards).toHaveLength(1);
  expect(root.findAllByType(ViroUIPanel)).toHaveLength(1);
  expect(root.findAllByProps({ dragType: "ReportOnly" })).toHaveLength(4);
  expect(root.findAllByProps({ dragType: "FixedDistance" })).toHaveLength(1);
  expect(root.findByProps({ accessibilityLabel: "Room" }).props.viroTag).toEqual("root");
  expect(root.findAllByType(ViroUIText).map(n => n.props.text)).toEqual(["Dashboard", "Info"]);
  act(() => cards[0]!.props.onResize(2, 1.2));
  expect(root.findAll(n => n.props.scale?.[0] === 2).length).toBeGreaterThan(0);
});

test.each(["idle", "disabled", "loading", "selected", "error"] as const)("Specs button %s keeps interaction policy", state => {
  const onPress = jest.fn(), onHover = jest.fn();
  const root = mount(<PanelButton label="Next" state={state} onPress={onPress} onHover={onHover} errorMessage="Retry">
    <PanelImage source={{ uri: "asset:icon" }} width={0.04} height={0.04} />
  </PanelButton>);
  const button = root.findByType(ViroUIButton);
  expect(button.findByType(ViroUIImage).props.width).toBe(0.04);
  const target = button.find(n => typeof n.type === "string" && typeof n.props.onClick === "function");
  act(() => { target.props.onHover(true); target.props.onClick(); });
  const enabled = state !== "disabled" && state !== "loading";
  expect(onPress).toHaveBeenCalledTimes(enabled ? 1 : 0);
  expect(onHover).toHaveBeenCalledTimes(enabled ? 1 : 0);
  if (state === "error") expect(root.findByType(PanelText).props.text).toBe("Retry");
});

test("the navigation gallery scrolls complete two-column rows from initialIndex", () => {
  const root = mount(<SpatialScrollView width={0.48} height={0.26} itemHeight={0.13} initialIndex={1}>
    {Array.from({ length: 8 }, (_, i) => (
      <PanelButton key={i} label={String(i)} width={0.22} height={0.11}
        position={[i % 2 ? 0.12 : -0.12, 0.065 - Math.floor(i / 2) * 0.13, 0]} />
    ))}
  </SpatialScrollView>);
  const scroll = root.findByType(ViroUIScrollView);
  expect(scroll.props.initialOffset).toBe(0.13);
  expect(React.Children.count(scroll.props.children)).toBe(4);
  expect(scroll.findAllByType(PanelButton).map(b => b.props.label)).toEqual(["2", "3", "4", "5"]);
});

test("primary and danger button labels use their semantic foreground tokens", () => {
  const previous = { ...THEME };
  try {
    setTheme({
      primary: "#f37021",
      primaryText: "#000d1a",
      danger: "#b42318",
      dangerText: "#ffffff",
      successText: "#ffffff",
      warningText: "#000000",
      text: "#15181d",
    });
    const root = mount(<>
      <ViroUIButton label="Primary" icon="close" onPress={() => {}} />
      <ViroUIButton label="Delete" icon="close" tone="danger" onPress={() => {}} />
      <ViroUIButton label="Success" icon="check" tone="success" onPress={() => {}} />
      <ViroUIButton label="Warning" icon="info" tone="warning" onPress={() => {}} />
      <ViroUIIconButton icon="close" tone="danger" onPress={() => {}} />
    </>);
    expect(root.findAllByType(ViroUIText).map(node => node.props.color)).toEqual(["#000d1a", "#ffffff", "#ffffff", "#000000"]);
    expect(root.findAllByType(ViroUIIcon).map(node => node.props.tone)).toEqual(["onPrimary", "onDanger", "onSuccess", "onWarning", "onDanger"]);
  } finally {
    act(() => { setTheme(previous); });
  }
});

const labelColor = () => {
  const root = mount(<ViroUIButton label="Go" onPress={() => {}} />);
  return root.findByType(ViroUIText).props.color;
};

test("a palette from before the semantic roles keeps its own text colour on buttons", () => {
  const previous = { ...THEME };
  const { primaryText, dangerText, successText, warningText, ...legacy } = THEME;
  try {
    act(() => { setTheme({ primaryText: "#00ff00" }); });
    act(() => { setTheme({ ...legacy, text: "#111111" }); });
    expect(labelColor()).toBe("#111111");
    expect([THEME.dangerText, THEME.successText, THEME.warningText]).toEqual(["#111111", "#111111", "#111111"]);
  } finally {
    act(() => { setTheme(previous); });
  }
});

test("a partial theme moves button labels with text until a role has its own colour", () => {
  const previous = { ...THEME };
  try {
    act(() => { setTheme({ text: "#222222" }); });
    expect(labelColor()).toBe("#222222");
    act(() => { setTheme({ primaryText: "#00ff00" }); });
    act(() => { setTheme({ text: "#333333" }); });
    expect(labelColor()).toBe("#00ff00");
    expect(THEME.dangerText).toBe("#333333");
  } finally {
    act(() => { setTheme(previous); });
  }
});
