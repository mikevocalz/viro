import * as React from "react";
import { ViroNode } from "../../ViroNode";
import type { PremiumBaseProps } from "./PremiumBaseProps";

/** Props of {@linkcode SpatialScrollView}. */
export interface SpatialScrollViewProps extends PremiumBaseProps {
  /** Viewport width in meters. */
  readonly width: number;
  /** Viewport height in meters. Content outside it is clipped, never faded. */
  readonly height: number;
  /** Row height in meters; one scroll step. */
  readonly itemHeight: number;
  /** Row shown first when no position has been kept yet. @default 0 */
  readonly initialIndex?: number;
  readonly children?: React.ReactNode;
}

/**
 * Vertical list that scrolls inside a fixed viewport. Place children around
 * the viewport center at this node's origin, rows going down. On Specs it
 * compiles to a scroll group: the host scrolls it with UI Kit ScrollWindow,
 * settles on `itemHeight` rows, starts `initialIndex` rows down, and keeps
 * the position for this `viroTag` across updates and, per route, across
 * navigation, so give it a stable `viroTag`. On ViroCore the same rows scroll in ViroUIScrollView.
 */
export function SpatialScrollView({ children, width, height, itemHeight, initialIndex = 0, label, viroTag, ...transform }: SpatialScrollViewProps): React.ReactElement {
  const { BAR_ZONE, ViroUIScrollView } = require("../../UI/components/ViroUIScrollView") as typeof import("../../UI/components/ViroUIScrollView");
  const { ViroUISlot } = require("../../UI/components/ViroUISlot") as typeof import("../../UI/components/ViroUISlot");
  // A Specs row may hold several columns. Preserve X and Z, and let the kit
  // own vertical placement so the authored row offset isn't applied twice.
  const rows = new Map<number, React.ReactNode[]>();
  React.Children.toArray(children).forEach((child, i) => {
    const pos = React.isValidElement<PremiumBaseProps>(child) ? child.props.position : undefined;
    const y = pos?.[1] ?? height / 2 - (i + 0.5) * itemHeight;
    const index = Math.max(0, Math.round((height / 2 - y) / itemHeight - 0.5));
    const row = rows.get(index) ?? [];
    row.push(<ViroNode key={React.isValidElement(child) ? child.key ?? i : i}
      position={[0, pos ? -y : 0, 0]}>{child}</ViroNode>);
    rows.set(index, row);
  });
  return (
    <ViroNode viroTag={viroTag} accessibilityLabel={label} {...transform}>
      <ViroUIScrollView width={width + BAR_ZONE} x={BAR_ZONE / 2} gap={0}
        height={height} initialOffset={initialIndex * itemHeight}>
        {Array.from(rows.keys()).sort((a, b) => a - b).map(index => (
          <ViroUISlot key={index} height={itemHeight} width={width}>{rows.get(index)}</ViroUISlot>
        ))}
      </ViroUIScrollView>
    </ViroNode>
  );
}
