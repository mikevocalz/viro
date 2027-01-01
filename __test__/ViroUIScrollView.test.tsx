import React, { act } from "react";
import TestRenderer from "react-test-renderer";
import { ViroUIScrollView, type ViroUIScrollViewRef } from "../components/UI/components/ViroUIScrollView";
import { ViroUISlot } from "../components/UI/components/ViroUISlot";

jest.mock("../components/ViroNode", () => ({ ViroNode: "ViroNode" }));
jest.mock("../components/ViroQuad", () => ({ ViroQuad: "ViroQuad" }));
jest.mock("../components/ViroPolygon", () => ({ ViroPolygon: "ViroPolygon" }));
jest.mock("../components/Material/ViroMaterials", () => ({ ViroMaterials: { createMaterials: jest.fn() } }));
jest.mock("../components/Animation/ViroAnimations", () => ({ ViroAnimations: { registerAnimations: jest.fn() } }));

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

test("measures legacy stacked children and supports imperative and prop scrolling", () => {
  const ref = React.createRef<ViroUIScrollViewRef>();
  const onScroll = jest.fn(), onLayout = jest.fn(), onContentSizeChange = jest.fn();
  const render = (contentOffset?: { y: number }) => (
    <ViroUIScrollView ref={ref} width={1.07} height={1} gap={0} contentOffset={contentOffset}
      onScroll={onScroll} onLayout={onLayout} onContentSizeChange={onContentSizeChange}>
      <ViroUISlot height={1} /><ViroUISlot height={1} /><ViroUISlot height={1} />
    </ViroUIScrollView>
  );
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => { tree = TestRenderer.create(render()); });
  expect(onLayout.mock.calls[0][0].nativeEvent.layout.width).toBeCloseTo(1);
  expect(onContentSizeChange.mock.calls[0][1]).toBe(3);
  act(() => ref.current!.scrollToEnd());
  expect(ref.current!.getScrollMetrics().contentOffset.y).toBe(2);
  expect(onScroll.mock.calls[onScroll.mock.calls.length - 1][0].nativeEvent.contentOffset.y).toBe(2);
  act(() => tree.update(render({ y: 0.5 })));
  expect(ref.current!.getScrollMetrics().contentOffset.y).toBe(0.5);
  act(() => tree.unmount());
});

test("places externally supplied cells by absolute content location and clamps on shrink", () => {
  const ref = React.createRef<ViroUIScrollViewRef>();
  const render = (extent: number) => (
    <ViroUIScrollView ref={ref} width={1.07} height={1} virtualContent={{
      height: extent,
      cells: [
        { key: "first", top: 0, height: 0.5, element: <ViroUISlot height={0.5} /> },
        { key: "far", top: 99999, height: 0.5, element: <ViroUISlot height={0.5} /> },
      ],
    }} />
  );
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => { tree = TestRenderer.create(render(100000)); });
  expect(tree.root.findAllByType(ViroUISlot)).toHaveLength(1);
  act(() => ref.current!.scrollTo({ y: 99999 }));
  expect(ref.current!.getScrollMetrics().contentOffset.y).toBe(99999);
  expect(tree.root.findAllByType(ViroUISlot)).toHaveLength(1);
  act(() => tree.update(render(2)));
  expect(ref.current!.getScrollMetrics().contentOffset.y).toBe(1);
  act(() => tree.update(render(100000)));
  expect(ref.current!.getScrollMetrics().contentOffset.y).toBe(1);
  act(() => tree.unmount());
});
