import React, { act } from "react";
import TestRenderer from "react-test-renderer";
import { ViroUICard } from "../components/UI/components/ViroUICard";

jest.mock("../components/ViroNode", () => ({ ViroNode: "ViroNode" }));
jest.mock("../components/ViroQuad", () => ({ ViroQuad: "ViroQuad" }));
jest.mock("../components/ViroGeometry", () => ({ ViroGeometry: "ViroGeometry" }));
jest.mock("../components/ViroPolygon", () => ({ ViroPolygon: "ViroPolygon" }));
jest.mock("../components/Animation/ViroAnimations", () => ({ ViroAnimations: { registerAnimations: jest.fn() } }));
jest.mock("../components/Material/ViroMaterials", () => ({ ViroMaterials: { createMaterials: jest.fn() } }));

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

function mount(card: React.ReactElement) {
  const reset = jest.fn();
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(card, {
      createNodeMock: ({ props }: any) => ({
        getTransformAsync: async () => ({ position: props.position ?? [0, 0, 0] }),
        setNativeProps: reset,
      }),
    });
  });
  const nodes = () => tree.root.findAll((n) => typeof n.type === "string" && n.type === "ViroNode");
  return { tree, nodes, reset };
}

test("only the grab bar moves a card, with one release for a controlled placement", () => {
  const start = jest.fn(), move = jest.fn(), end = jest.fn();
  const { tree, nodes, reset } = mount(
    <ViroUICard width={1.6} height={1} movable onMoveStart={start} onMove={move}
      onMoveEnd={end} controlledPosition />
  );
  const carrier = nodes().find(n => n.props.dragType === "FixedDistance")!;
  const face = nodes().find(n => n.props.dragType === "FixedToPlane")!;
  const bar = nodes().find(n => n.props.onHover && n.props.onClickState)!;
  act(() => { face.props.onDrag([1, 2, 3]); });
  expect(start).not.toHaveBeenCalled();
  act(() => {
    bar.props.onClickState(1);
    carrier.props.onDrag([0, 1, -2]);
    carrier.props.onDrag([0.5, 1, -2]);
    bar.props.onClickState(2);
    bar.props.onClickState(2);
  });
  expect(start).toHaveBeenCalledTimes(1);
  expect(move).toHaveBeenCalledTimes(2);
  expect(end).toHaveBeenCalledTimes(1);
  expect(end).toHaveBeenCalledWith([0.5, 1, -2]);
  expect(reset).toHaveBeenCalledWith({ position: [0, 0, 0] });
  act(() => tree.unmount());
});

test("four corners resize custom surfaces about the opposite corner without moving the bar", async () => {
  const resize = jest.fn(), move = jest.fn();
  const { tree, nodes } = mount(
    <ViroUICard width={1.6} height={1} background={false} movable resizable
      onResize={resize} onMove={move} minWidth={0.8} />
  );
  const corners = nodes().filter(n => n.props.dragType === "ReportOnly");
  expect(corners).toHaveLength(4);
  expect(tree.root.findAll(n => n.props.materials?.includes("viroUICard"))).toHaveLength(0);
  await act(async () => {
    corners[0].props.onClickState(1);
    corners[0].props.onDrag([1.2, 1, 0]);
  });
  expect(resize).toHaveBeenCalledTimes(1);
  const [w, h] = resize.mock.calls[0];
  expect(w).toBeCloseTo(2);
  expect(h).toBeCloseTo(1.5);
  const [cx, cy] = corners[0].parent!.parent!.props.position;
  expect(cx - w / 2).toBeCloseTo(-0.8);
  expect(cy - h / 2).toBeCloseTo(-0.5);
  expect(move).not.toHaveBeenCalled();
  act(() => tree.unmount());
});

test("an ordinary card has a face and no gesture targets without opt-in", () => {
  const { tree, nodes } = mount(<ViroUICard width={1.6} height={1} />);
  expect(nodes().some(n => n.props.onDrag)).toBe(false);
  expect(tree.root.findAll(n => n.props.materials?.includes("viroUICard"))).toHaveLength(1);
  act(() => tree.unmount());
});
