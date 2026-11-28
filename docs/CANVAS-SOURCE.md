# canvasSource textures

`ViroGpuPanel`, `ViroThreeJSPanel` and `ViroRivePanel` draw through
`nitro-canvas-in-Vision`. Each panel creates a `CanvasSurface` and registers a
material whose `diffuseTexture` is a canvasSource value:

```ts
{ canvasSource: surface.id, width: surface.width, height: surface.height,
  cornerRadius?, panelWidth?, panelHeight? }
```

`useCanvasPanel` builds this value. nitro-canvas-in-Vision rive.5 returns only
`{ canvasSource: id }` from `canvasSource(surface)`, so the hook adds `width` and
`height` from the surface. Both native bridges reject a value without them. The
texture is supported on `diffuseTexture` only.

## How the texture gets its pixels

The Android bridge (`CanvasSourceBridge`, `CanvasSourceMode`) checks which
nitro-canvas-in-Vision classes the app ships and picks one of three modes:

| App ships | Mode | Who owns the buffer |
| --- | --- | --- |
| `CanvasSourceSurfaces` (rive.4 and older) | `LEGACY_NITRO_SURFACE` | Viro. Its `ExternalSurfaceTexture` Surface goes to the producer by reflection and to `CanvasSurfaces`. |
| `HybridCanvasSurfaceFactory` without `CanvasSourceSurfaces` (rive.5 and later) | `NITRO_LOOKUP` | The producer. It allocates the AHardwareBuffer; the renderer finds it from the surface id through `nitro_canvas_lookup_v2`. |
| Neither | `REGISTRY_SURFACE` | Viro. The Surface goes only to `CanvasSurfaces`, for native producers. |

When both classes are present the legacy mode wins: a rive.4 producer renders
into the Viro-owned Surface, and a lookup by id would find no buffer.

In lookup mode the bridge calls
`ExternalSurfaceTexture.createForNitroCanvasSurface(context, surfaceId, width, height)`.
The texture has no Surface and fires no SurfaceListener; corner radius and
premultiplied alpha apply as in the Surface modes. If
`ExternalSurfaceTexture.isNitroCanvasLookupAvailable()` is false when the
texture is created (nitro-canvas-in-Vision not loaded yet), the bridge logs one
warning and creates the texture anyway: the renderer retries the lookup on a
backoff.

iOS has one path. `VRTMaterialManager` hands a canvasSource value to
`VRTCanvasSourceTexture`, which calls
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
