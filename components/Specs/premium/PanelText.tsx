import * as React from "react";
import { ViroNode } from "../../ViroNode";
import { TEXT_SCALE } from "../../UI/ViroUIConstants";
import { EM, linesFor } from "../../UI/internal/textMetrics";
import type { ViroSpecsTextRole } from "../core/manifest";
import { ViroText } from "../../ViroText";
import type { PremiumBaseProps } from "./PremiumBaseProps";
import { premiumMeters, premiumTokens } from "./premiumTokens";

/** Props of {@linkcode PanelText}. */
export interface PanelTextProps extends PremiumBaseProps {
  readonly text: string;
  /** Type role. @default "body" */
  readonly role?: ViroSpecsTextRole;
  /** `muted` uses `color.textMuted`. @default "default" */
  readonly tone?: "default" | "muted";
  /** @default 4 for body, 2 for title and label */
  readonly maxLines?: number;
  /** Text box width in meters. Give width and height together. */
  readonly width?: number;
  readonly height?: number;
  /** A registered animation. Keep it at or under 500 ms, EaseInEaseOut (`VS3019`, `VS3020`). */
  readonly animation?: React.ComponentProps<typeof ViroText>["animation"];
}

/**
 * Text sized by role from angular type tokens. The compilers set `fontSize`
 * from the node's real distance so it is never below 1.2 degrees, and the Lens
 * host clamps again at runtime (`VS5022`).
 */
export function PanelText({ text, role = "body", tone = "default", maxLines, width, height, animation, label, viroTag, ...transform }: PanelTextProps): React.ReactElement {
  const { textHeight, ViroUIText } = require("../../UI/components/ViroUIText") as typeof import("../../UI/components/ViroUIText");
  const max = maxLines === 0 ? undefined : maxLines ?? (role === "body" ? 4 : 2);
  const degrees = role === "title" ? premiumTokens.type.titleDeg :
    role === "label" ? premiumTokens.type.labelDeg : premiumTokens.type.bodyDeg;
  const fontSize = premiumMeters(degrees) / (EM * TEXT_SCALE);
  const w = width ?? premiumMeters(20);
  const bold = role === "title";
  const lines = Math.max(1, Math.min(max ?? Infinity, linesFor(text, w, fontSize, bold)));
  const scale = height ? Math.min(1, height / (textHeight({ text, lines, fontSize }) * TEXT_SCALE)) : 1;
  return (
    <ViroNode viroTag={viroTag} accessibilityLabel={label} animation={animation} {...transform}>
      <ViroNode scale={[scale, scale, 1]}>
        <ViroUIText text={text} width={w / scale} fontSize={fontSize} lines={lines} maxLines={max}
          bold={bold} color={tone === "muted" ? premiumTokens.color.textMuted : premiumTokens.color.text} />
      </ViroNode>
    </ViroNode>
  );
}
