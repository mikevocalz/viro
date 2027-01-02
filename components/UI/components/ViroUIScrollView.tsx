import React, { useContext, useImperativeHandle, useLayoutEffect, useMemo, useRef } from "react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { clampScrollOffset, isScrollCellVisible, scrollMetrics, scrollThumbHeight } from "../internal/scrollGeometry";
import { ViroNode } from "../../ViroNode";
import { ViroPolygon } from "../../ViroPolygon";
import { ViroQuad } from "../../ViroQuad";
import { AreaContext, fill, flatten, LayerContext, Place, sizeOf, useFits, useLayer, warned } from "../internal/layout";
import { roundedRect, type Vec } from "../internal/shapes";
import { GAP, ORDER, TEXT_W } from "../ViroUIConstants";
import { useTheme } from "../ViroUITheme";

// The scrollbar's zone at the right edge, its drawn track (a radius under half its width leaves no duplicate
// vertices where the corner arcs meet), and the shortest thumb.
export const BAR_ZONE = 0.07;
const BAR_W = 0.014;
const MIN_THUMB = 0.05;
// Rows are squashed to a tenth of their depth so they all sit behind the clip strips, and the strips behind the
// faces of the parts around the scroll view (a button's face is 0.002 in front of its card).
const ROW_DEPTH = 0.1;
const CLIP_Z = 0.001;

type ScrollState = {
  offset: number;
  target: number;
  setOffset: (offset: number) => void;
  resetTarget: () => void;
};

/**
 * Scroll geometry of a {@linkcode ViroUIScrollView} in metres, reported by `onScroll` and returned by
 * {@linkcode ViroUIScrollViewRef.getScrollMetrics}.
 */
export type ViroUIScrollMetrics = {
  /** Distance scrolled from the top of the content, in metres. `x` is always 0. */
  contentOffset: { x: number; y: number };
  /** Full content extent in metres, including virtual rows that are not mounted. */
  contentSize: { width: number; height: number };
  /** Usable viewport in metres, excluding the scrollbar gutter. */
  layoutMeasurement: { width: number; height: number };
};

/**
 * Imperative handle of a {@linkcode ViroUIScrollView}, passed through its `ref` prop.
 * @see {@linkcode ViroUIScrollViewProps.ref}
 */
export type ViroUIScrollViewRef = {
  /**
   * Moves to a vertical offset in metres, clamped to the content. Animation is off by default; an animated
   * scroll eases over 250 ms and is cancelled by a new scroll request or a drag.
   */
  scrollTo(options: { y: number; animated?: boolean }): void;
  /** Moves to the last offset. @see {@linkcode ViroUIScrollViewRef.scrollTo} */
  scrollToEnd(options?: { animated?: boolean }): void;
  /** The committed scroll geometry, as reported by `onScroll`. */
  getScrollMetrics(): ViroUIScrollMetrics;
};

/**
 * A cell placed by an external layout engine, in top-left content coordinates (metres, positive y down).
 * @see {@linkcode ViroUIVirtualContent.cells}
 */
export type ViroUIVirtualCell = {
  /** Stable identity of the engine's cell slot; keep it when the slot is recycled for another item. */
  key: React.Key;
  /** Distance from the top of the content to the top of the cell, in metres. */
  top: number;
  /** Cell height in metres. A cell with no height is not drawn. */
  height: number;
  /** Distance from the left of the usable viewport, in metres. @default 0 */
  left?: number;
  /** Cell width in metres. @default the usable viewport width */
  width?: number;
  /** Viro scene elements or Viro UI parts, centred in the cell. Not React Native views. */
  element: React.ReactNode;
};

/**
 * Content supplied by an external layout engine instead of children.
 * @see {@linkcode ViroUIScrollViewProps.virtualContent}
 */
export type ViroUIVirtualContent = {
  /** Full virtual extent in metres, including unmounted cells. */
  height: number;
  /** Only the cells selected by the external layout engine. Stable keys identify its cell slots. */
  cells: readonly ViroUIVirtualCell[];
};

