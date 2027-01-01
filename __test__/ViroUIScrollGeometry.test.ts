import { clampScrollOffset, isScrollCellVisible, scrollMetrics, scrollThumbHeight } from "../components/UI/internal/scrollGeometry";

test("clamps spatial offsets at content boundaries, including empty content", () => {
  expect(clampScrollOffset(-1, 8)).toBe(0);
  expect(clampScrollOffset(9, 8)).toBe(8);
  expect(clampScrollOffset(3, -1)).toBe(0);
  expect(clampScrollOffset(NaN, 8)).toBe(0);
});

test("uses full virtual content extent, independent of mounted cells", () => {
  expect(scrollMetrics(99999, 0.93, 100000, 1)).toEqual({
    contentOffset: { x: 0, y: 99999 },
    contentSize: { width: 0.93, height: 100000 },
    layoutMeasurement: { width: 0.93, height: 1 },
  });
  expect(isScrollCellVisible(99998, 1, 99999, 1)).toBe(false);
  expect(isScrollCellVisible(99999, 1, 99999, 1)).toBe(true);
  expect(isScrollCellVisible(100000, 1, 99999, 1)).toBe(false);
  expect(isScrollCellVisible(99998.5, 1, 99999, 1)).toBe(true);
  expect(isScrollCellVisible(99999, 0, 99999, 1)).toBe(false);
});

test("keeps a usable scrollbar on small viewports and huge content", () => {
  expect(scrollThumbHeight(0.03, 1000, 0.05)).toBeCloseTo(0.027);
  expect(scrollThumbHeight(1, 100000, 0.05)).toBe(0.05);
  expect(scrollThumbHeight(1, 0.5, 0.05)).toBe(1);
});
