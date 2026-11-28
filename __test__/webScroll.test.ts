/**
 * @jest-environment jsdom
 */
import {
  addWebScrollHandler,
  supportsWebScroll,
  uninstallWebScroll,
  VIRO_SCROLL_ACTION,
} from "../components/Web/viroWebScroll";

type Dispatch = (
  handle: number,
  action: number,
  source: number,
  intArg: number,
  position: [number, number, number],
  posCount: number
) => void;

class FakeRenderer {
  canvasElement = document.createElement("canvas");
  received: Array<[number, number]> = [];
  wasmModule = {
    viroOnTouch: jest.fn(),
    viroOnScroll: jest.fn(),
  };
  // Stands in for ViroWebRenderer's private dispatchEvent, on the prototype.
  dispatchEvent(handle: number, action: number) {
    this.received.push([handle, action]);
  }
}

const asRenderer = (fake: FakeRenderer) => fake as never;
const dispatch = (fake: FakeRenderer): Dispatch =>
  (fake as unknown as { dispatchEvent: Dispatch }).dispatchEvent.bind(fake);

describe("web onScroll", () => {
  it("delivers action 7 to the node and passes every other action to the renderer", () => {
    const fake = new FakeRenderer();
    const onScroll = jest.fn();
    addWebScrollHandler(asRenderer(fake), 5, onScroll);

    dispatch(fake)(5, VIRO_SCROLL_ACTION, 2, 0, [0, 12, 0], 3);
    dispatch(fake)(5, 10, 2, 1, [1.5, 0, 0], 3);

    expect(onScroll).toHaveBeenCalledWith(2, [0, 12, 0]);
    expect(fake.received).toEqual([[5, 10]]);
  });

  it("feeds a wheel event into the WASM scroll entry point at the pointer", () => {
    const fake = new FakeRenderer();
    addWebScrollHandler(asRenderer(fake), 5, jest.fn());
    fake.canvasElement.width = 200;
    fake.canvasElement.height = 100;
    fake.canvasElement.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 100, height: 50 }) as DOMRect;

    const wheel = new WheelEvent("wheel", { clientX: 10, clientY: 20, deltaY: 3, cancelable: true });
    fake.canvasElement.dispatchEvent(wheel);

    expect(fake.wasmModule.viroOnTouch).toHaveBeenCalledWith(1, 20, 40);
    expect(fake.wasmModule.viroOnScroll).toHaveBeenCalledWith(0, 3);
    expect(wheel.defaultPrevented).toBe(true);
  });

  it("restores the renderer's own dispatch and listener on uninstall", () => {
    const fake = new FakeRenderer();
    const onScroll = jest.fn();
    addWebScrollHandler(asRenderer(fake), 5, onScroll);
    uninstallWebScroll(asRenderer(fake));

    expect(Object.prototype.hasOwnProperty.call(fake, "dispatchEvent")).toBe(false);
    dispatch(fake)(5, VIRO_SCROLL_ACTION, 2, 0, [0, 1, 0], 3);
    expect(onScroll).not.toHaveBeenCalled();
    fake.canvasElement.dispatchEvent(new WheelEvent("wheel", { deltaY: 1 }));
    expect(fake.wasmModule.viroOnScroll).not.toHaveBeenCalled();
  });

  it("reports a renderer without viroOnScroll as unsupported", () => {
    const fake = new FakeRenderer();
    (fake.wasmModule as { viroOnScroll?: unknown }).viroOnScroll = undefined;
    expect(supportsWebScroll(asRenderer(fake))).toBe(false);
  });
});
