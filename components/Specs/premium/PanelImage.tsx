import * as React from "react";
import { ViroNode } from "../../ViroNode";
import type { ImageSourcePropType } from "react-native";
import type { PremiumBaseProps } from "./PremiumBaseProps";

/** Props of {@linkcode PanelImage}. */
export interface PanelImageProps extends PremiumBaseProps {
  readonly source: ImageSourcePropType;
  /** Width in meters. Give width and height together. */
  readonly width?: number;
  readonly height?: number;
}

/**
 * Image with `radius.card` corners. When the asset is missing on Specs the
 * host shows a `color.placeholder` box at these extents and reports `VS5003`,
 * labelled "{label}, didn't load".
 */
export function PanelImage({ source, width, height, label, viroTag, ...transform }: PanelImageProps): React.ReactElement {
  const { ViroUIImage } = require("../../UI/components/ViroUIImage") as typeof import("../../UI/components/ViroUIImage");
  return (
    <ViroNode viroTag={viroTag} accessibilityLabel={label} {...transform}>
      <ViroUIImage source={source} width={width ?? 1} height={height ?? 1} />
    </ViroNode>
  );
}