/** Props of {@linkcode ViroUIScrollView}. Sizes and offsets are in metres. */
export type ViroUIScrollViewProps = {
  x?: number; y?: number; width?: number; height: number; gap?: number; reveal?: number;
  /** Initial offset in metres from the top. Takes precedence over reveal. */
  initialOffset?: number; children?: React.ReactNode;
  /** Receives the {@linkcode ViroUIScrollViewRef} handle. */
  ref?: React.Ref<ViroUIScrollViewRef>;
  /** A programmatic offset request applied when its y value changes, in metres. */
  contentOffset?: { y: number };
  /** Called with the committed {@linkcode ViroUIScrollMetrics} after measurement and after each offset or geometry change. */
  onScroll?: (event: { nativeEvent: ViroUIScrollMetrics }) => void;
  /** Called with the usable viewport (excluding the scrollbar gutter) when it changes. */
  onLayout?: (event: { nativeEvent: { layout: { x: number; y: number; width: number; height: number } } }) => void;
  /** Called with the full content extent, including unmounted virtual rows, when it changes. */
  onContentSizeChange?: (width: number, height: number) => void;
  /** Alternative to children: an adapter owns the cell positions and total content extent. */
  virtualContent?: ViroUIVirtualContent;
};

// The layers a scroll view's rows take and the order of its strips, for a scroll view on a card or in an open dropdown.
function rowLayers(outer: { text: number }) {
  if (outer.text === ORDER.text) return { clip: ORDER.clip, rows: { card: ORDER.scrollCard, highlight: ORDER.scrollHighlight, text: ORDER.scrollText } };
  if (outer.text === ORDER.popupText) {
    return { clip: ORDER.popupClip, rows: { card: ORDER.popupScrollCard, highlight: ORDER.popupScrollHighlight, text: ORDER.popupScrollText } };
  }
  return null;
}

/**
 * A window `height` tall onto a stack of rows that may be taller, with a scrollbar at its right edge: swipe the
 * rows, drag the thumb, or tap the bar to jump there. A swipe that starts on a row is not a tap on it. `reveal` is the index of a row to scroll to when it first shows. Rows past its top and bottom edges are cut off, with a hard straight edge,
 * and take no taps. It has no background of its own: put it on a card, or in a Panel. A scene's own part in a row
 * takes its draw order from ViroUI.useLayer(), or it is not cut off. A scroll view inside another is not cut off.
 * A row that scrolls out of the window is unmounted, so state kept inside it (an open dropdown, hover) starts over
 * when it scrolls back: keep a row's state in the scene.
 */
