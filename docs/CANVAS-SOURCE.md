# canvasSource textures

`ViroGpuPanel`, `ViroThreeJSPanel` and `ViroRivePanel` draw through
`nitro-canvas-in-Vision`. Each panel creates a `CanvasSurface` and registers a
material whose `diffuseTexture` is a canvasSource value:

```ts
{ canvasSource: surface.id, width: surface.width, height: surface.height,
  producer: "nitro", cornerRadius?, panelWidth?, panelHeight? }
```

`useCanvasPanel` builds this value (`canvasTextureValue`). nitro-canvas-in-Vision
rive.5 returns only `{ canvasSource: id }` from `canvasSource(surface)`, so the
hook adds `width` and `height` from the surface. Both native bridges reject a
value without them. The texture is supported on `diffuseTexture` only.

`producer: "nitro"` says a Nitro CanvasSurface backs the id. A native producer
that renders into the Viro-owned Surface it gets from `CanvasSurfaces` (the
viro-external whiteboard and native Rive panels) leaves the key out. Both
bridges reject any other value of `producer`, and a `producer` that is not a
string.

## How the texture gets its pixels

The Android bridge (`CanvasSourceBridge`, `CanvasSourceMode`) picks one of
three modes for each canvasSource value, from its `producer` tag and, for a
Nitro value, the nitro-canvas-in-Vision classes the app ships:

| Value | App ships | Mode | Who owns the buffer |
| --- | --- | --- | --- |
| no `producer` | anything | `REGISTRY_SURFACE` | Viro. The Surface goes only to `CanvasSurfaces`, for native producers. |
| `producer: "nitro"` | `CanvasSourceSurfaces` (rive.4 and older) | `LEGACY_NITRO_SURFACE` | Viro. Its `ExternalSurfaceTexture` Surface goes to the producer by reflection and to `CanvasSurfaces`. |
| `producer: "nitro"` | no `CanvasSourceSurfaces` (rive.5 and later) | `NITRO_LOOKUP` | The producer. It allocates the AHardwareBuffer; the renderer finds it from the surface id through `nitro_canvas_lookup_v2`. |

For a Nitro value the legacy mode wins when `CanvasSourceSurfaces` is present:
a rive.4 producer renders into the Viro-owned Surface, and a lookup by id would
find no buffer.

3.3.0-moyo.0 chose the mode once per app from class presence. An app that
shipped rive.5 sent every value to `NITRO_LOOKUP`, including the untagged
values of native producers, which then never got a Surface and drew blank
panels. 3.3.0-moyo.1 decides per value.

In lookup mode the bridge calls
`ExternalSurfaceTexture.createForNitroCanvasSurface(context, surfaceId, width, height)`.
The texture has no Surface and fires no SurfaceListener; corner radius and
premultiplied alpha apply as in the Surface modes. If
`ExternalSurfaceTexture.isNitroCanvasLookupAvailable()` is false when the
texture is created (nitro-canvas-in-Vision not loaded yet), the bridge logs one
warning and creates the texture anyway: the renderer retries the lookup on a
backoff.

iOS has one path, for Nitro values only. `VRTMaterialManager` hands a
canvasSource value to `VRTCanvasSourceTexture`. A value without
`producer: "nitro"` is refused with an error: iOS has no `CanvasSurfaces`
registry, so no native producer could fill it. For a Nitro value it calls
`VROExternalSurfaceTexture::createForNitroCanvasSurface(surfaceId, width, height)`;
the producer owns the IOSurface. The texture only updates while it is attached
to a frame synchronizer, so the material keeps it and every `VRTNode` that
gets a render context attaches it (`attachToFrameSynchronizer`). The material
wrapper detaches it when the material is deleted or reloaded. The same
one-time warning applies when `VRONitroCanvasLookup::isAvailable()` is false.

On iOS the bridge sources run from the prebuilt `ios/dist/lib/ViroReact.xcframework`,
so a change to them needs a rebuild of that archive from `ios/ViroReact.xcodeproj`.

The lookup handle is the `NitroCanvasSharedTextureHandle` v2 struct from
`nitro-canvas-in-Vision/cpp/NitroCanvasSharedTextureABI.h`. virocore carries a
byte-identical copy. Update both together when the ABI changes.
