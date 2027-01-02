# Spatial scroll host contract for external list engines

`ViroUIScrollView` preserves its ordinary vertically stacked children and offers an opt-in host for an external layout engine via `virtualContent`. The list owns its layout, item identities and full extent; Viro only positions supplied cells and handles spatial rendering and scrolling. No React Native View wrapper is needed for those cells.

## API

- `ref.scrollTo({ y, animated })`, `ref.scrollToEnd({ animated })`, and `ref.getScrollMetrics()` work in metres. Animation is opt-in (immediate by default).
- `contentOffset={{ y }}` applies an offset request when the numeric value changes. It is not a continuously enforced controlled scroll position.
- `onLayout` reports the usable viewport dimensions, excluding the scrollbar gutter.
- `onContentSizeChange` reports the entire content extent, including virtual rows not supplied to the host.
- `onScroll` reports the committed content offset, viewport and content size in `nativeEvent`, including initial measurement and subsequent geometry changes.
- `virtualContent` is an alternative to ordinary children; supply the full height and only the cells selected by the external engine. Each cell has a stable key, top and height in metres; optional left and width allow columns. Cells are centered in their supplied rectangles. Use Viro scene elements and Viro UI parts, not React Native views.

The content origin is the upper left of the usable viewport, with positive y down. Viro transforms it into local scene coordinates (positive y up). A third-party adapter may choose a fixed scale between list layout units and metres and must convert both scroll events and measurements consistently. Cell bounds must be valid, finite and within the content extent.

```tsx
const scroll = React.useRef<ViroUIScrollViewRef>(null);

// The external engine supplies actual positioned cells and current total height.
<ViroUIScrollView ref={scroll} width={1.07} height={0.8}
  virtualContent={{ height: totalHeight, cells: visibleCells }}
  onLayout={({ nativeEvent }) => engine.setViewport(nativeEvent.layout)}
  onScroll={({ nativeEvent }) => engine.setOffset(nativeEvent.contentOffset.y)}
  onContentSizeChange={(width, height) => reportContentSize(width, height)}
/>
```

This is an adapter contract example: `engine`, `totalHeight`, `visibleCells` and `reportContentSize` are supplied by the consumer, not additional Viro APIs.

## LegendList v4 integration boundaries

Inspected against `@legendapp/list@4.0.0-next.13`, the current `next` release. Its list engine (geometry, viewport, recycling, slots) is internal to each build. The React Native entry imports `react-native` directly for its containers (`View`, `ScrollView`, `Animated`), the web entry renders DOM elements, and the exported `internal` object holds only context helpers. There is no public way to give the shared core a third host, so a Viro adapter cannot be built on the published package without forking it. The contract above is what such a host needs from Viro. The LegendList side needs an upstream host entry point that keeps recycling identities and the core's own measurements; Viro must not ship a second list engine.

The current Viro host culls supplied cells completely outside the viewport and uses its existing strip-based visual and input clipping; this is not a true native clip rectangle. This means it cannot yet guarantee persistent offscreen recycled cell instances or nested scroll clipping. Programmatic animated scrolling is JS-driven. The existing Viro drag reports do not carry reliable row-drag begin/end or native momentum lifecycle events; no artificial lifecycle callbacks are exposed. Horizontal scroll, inertial motion, wheel input, nested gesture arbitration, native synchronous scrolling, native cell retention, true clipping and device benchmarks remain follow-up work across Viro/ViroCore and LegendList. Do not claim full v4 support before those are complete.

## State

Each scroll view keeps its offset and its scrollbar drag target in its own Zustand store (`zustand/vanilla`, created once per mounted instance), like other Viro components. Nothing is shared between instances.

## Verification

Run `npm test -- --runInBand __test__/ViroUIScrollGeometry.test.ts __test__/ViroUIScrollView.test.tsx` and the package typecheck. Validate on physical touch and XR controller/hand-tracking hardware before merge.
