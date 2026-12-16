import * as React from "react";
import { PanelText } from "./PanelText";
import { ViroNode } from "../../ViroNode";
import type { PremiumBaseProps } from "./PremiumBaseProps";
import { premiumMeters, premiumTokens } from "./premiumTokens";

/** Props of {@linkcode SpatialPanel}. */
export interface SpatialPanelProps extends PremiumBaseProps {
  /** Title drawn at `type.title`. */
  readonly title?: string;
  /** Width in meters. @default 20 degrees at 1.5 m (0.53 m) */
  readonly width?: number;
  /** Height in meters. @default 12 degrees at 1.5 m */
  readonly height?: number;
  readonly children?: React.ReactNode;
}

/**
 * A dark, mostly opaque panel with a border and padding from the spatial
 * tokens. In a Specs scene it compiles to a `panel` node with a
 * `spatial-panel` component; the Lens host draws the surface. It faces the
 * wearer when placed and does not billboard.
 */
export function SpatialPanel({ title, width, height, children, label, viroTag, ...transform }: SpatialPanelProps): React.ReactElement {
  // The portable compiler imports these component identities without rendering them.
  // Register ViroUI materials only when a Viro host renders the component.
  const { ViroUICard } = require("../../UI/components/ViroUICard") as typeof import("../../UI/components/ViroUICard");
  const { ViroUIPanel } = require("../../UI/components/ViroUIPanel") as typeof import("../../UI/components/ViroUIPanel");
  const { ViroUISlot } = require("../../UI/components/ViroUISlot") as typeof import("../../UI/components/ViroUISlot");
  const w = width ?? premiumMeters(20);
  const h = height ?? premiumMeters(12);
  const nested = React.useContext(InsideCard);
  const [size, setSize] = React.useState<[number, number]>();
  React.useEffect(() => setSize(undefined), [w, h]);
  const scale = size ? Math.min(size[0] / w, size[1] / h) : 1;
  const content = (
    <InsideCard.Provider value>
      <ViroUISlot height={h}>
        <ViroNode scale={[scale, scale, scale]}>
          {title !== undefined && (
            <PanelText role="title" text={title} maxLines={1}
              position={[0, h / 2 - premiumMeters(premiumTokens.space.mdDeg + premiumTokens.type.titleDeg / 2), 0.001]}
              width={w - 2 * premiumMeters(premiumTokens.space.mdDeg)}
              height={premiumMeters(premiumTokens.type.titleDeg * premiumTokens.type.lineHeight)} />
          )}
          {children}
        </ViroNode>
      </ViroUISlot>
    </InsideCard.Provider>
  );
  return (
    <ViroNode viroTag={viroTag} accessibilityLabel={label} {...transform}>
      {nested ? <ViroUIPanel width={w} height={h}>{content}</ViroUIPanel> : (
        <ViroUICard width={w} height={h} movable resizable billboard={false}
          minWidth={Math.min(w, premiumMeters(12))} onResize={(x, y) => setSize([x, y])}>
          {content}
        </ViroUICard>
      )}
    </ViroNode>
  );
}

const InsideCard = React.createContext(false);
