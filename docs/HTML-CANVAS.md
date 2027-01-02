# Native HTML canvas on GLB meshes

Install the coordinated [Nitro HTML canvas PR](https://github.com/mikevocalz/nitro-canvas-in-Vision/pull/6)
in the host and rebuild the native app. The adapter uses ViroCore's existing v2
shared-texture ABI; no renderer patch or floating UI panel is required.

1. Extract each static screen node's triangles and UVs from the same GLB using
   the Nitro package's scripts/extract-canvas-mesh.mjs script.
2. Create one useViroHtmlMeshRouter for the model, spread its handlers onto
   Viro3DObject, and map original model material names to unique registered
   names with materialOverrides.
3. Render one ViroHtmlMeshScreen per material. Supply the extracted mesh and
   current model-root world matrix, including parent transforms. Set flipV
   if required by the model's texture convention.
4. Supply rayForSource for curved-mesh dragging. Viro's drag destination is
   not a UV hit. Gestures cancel safely if a live ray is unavailable.
5. On controller or hand-tracking disconnect, call `router.cancelSource(source)`.
   The router releases all captures and hovers when the app backgrounds. Different
   sources may operate different screens, but a screen has only one owner.

The command-center example shows seven front screens and two auxiliary
screens on one GLB, message-driven danger lighting, optional door animations
and a native video layer on the globe. Supply the actual GLB, nine material
names and mesh JSONs, world transform, controller rays, animation names and an
HTTPS video URL. The example does not include a Power Rangers model or footage.

For a flat convenience panel, use ViroHtmlPanel with the same HTML and a
world matrix matching its position and rotation. It creates a quad; use the
mesh adapter when the screen is part of the model.

## Limits

The Nitro producer uses native WebView snapshots and a GPU upload, not the
browser's experimental zero-copy HTML-in-Canvas API. A separate native video
layer avoids relying on WebView snapshots for unprotected video. Protected
streams, WebGL, keyboard/IME and trusted browser gestures are not guaranteed.
Video placement is a normalized rectangle, not automatic CSS layout. Pause
hidden screens, use low resolutions and fps, and validate sustained performance
on each headset. Use only host-controlled HTML and HTTPS video URLs. Validate
every message before triggering scene actions.

Contract tests and native smoke builds do not prove Vision Pro, Quest or PICO
input, video playback or frame pacing. Those require device acceptance.
