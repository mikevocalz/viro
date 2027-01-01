/** Spatial scroll geometry in metres. The viewport excludes the reserved scrollbar gutter. */
export function clampScrollOffset(offset: number, maximum: number): number {
  return Number.isFinite(offset) && Number.isFinite(maximum)
    ? Math.min(Math.max(0, maximum), Math.max(0, offset))
    : 0;
}

/** Cells that merely touch a viewport edge have no visible pixels and must not receive input. */
export function isScrollCellVisible(top: number, height: number, offset: number, viewportHeight: number): boolean {
  return Number.isFinite(top) && Number.isFinite(height) && height > 0 && viewportHeight > 0 &&
    top + height > offset + 1e-8 && top < offset + viewportHeight - 1e-8;
}

export function scrollThumbHeight(viewportHeight: number, contentHeight: number, minimum: number): number {
  if (viewportHeight <= 0) return 0;
  if (contentHeight <= viewportHeight) return viewportHeight;
  // Keep travel nonzero even in a viewport shorter than the usual minimum thumb.
  return Math.max(Math.min(minimum, viewportHeight * 0.9), viewportHeight * (viewportHeight / contentHeight));
}

export function scrollMetrics(offset: number, width: number, contentHeight: number, viewportHeight: number) {
  return {
    contentOffset: { x: 0, y: clampScrollOffset(offset, contentHeight - viewportHeight) },
    contentSize: { width, height: contentHeight },
    layoutMeasurement: { width, height: viewportHeight },
  };
}
