import type { ViroHandle, ViroWebRenderer } from "@reactvision/viro-web-renderer";

type Vec3 = [number, number, number];
type ScrollHandler = (source: number, delta: Vec3) => void;

/** Viro's OnScroll event action id. The npm renderer's ViroEventAction has no member for it. */
export const VIRO_SCROLL_ACTION = 7;

type ScrollModule = {
  viroOnTouch?: (action: number, x: number, y: number) => void;
  viroOnScroll?: (x: number, y: number) => void;
};

type Dispatch = (
  handle: ViroHandle,
  action: number,
  source: number,
  intArg: number,
  position: Vec3,
  posCount: number
) => void;

type ScrollState = {
  handlers: Map<ViroHandle, ScrollHandler>;
  detach: () => void;
};

const installed = new WeakMap<ViroWebRenderer, ScrollState>();

/** True when the loaded WASM renderer exports the wheel entry point. */
export function supportsWebScroll(renderer: ViroWebRenderer): boolean {
  const module = renderer.wasmModule as unknown as ScrollModule;
  return typeof module.viroOnScroll === "function" && typeof module.viroOnTouch === "function";
}

/**
 * Adds OnScroll to a renderer without replacing its WASM event callback. The
 * renderer routes every native event through its own dispatchEvent, which
 * knows click, hover, pinch, rotate and fuse but not scroll. This wraps that
 * method on the instance, handles action 7 and passes everything else through,
 * so the renderer's own gestures keep working.
 */
function install(renderer: ViroWebRenderer): ScrollState {
  const existing = installed.get(renderer);
  if (existing) return existing;

  const handlers = new Map<ViroHandle, ScrollHandler>();
  const target = renderer as unknown as { dispatchEvent?: Dispatch };
  const ownDispatch = Object.getOwnPropertyDescriptor(renderer, "dispatchEvent");
  const original = target.dispatchEvent?.bind(renderer);
  const cleanups: Array<() => void> = [];

  if (original) {
    target.dispatchEvent = (handle, action, source, intArg, position, posCount) => {
      if (action === VIRO_SCROLL_ACTION) {
        handlers.get(handle)?.(source, position);
        return;
      }
      original(handle, action, source, intArg, position, posCount);
    };
    cleanups.push(() => {
      if (ownDispatch) Object.defineProperty(renderer, "dispatchEvent", ownDispatch);
      else delete (target as Record<string, unknown>).dispatchEvent;
    });
  }

  // Refresh the hit ray at the pointer first, so the scroll reaches the node
  // under the cursor rather than the one last clicked.
  const module = renderer.wasmModule as unknown as ScrollModule;
  const canvas = renderer.canvasElement;
  if (module.viroOnScroll && module.viroOnTouch && canvas) {
    const onWheel = (event: WheelEvent) => {
      if (handlers.size === 0) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const x = (event.clientX - rect.left) * (canvas.width / rect.width);
      const y = (event.clientY - rect.top) * (canvas.height / rect.height);
      module.viroOnTouch?.(1, x, y);
      module.viroOnScroll?.(event.deltaX, event.deltaY);
      event.preventDefault();
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    cleanups.push(() => canvas.removeEventListener("wheel", onWheel));
  }

  const state: ScrollState = {
    handlers,
    detach: () => {
      for (const cleanup of cleanups.splice(0)) cleanup();
      handlers.clear();
    },
  };
  installed.set(renderer, state);
  return state;
}

/** Registers a node's onScroll. Returns the function that removes it. */
export function addWebScrollHandler(
  renderer: ViroWebRenderer,
  handle: ViroHandle,
  handler: ScrollHandler
): () => void {
  const state = install(renderer);
  state.handlers.set(handle, handler);
  return () => {
    if (state.handlers.get(handle) === handler) state.handlers.delete(handle);
  };
}

/** Removes the wheel listener and the dispatch wrapper. Called when the renderer is torn down. */
export function uninstallWebScroll(renderer: ViroWebRenderer): void {
  const state = installed.get(renderer);
  if (!state) return;
  installed.delete(renderer);
  state.detach();
}
