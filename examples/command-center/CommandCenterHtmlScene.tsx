import * as React from "react";
import type { ImageSourcePropType } from "react-native";
import { createStore } from "zustand/vanilla";
import { useStore } from "zustand";
import {
  Viro3DObject, ViroAmbientLight, ViroOmniLight, ViroHtmlMeshScreen,
  useViroHtmlMeshRouter,
} from "../../index";
import type { HtmlCanvasProducer, HtmlMesh, HtmlRay } from "../../components/CanvasPanel/nitroCanvas";

const SCREENS = [
  ["navigation", "NAVIGATION"], ["scanners", "SENSOR ARRAY"],
  ["communications", "COMMUNICATIONS"], ["systems", "SYSTEMS"],
  ["alerts", "THREAT MONITOR"], ["doors", "AIRLOCK CONTROL"],
  ["globe", "PLANETARY DISPLAY"], ["auxLeft", "AUXILIARY A"], ["auxRight", "AUXILIARY B"],
] as const;
export type CommandScreenId = (typeof SCREENS)[number][0];
export type CommandScreen = { modelMaterial: string; mesh: HtmlMesh };
export type CommandAction = { type: "alert.toggle" | "door.toggle" | "video.toggle" | "console.select"; screen: CommandScreenId };

function documentFor(id: CommandScreenId, label: string, hasVideo: boolean) {
  const globe = id === "globe";
  const action = id === "alerts" ? "alert.toggle" : id === "doors" ? "door.toggle" :
    globe ? "video.toggle" : "console.select";
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
    <style>
      *{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;overflow:hidden}
      body{font:600 22px system-ui,sans-serif;color:#8cebd7;background:repeating-linear-gradient(0deg,#0a2028 0px,#0a2028 2px,#102d36 3px,#102d36 4px);border:8px solid #1c5860;padding:22px}
      header{display:flex;justify-content:space-between;align-items:center;letter-spacing:.14em;border-bottom:2px solid #398f83;padding-bottom:12px}
      small{color:#62aa9e;font-size:15px} .body{height:65%;display:grid;place-items:center;position:relative;overflow:hidden}
      .scope{width:44%;aspect-ratio:1;border:2px solid #54c9b4;border-radius:50%;background:repeating-radial-gradient(ellipse,#1e574f 0 2px,transparent 3px 22px);box-shadow:0 0 28px #32bfa055}
      .globe{background:repeating-linear-gradient(90deg,transparent 0 12px,#5de5c5 13px 14px),repeating-linear-gradient(0deg,transparent 0 15px,#5de5c5 16px 17px)}
      button{font:inherit;color:#aaf9e8;background:#17463e;border:2px solid #57baa8;border-radius:6px;padding:10px 24px}
      body.alert{border-color:#ff5546;color:#ff9b88}footer{display:flex;justify-content:space-between;align-items:center}
    </style></head><body><header><span>${label}</span><small>COMMAND // ${id.toUpperCase()}</small></header>
    <div class="body">${globe && hasVideo ? "<small>LIVE VIDEO OVERLAY</small>" : '<div class="scope ' + (globe ? "globe" : "") + '"></div>'}</div>
    <footer><small id="status">SYSTEM ONLINE</small><button id="control">ACTIVATE</button></footer>
    <script>
      document.getElementById('control').onclick=function(){nitroCanvas.postMessage({type:'${action}',screen:'${id}'})};
      window.addEventListener('nitrocanvasmessage',function(e){
        document.body.classList.toggle('alert',!!e.detail.alert);
        document.getElementById('status').textContent=e.detail.alert?'DANGER':'SYSTEM ONLINE';
      });
    </script></body></html>`;
}

export type CommandCenterHtmlSceneProps = {
  model: ImageSourcePropType;
  /** Map each exported GLB material name and static extracted mesh to its screen. */
  screens: Record<CommandScreenId, CommandScreen>;
  world: readonly number[];
  position: [number, number, number];
  rotation?: [number, number, number];
  rayForSource?: (source: number) => HtmlRay | null;
  globeVideo?: string;
  doorAnimations?: { open: string; close: string };
  onAction?: (action: CommandAction) => void;
};

/** Nine independent HTML surfaces on one GLB; seven front, two opposite. */
export function CommandCenterHtmlScene(props: CommandCenterHtmlSceneProps) {
  const store = React.useMemo(() => createStore(() => ({
    alert: false, door: false, doorSequence: 0, video: true, ready: {} as Record<string, boolean>,
  })), []);
  const state = useStore(store);
  const { router, handlers } = useViroHtmlMeshRouter(props.rayForSource);
  const producers = React.useRef(new Map<CommandScreenId, HtmlCanvasProducer>());
  const screenDocs = React.useMemo(() => Object.fromEntries(SCREENS.map(([id,label]) =>
    [id, documentFor(id,label,!!props.globeVideo)])) as Record<CommandScreenId,string>, [props.globeVideo]);
  const video = React.useMemo(() => props.globeVideo ? {
    url: props.globeVideo, rect: { x: .22, y: .20, width: .56, height: .55 }, muted: true, loop: true,
  } : undefined, [props.globeVideo]);
  const overrides = React.useMemo(() => Object.fromEntries(SCREENS.map(([id]) =>
    [props.screens[id].modelMaterial, "command_html_" + id])), [props.screens]);
  const handle = (id: CommandScreenId, value: unknown) => {
    if (!value || typeof value !== "object") return;
    const action = value as Partial<CommandAction>;
    if (action.screen !== id || !["alert.toggle","door.toggle","video.toggle","console.select"].includes(action.type ?? "")) return;
    if (action.type === "alert.toggle") {
      const alert = !store.getState().alert;
      store.setState({ alert });
      for (const producer of producers.current.values()) producer.postMessage({ alert });
    } else if (action.type === "door.toggle") {
      store.setState(s => ({ door: !s.door, doorSequence: s.doorSequence + 1 }));
    } else if (action.type === "video.toggle") {
      const playing = !store.getState().video;
      store.setState({ video: playing }); producers.current.get("globe")?.setVideoPlaying(playing);
    }
    props.onAction?.(action as CommandAction);
  };
  return <>
    <ViroAmbientLight color={state.alert ? "#ff5c4e" : "#88cbbb"} intensity={250} />
    <ViroOmniLight position={props.position} color={state.alert ? "#ff3220" : "#53d9bb"} intensity={state.alert ? 900 : 250} />
    {SCREENS.map(([id]) => <ViroHtmlMeshScreen key={id} id={id} router={router}
      mesh={props.screens[id].mesh} world={props.world} materialName={"command_html_" + id}
      html={screenDocs[id]} resolution={{ width: 768, height: 384 }} fps={id === "globe" ? 24 : 6}
      video={id === "globe" ? video : undefined}
      onMessage={value => handle(id,value)}
      onReady={producer => {
        producers.current.set(id, producer);
        store.setState(s => ({ ready: { ...s.ready, [id]: true } }));
      }} />)}
    {SCREENS.every(([id]) => state.ready[id]) && <Viro3DObject
      source={props.model} type="GLB" position={props.position} rotation={props.rotation}
      materialOverrides={overrides} {...handlers}
      animation={props.doorAnimations && state.doorSequence ? {
        name: state.door ? props.doorAnimations.open : props.doorAnimations.close,
        run: true, loop: false,
      } : undefined} />}
  </>;
}
