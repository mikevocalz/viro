/** @jest-environment jsdom */
import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";

const mockPointer = jest.fn();
const mockUnregister = jest.fn();
const mockRegister = jest.fn((_key: string, _target: { pointer: (e: unknown) => void }) => mockUnregister);
const mockHover = jest.fn(), mockClick = jest.fn(), mockDrag = jest.fn(), mockClear = jest.fn();
const mockCancel = jest.fn(), mockCancelSource = jest.fn(), mockRemoveAppState = jest.fn();
const mockAppState = jest.fn((_event: string, _listener: (state: string) => void) => ({ remove: mockRemoveAppState }));
jest.mock("react-native", () => ({
  AppState: { addEventListener: (...args: Parameters<typeof mockAppState>) => mockAppState(...args) },
}));
jest.mock("../components/CanvasPanel/nitroCanvas", () => ({
  requireNitroCanvas: () => ({
    CanvasMeshRouter: class {
      register = mockRegister; hover = mockHover; click = mockClick; drag = mockDrag;
      cancel = mockCancel; cancelSource = mockCancelSource; clear = mockClear;
    },
    HtmlCanvasProducer: class {},
    useCanvasInViroInput: () => ({ dragPlane: { planePoint: [0,0,0], planeNormal: [0,0,1] } }),
  }),
}));
jest.mock("../components/CanvasPanel/useCanvasPanel", () => ({
  useCanvasPanel: () => ({ producer: { onPointer: mockPointer }, materialName: "screen" }),
}));
jest.mock("../components/ViroNode", () => ({ ViroNode: () => null }));
jest.mock("../components/ViroQuad", () => ({ ViroQuad: () => null }));
import { ViroHtmlMeshScreen, useViroHtmlMeshRouter } from "../components/ViroHtmlCanvas";

const mesh = { positions: [0,0,0,1,0,0,0,1,0], uvs: [0,0,1,0,0,1], indices: [0,1,2] };
const world = [1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];

test("registers GLB screen input and releases it on unmount", () => {
  const router = { register: mockRegister } as any;
  const root = createRoot(document.createElement("div"));
  act(() => root.render(<ViroHtmlMeshScreen id="nav" materialName="nav" router={router}
    mesh={mesh} world={world} html="<button>Go</button>" resolution={{width:512,height:256}} />));
  expect(mockRegister).toHaveBeenCalledTimes(1);
  mockRegister.mock.calls[0][1].pointer({phase:"down",uv:[.25,.5]});
  expect(mockPointer).toHaveBeenCalledWith("down",.25,.5);
  act(() => root.unmount());
  expect(mockUnregister).toHaveBeenCalled();
});

test("routes one model's events and clears on unmount", () => {
  let handle: ReturnType<typeof useViroHtmlMeshRouter> | undefined;
  function Host() { handle=useViroHtmlMeshRouter(); return null; }
  const root=createRoot(document.createElement("div"));
  act(() => root.render(<Host />));
  handle!.handlers.onHover(true,[1,2,3],7);
  handle!.handlers.onClickState(1,[1,2,3],7);
  handle!.handlers.onDrag([1,2,3],7);
  expect(mockHover).toHaveBeenCalledWith(true,[1,2,3],7);
  expect(mockClick).toHaveBeenCalledWith(1,[1,2,3],7);
  expect(mockDrag).toHaveBeenCalledWith(7);
  handle!.router.cancelSource(7);
  expect(mockCancelSource).toHaveBeenCalledWith(7);
  const listener = mockAppState.mock.calls[mockAppState.mock.calls.length - 1][1];
  listener("background");
  expect(mockCancel).toHaveBeenCalled();
  act(() => root.unmount());
  expect(mockClear).toHaveBeenCalled();
  expect(mockRemoveAppState).toHaveBeenCalled();
});
