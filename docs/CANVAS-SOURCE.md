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

iOS has one path. `VRTMaterialManager` hands a canvasSource value to
`VRTCanvasSourceTexture`, which builds the texture in lookup mode from the id;
the producer owns the IOSurface.

The lookup handle is the `NitroCanvasSharedTextureHandle` v2 struct from
`nitro-canvas-in-Vision/cpp/NitroCanvasSharedTextureABI.h`. virocore carries a
byte-identical copy. Update both together when the ABI changes.

## Status on this branch

The lookup mode calls a renderer API that the virocore 3.3.0 sync is adding.
Its signature is assumed and sits behind one function per platform, each marked
`TODO(virocore-3.3.0): signature`:

- Android: `CanvasSourceBridge.forNitroSurface`, calling
  `ExternalSurfaceTexture.forNitroSurface(ViroContext, int surfaceId, int width, int height)`.
- iOS: `VRTForNitroSurface` in `ios/ViroReact/Modules/VRTCanvasSourceTexture.mm`,
  calling `VROExternalSurfaceTexture::forNitroSurface(surfaceId, width, height)`.
  With a ViroKit that lacks `VROExternalSurfaceTexture.h` it returns nullptr and
  the material manager logs an error instead of drawing.

The renderer AARs, the compile jar and the iOS archive in this branch predate
that API. The bridge compiles against them only once the virocore 3.3.0
binaries are dropped in. On iOS, `libViroReact.a` has to be rebuilt before the
new source runs at all, because the pod compiles no bridge sources while the
archive is present.
