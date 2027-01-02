import * as React from "react";
import { AppState } from "react-native";
import { ViroNode } from "./ViroNode";
import { ViroQuad } from "./ViroQuad";
import { useCanvasPanel } from "./CanvasPanel/useCanvasPanel";
import {
  requireNitroCanvas,
  type HtmlCanvasProducer,
  type HtmlCanvasVideo,
  type HtmlMesh,
  type HtmlMeshRouter,
  type HtmlRay,
} from "./CanvasPanel/nitroCanvas";

type Vec3 = readonly [number, number, number];
type Common = {
  html: string;
  fps?: number;
  video?: HtmlCanvasVideo;
  resolution: { width: number; height: number };
  onMessage?: (value: unknown) => void;
  onError?: (error: Error) => void;
  onReady?: (producer: HtmlCanvasProducer) => void;
  /** Unique registered Viro material name. */
  materialName?: string;
  autoTick?: boolean;
};

function useHtmlSurface(props: Common, panelSize?: { width: number; height: number }) {
  const latest = React.useRef(props);
  latest.current = props;
  const source = React.useMemo(() => ({ html: props.html, fps: props.fps, video: props.video }), [props.html, props.fps, props.video]);
  return useCanvasPanel<HtmlCanvasProducer>({
    resourceKey: source,
    producerFactory: () => new (requireNitroCanvas().HtmlCanvasProducer)({
      ...source,
      onMessage: value => latest.current.onMessage?.(value),
      onError: error => latest.current.onError?.(error),
    }),
    resolution: props.resolution,
    androidRoute: "ahb",
    lightingModel: "Constant",
    blendMode: "None",
    materialName: props.materialName,
    panelSize,
    autoTick: props.autoTick,
    onReady: ({ producer }) => latest.current.onReady?.(producer),
    onError: error => latest.current.onError?.(error),
  });
}

export type ViroHtmlPanelProps = Common & {
  width: number;
  height: number;
  position: [number, number, number];
  rotation?: [number, number, number];
  /** Current world matrix including all parent transforms. */
  world: readonly number[];
  rayForSource?: (source: number) => HtmlRay | null;
};

/** A convenience quad. Use ViroHtmlMeshScreen for an actual GLB material. */
export function ViroHtmlPanel(props: ViroHtmlPanelProps) {
  const state = useHtmlSurface(props, { width: props.width, height: props.height });
  const producer = React.useRef<HtmlCanvasProducer | null>(null);
  producer.current = state?.producer ?? null;
  const pointer = React.useCallback((event: { phase: "down" | "move" | "up" | "cancel"; uv: readonly [number, number] }) => {
    producer.current?.onPointer(event.phase, event.uv[0], event.uv[1]);
  }, []);
  const input = requireNitroCanvas().useCanvasInViroInput({
    size: { width: props.width, height: props.height },
    panelWorld: props.world, rayForSource: props.rayForSource, onPointer: pointer,
  });
  if (!state) return null;
  return <ViroNode position={props.position} rotation={props.rotation}>
    <ViroQuad width={props.width} height={props.height} materials={[state.materialName]}
      {...input} highAccuracyEvents
      dragPlane={{ ...input.dragPlane, planePoint: [...input.dragPlane.planePoint],
        planeNormal: [...input.dragPlane.planeNormal] }} />
  </ViroNode>;
}

export type ViroHtmlMeshRouterHandle = {
  router: HtmlMeshRouter;
  handlers: {
    highAccuracyEvents: true;
    dragTransform: "none";
    onHover: (hovering: boolean, position: Vec3, source: number) => void;
    onClickState: (state: number, position: Vec3, source: number) => void;
    onDrag: (position: Vec3, source: number) => void;
  };
};

/** One router per Viro3DObject, shared by all its HTML screen materials. */
export function useViroHtmlMeshRouter(rayForSource?: (source: number) => HtmlRay | null): ViroHtmlMeshRouterHandle {
  const latestRay = React.useRef(rayForSource);
  latestRay.current = rayForSource;
  const router = React.useMemo(() => new (requireNitroCanvas().CanvasMeshRouter)(
    source => latestRay.current?.(source) ?? null
  ), []);
  React.useEffect(() => {
    const subscription = AppState.addEventListener("change", state => {
      if (state !== "active") router.cancel();
    });
    return () => { subscription.remove(); router.clear(); };
  }, [router]);
  const handlers = React.useMemo(() => ({
    highAccuracyEvents: true as const,
    dragTransform: "none" as const,
    onHover: (hovering: boolean, position: Vec3, source: number) => router.hover(hovering, position, source),
    onClickState: (state: number, position: Vec3, source: number) => router.click(state, position, source),
    onDrag: (_position: Vec3, source: number) => router.drag(source),
  }), [router]);
  return React.useMemo(() => ({ router, handlers }), [router, handlers]);
}

export type ViroHtmlMeshScreenProps = Common & {
  id: string;
  materialName: string;
  router: HtmlMeshRouter;
  /** Static UV triangles in the GLB root's coordinate system. */
  mesh: HtmlMesh;
  world: readonly number[];
  flipV?: boolean;
};

/**
 * Registers a live material for an existing GLB screen. Render this alongside
 * Viro3DObject, and map its model material name to materialName with
 * Viro3DObject.materialOverrides. No extra quad is drawn.
 */
export function ViroHtmlMeshScreen(props: ViroHtmlMeshScreenProps) {
  const latest = React.useRef(props);
  latest.current = props;
  const state = useHtmlSurface(props);
  const { router, id, mesh, flipV } = props;
  React.useEffect(() => {
    if (!state) return;
    return router.register(id, {
      mesh, flipV, world: () => latest.current.world,
      pointer: event => state.producer.onPointer(event.phase, event.uv[0], event.uv[1]),
    });
  }, [router, id, mesh, flipV, state]);
  return null;
}
