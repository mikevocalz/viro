import * as React from "react";
import { measure } from "../../UI/internal/layout";
import { BUTTON_H } from "../../UI/ViroUIConstants";
import { PanelText } from "./PanelText";
import type { ViroSpecsButtonAuthoredState } from "../core/manifest";
import { ViroNode } from "../../ViroNode";
import type { PremiumBaseProps } from "./PremiumBaseProps";
import { premiumMeters, premiumTokens } from "./premiumTokens";

/** Props of {@linkcode PanelButton}. */
export interface PanelButtonProps extends PremiumBaseProps {
  /** Visible text and accessible name. Required. */
  readonly label: string;
  /**
   * App-controlled state. Hover and pressed come from the host.
   * @default "idle"
   */
  readonly state?: ViroSpecsButtonAuthoredState;
  /** Short reason shown under the button in the `error` state (see `docs/ux/copy.md`). */
  readonly errorMessage?: string;
  /** Fires on release inside the target. Not called while `disabled` or `loading`. */
  readonly onPress?: () => void;
  readonly onHover?: (isHovering: boolean) => void;
  /** Width in meters. @default fitted to the label */
  readonly width?: number;
  readonly height?: number;
  /** Content drawn on the button face, such as a PanelImage on a list card. */
  readonly children?: React.ReactNode;
}

/**
 * Button with the seven token states from `docs/ux/spatial-tokens.md`:
 * idle, hover, pressed, selected, disabled, loading and error. The app sets
 * idle, selected, disabled, loading and error through `state`; the host
 * drives hover and pressed from interaction phases.
 */
export function PanelButton({ label, state = "idle", errorMessage, onPress, onHover, width, height, children, viroTag, ...transform }: PanelButtonProps): React.ReactElement {
  const { ViroUIButton } = require("../../UI/components/ViroUIButton") as typeof import("../../UI/components/ViroUIButton");
  const labelHeight = premiumMeters(premiumTokens.type.labelDeg);
  const h = height ?? labelHeight * premiumTokens.type.lineHeight + 2 * premiumMeters(premiumTokens.space.smDeg);
  const w = width ?? Math.max(h * 2.5, label.length * 0.55 * labelHeight + 2 * premiumMeters(premiumTokens.space.mdDeg));
  const inert = state === "disabled" || state === "loading";
  const caption = state === "loading" ? "Working" : state === "selected" ? label + " ✓" : state === "error" ? "! " + label : label;
  const tone = state === "error" ? "danger" : state === "selected" ? "primary" : "secondary";
  if (!(w > 0 && h > 0)) return <></>;
  const press = () => { if (!inert) onPress?.(); };
  const scale = Math.min(h / BUTTON_H, w / measure(<ViroUIButton label={caption} onPress={press} />)[0]);
  return (
    <ViroNode viroTag={viroTag} accessibilityLabel={label} {...transform}>
      <ViroNode scale={[scale, scale, 1]}>
        <ViroUIButton label={caption} width={w / scale} tone={tone} disabled={inert}
          onPress={press} onHover={inert ? undefined : onHover}>
          {children && <ViroNode scale={[1 / scale, 1 / scale, 1]}>{children}</ViroNode>}
        </ViroUIButton>
      </ViroNode>
      {state === "error" && errorMessage !== undefined && (
        <PanelText text={errorMessage} role="label" position={[0, -h, 0.001]}
          width={w * 2} height={labelHeight * premiumTokens.type.lineHeight * 2} />
      )}
    </ViroNode>
  );
}
