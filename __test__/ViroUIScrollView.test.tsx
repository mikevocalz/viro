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

test("animates a scroll to its target, and an immediate scroll cancels it", () => {
  const frames: FrameRequestCallback[] = [];
  const g = globalThis as any;
  const saved = { raf: g.requestAnimationFrame, caf: g.cancelAnimationFrame };
  g.requestAnimationFrame = (cb: FrameRequestCallback) => frames.push(cb);
  g.cancelAnimationFrame = () => { frames.length = 0; };
  const step = (now: number) => { const cb = frames.shift(); if (cb) act(() => cb(now)); };
  const ref = React.createRef<ViroUIScrollViewRef>();
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <ViroUIScrollView ref={ref} width={1.07} height={1} virtualContent={{ height: 10, cells: [] }} />);
  });
  act(() => ref.current!.scrollTo({ y: 4, animated: true }));
  step(0);
  step(125);
  const mid = ref.current!.getScrollMetrics().contentOffset.y;
  expect(mid).toBeGreaterThan(0);
  expect(mid).toBeLessThan(4);
  step(250);
  expect(ref.current!.getScrollMetrics().contentOffset.y).toBe(4);
  act(() => ref.current!.scrollTo({ y: 8, animated: true }));
  step(300);
  act(() => ref.current!.scrollTo({ y: 1 }));
  expect(frames).toHaveLength(0);
  expect(ref.current!.getScrollMetrics().contentOffset.y).toBe(1);
  act(() => tree.unmount());
  g.requestAnimationFrame = saved.raf;
  g.cancelAnimationFrame = saved.caf;
});

test("puts the scrollbar drag target back when a press ends", () => {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(<ViroUIScrollView width={1.07} height={1} virtualContent={{ height: 5, cells: [] }} />);
  });
  const handle = () => tree.root.findAll((n) => (n.type as unknown) === "ViroQuad" && typeof n.props.onClickState === "function")[0]!;
  const before = handle();
  act(() => before.props.onClickState(2, [0, 0, 0]));
  expect(handle()).not.toBe(before);
  act(() => tree.unmount());
});