export function ViroUIScrollView({ x = 0, y = 0, width = TEXT_W, height, gap = GAP, reveal, initialOffset, children, ref, contentOffset, onLayout, onContentSizeChange, onScroll, virtualContent }: ViroUIScrollViewProps) {
  useFits("ViroUIScrollView", x, y, width, height);
  const { materials } = useTheme();
  const outer = useLayer();
  const area = useContext(AreaContext);
  const layers = rowLayers(outer);
  if (!layers) {
    const message = "[Viro kit] A ViroUIScrollView inside another scroll view is not cut off at its edges.";
    if (!warned.has(message)) { warned.add(message); console.warn(message); }
  }
  const contentW = Math.max(0, width - BAR_ZONE);
  // The external path never enumerates the entire dataset or measures its children.
  const items = virtualContent ? [] : flatten(children).map((c) => fill(c, contentW));
  const sizes = items.map((c) => sizeOf(c, "ViroUIScrollView"));
  const tops: number[] = [];
  let contentH = 0;
  sizes.forEach(([, h], i) => { tops.push(contentH); contentH += h + (i < sizes.length - 1 ? gap : 0); });
  if (virtualContent) contentH = Number.isFinite(virtualContent.height) ? Math.max(0, virtualContent.height) : 0;
  const maxOffset = Math.max(0, contentH - height);
  // Per-instance store: the scroll offset and the scrollbar drag target's remount key.
  const store = useMemo(() => createStore<ScrollState>((setState) => ({
    offset: clampScrollOffset(
      contentOffset?.y ?? initialOffset ??
      (reveal === undefined || !sizes[reveal] ? 0 : tops[reveal]! + sizes[reveal]![1] / 2 - height / 2),
      maxOffset),
    target: 0,
    setOffset: (offset) => setState({ offset }),
    resetTarget: () => setState((state) => ({ target: state.target + 1 })),
  })), []);
  const offset = useStore(store, (state) => state.offset);
  const target = useStore(store, (state) => state.target);
  const { setOffset, resetTarget } = store.getState();
  const off = clampScrollOffset(offset, maxOffset);
  const latest = useRef(off);
  const geometry = useRef({ contentW, contentH, height, maxOffset });
  const frameId = useRef<number | null>(null);
  const gestureRevision = useRef(0);
  const mounted = useRef(true);
  useLayoutEffect(() => {
    latest.current = off;
    geometry.current = { contentW, contentH, height, maxOffset };
    // If content shrinks, discard the old offset rather than restoring it on a later append.
    if (offset !== off) setOffset(off);
  }, [off, offset, contentW, contentH, height, maxOffset]);
  const cancelAnimation = () => {
    if (frameId.current !== null) cancelAnimationFrame(frameId.current);
    frameId.current = null;
  };
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; cancelAnimation(); };
  }, []);
  const set = (value: number) => {
    if (!mounted.current) return;
    const v = clampScrollOffset(value, geometry.current.maxOffset);
    if (v === latest.current) return;
    latest.current = v;
    setOffset(v);
  };
  const scrollTo = (value: number, animated = false) => {
    if (!Number.isFinite(value)) return;
    cancelAnimation();
    gestureRevision.current++;
    if (!animated) { set(value); return; }
    const from = latest.current;
    const to = clampScrollOffset(value, geometry.current.maxOffset);
    if (from === to) return;
    let start: number | undefined;
    const step = (now: number) => {
      if (start === undefined) start = now;
      const progress = Math.min(1, (now - start) / 250);
      set(from + (to - from) * (1 - Math.pow(1 - progress, 3)));
      frameId.current = progress < 1 ? requestAnimationFrame(step) : null;
    };
    frameId.current = requestAnimationFrame(step);
  };
  const getScrollMetrics = () => {
    const g = geometry.current;
    return scrollMetrics(latest.current, g.contentW, g.contentH, g.height);
  };
  useImperativeHandle(ref, (): ViroUIScrollViewRef => ({
    scrollTo: ({ y: next, animated }) => scrollTo(next, animated),
    scrollToEnd: (options) => scrollTo(geometry.current.maxOffset, options?.animated),
    getScrollMetrics,
  }), []);
  useLayoutEffect(() => {
    if (contentOffset !== undefined) scrollTo(contentOffset.y);
  }, [contentOffset?.y]);

  // Report committed geometry, not guessed row counts. Callback refs avoid duplicate notifications
  // when a parent recreates handlers in response to a scroll event.
  const callbacks = useRef({ onScroll, onLayout, onContentSizeChange });
  useLayoutEffect(() => { callbacks.current = { onScroll, onLayout, onContentSizeChange }; });
  useLayoutEffect(() => {
    callbacks.current.onLayout?.({ nativeEvent: { layout: { x, y, width: contentW, height } } });
  }, [x, y, contentW, height]);
  useLayoutEffect(() => {
    callbacks.current.onContentSizeChange?.(contentW, contentH);
  }, [contentW, contentH]);
  useLayoutEffect(() => {
    callbacks.current.onScroll?.({ nativeEvent: scrollMetrics(off, contentW, contentH, height) });
  }, [off, contentW, contentH, height]);

  // Only visible cells are rendered; a strip needs to cover at most the tallest supplied cell.
  let strip = 0.05;
  if (virtualContent) {
    for (const cell of virtualContent.cells) if (Number.isFinite(cell.height)) strip = Math.max(strip, cell.height);
  } else {
    for (const [, h] of sizes) strip = Math.max(strip, h);
  }
  strip += 0.02;
  const thumbH = scrollThumbHeight(height, contentH, MIN_THUMB);
  const travel = height - thumbH;
  const barX = width / 2 - BAR_ZONE / 2;
  // The bar's ends in world space, read when a press starts, as the slider does.
  const top = useRef<ViroNode>(null);
  const bottom = useRef<ViroNode>(null);
  const swipeNode = useRef<ViroNode>(null);
  const ends = useRef<Promise<[Vec, Vec] | null> | null>(null);
  const down = useRef<Vec | null>(null);
  const offsetAt = ([t, b]: [Vec, Vec], p: Vec) => {
    const d = [b[0] - t[0], b[1] - t[1], b[2] - t[2]];
    const len = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
    if (len === 0) return latest.current;
    const along = ((p[0] - t[0]) * d[0] + (p[1] - t[1]) * d[1] + (p[2] - t[2]) * d[2]) / len;
    return Math.min(1, Math.max(0, along)) * geometry.current.maxOffset;
  };
  const press = (state: number, position: Vec) => {
    if (maxOffset === 0) return;
    if (state === 1) {
      cancelAnimation();
      const revision = ++gestureRevision.current;
      down.current = position;
      const read = Promise.all([top.current?.getTransformAsync(), bottom.current?.getTransformAsync()])
        .then(([t, b]): [Vec, Vec] | null => (t && b ? [t.position as Vec, b.position as Vec] : null))
        .catch(() => null);
      ends.current = read;
      // A quick tap can end before the transform lookup resolves. Ignore it only if superseded.
      read.then((e) => { if (e && revision === gestureRevision.current) set(offsetAt(e, position)); });
    } else if (state === 2) {
      down.current = null;
      ends.current = null;
      resetTarget();
    }
  };
  // A swipe on the rows: their node's ReportOnly drag reports where the pointer has moved and moves nothing.
  // Each report is the node's own position plus the pointer's travel since the press, and nothing marks a new
  // press: reports are spaced by distance, not time, and a press on a row's own button sends its click states to
  // that button. So a report is measured from the nearer of the last report and the node, which a new press
  // starts at; one that follows the last within 60 ms (no finger lifts and lands that fast) continues it, however
  // fast it passes the node. The 250 ms gap only says when to read the node's place again.
  const swipe = useRef<{
    last: Vec | null; at: number; revision: number; queue: Promise<void>; frame: Promise<{ o: Vec; up: Vec; perMetre: number } | null> | null;
  }>({ last: null, at: 0, revision: -1, queue: Promise.resolve(), frame: null });
  const onSwipe = (p: Vec) => {
    if (maxOffset === 0) return;
    cancelAnimation();
    const sw = swipe.current;
    const now = Date.now();
    const revision = gestureRevision.current;
    if (sw.revision !== revision) {
      sw.revision = revision;
      sw.last = null;
      sw.at = 0;
      sw.frame = null;
    }
    const gap = now - sw.at;
    if (!sw.frame || gap > 250) {
      sw.frame = Promise.all([top.current?.getTransformAsync(), bottom.current?.getTransformAsync(), swipeNode.current?.getTransformAsync()])
        .then(([t, b, o]) => {
          if (!t || !b || !o) return null;
          const d = [t.position[0] - b.position[0], t.position[1] - b.position[1], t.position[2] - b.position[2]] as Vec;
          const len = Math.hypot(d[0], d[1], d[2]);
          return len > 0 ? { o: o.position as Vec, up: [d[0] / len, d[1] / len, d[2] / len] as Vec, perMetre: travel / len } : null;
        })
        .catch(() => null);
    }
    sw.at = now;
    const frame = sw.frame;
    // Queued, so reports apply in the order they came whichever read they wait on.
    sw.queue = sw.queue.then(() => frame).then((f) => {
      if (!f || revision !== gestureRevision.current) return;
      const to = (from: Vec): Vec => [p[0] - from[0], p[1] - from[1], p[2] - from[2]];
      const fromNode = to(f.o);
      const fromLast = sw.last && to(sw.last);
      const d = fromLast && (gap < 60 || Math.hypot(...fromLast) <= Math.hypot(...fromNode)) ? fromLast : fromNode;
      sw.last = p;
      const along = (d[0] * f.up[0] + d[1] * f.up[1] + d[2] * f.up[2]) * f.perMetre;
      set(latest.current + along);
    });
  };
  const drag = (p: Vec) => {
    const start = down.current;
    if (!start || !ends.current) return;
    const currentEnds = ends.current;
    const revision = gestureRevision.current;
    currentEnds.then((e) => {
      if (!e || revision !== gestureRevision.current) return;
      // The target started centred on the bar, so its move from there is the pointer's move from the press.
      const mid = [(e[0][0] + e[1][0]) / 2, (e[0][1] + e[1][1]) / 2, (e[0][2] + e[1][2]) / 2];
      set(offsetAt(e, [start[0] + p[0] - mid[0], start[1] + p[1] - mid[1], start[2] + p[2] - mid[2]]));
    });
  };

  // Only rows that reach into the window are drawn, so a strip need only be one row tall.
  const rows = virtualContent ? virtualContent.cells.map((cell) => {
    if (!isScrollCellVisible(cell.top, cell.height, off, height)) return null;
    const cy = height / 2 - cell.top - cell.height / 2 + off;
    const cx = -width / 2 + (cell.left ?? 0) + (cell.width ?? contentW) / 2;
    return <Place key={cell.key} x={cx} y={cy}>{cell.element}</Place>;
  }) : items.map((c, i) => {
    const h = sizes[i]![1];
    const cy = height / 2 - tops[i]! - h / 2 + off;
    // A row touching the edge has no visible area and must not take taps.
    if (!isScrollCellVisible(tops[i]!, h, off, height)) return null;
    return <Place key={c.key ?? i} x={-BAR_ZONE / 2} y={cy}>{c}</Place>;
  });
  const rowArea = area && {
    left: -contentW / 2 - BAR_ZONE / 2, right: contentW / 2 - BAR_ZONE / 2, bottom: -Infinity, top: Infinity, owner: "ViroUIScrollView", pad: 0,
    cardTop: area.cardTop - y, cardBottom: area.cardBottom - y,
  };
  const thumbY = travel / 2 - (maxOffset > 0 ? (off / maxOffset) * travel : 0);
  return (
    <ViroNode position={[x, y, 0.0005]}>
      <ViroNode ref={swipeNode} onDrag={onSwipe} dragType="ReportOnly">
        {/* Behind the rows, so a swipe that starts between two rows scrolls too. */}
        <ViroQuad position={[-BAR_ZONE / 2, 0, 0.0001]} width={contentW} height={height} materials={["viroUIHit"]}
          renderingOrder={(layers ? layers.rows : outer).card} shadowCastingBitMask={0} />
        <ViroNode scale={[1, 1, ROW_DEPTH]}>
          <AreaContext.Provider value={rowArea}>
            <LayerContext.Provider value={layers ? layers.rows : outer}>{rows}</LayerContext.Provider>
          </AreaContext.Provider>
        </ViroNode>
      </ViroNode>
      {layers && [1, -1].map((side) => (
        // Not ignoreEventHandling: a strip takes the taps of the rows behind it.
        <ViroQuad key={side} position={[-BAR_ZONE / 2, side * (height / 2 + strip / 2), CLIP_Z]} width={contentW + 0.04} height={strip}
          materials={["viroUIClip"]} renderingOrder={layers.clip} shadowCastingBitMask={0} />
      ))}
      {maxOffset > 0 && (
        <>
          <ViroPolygon highAccuracyEvents position={[barX, 0, 0.0015]} vertices={roundedRect(BAR_W, height, BAR_W * 0.45)} holes={[]}
            materials={[materials.track]} renderingOrder={outer.highlight} shadowCastingBitMask={0} />
          <ViroPolygon highAccuracyEvents position={[barX, thumbY, 0.0025]} vertices={roundedRect(BAR_W, thumbH, BAR_W * 0.45)} holes={[]}
            materials={[materials.ink]} renderingOrder={outer.text} shadowCastingBitMask={0} />
          <ViroNode ref={top} position={[barX, travel / 2, 0]} />
          <ViroNode ref={bottom} position={[barX, -travel / 2, 0]} />
          {/* The drag target moves with the pointer, so it is put back (remounted) when the press ends. */}
          <ViroQuad key={target} position={[barX, 0, 0.008]} width={BAR_ZONE} height={height} materials={["viroUIHit"]} shadowCastingBitMask={0}
            renderingOrder={outer.text} onClickState={press} onDrag={drag} />
        </>
      )}
    </ViroNode>
  );
}
Object.assign(ViroUIScrollView, {
  fills: true,
  size: (p: { width?: number; height: number }) => [p.width ?? TEXT_W, p.height],
});
