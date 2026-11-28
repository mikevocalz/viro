package com.viromedia.bridge.module;

import android.view.Surface;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.ReadableType;
import com.viro.core.ExternalSurfaceTexture;
import com.viro.core.ViroContext;
import com.viromedia.bridge.canvas.CanvasSurfaces;
import java.lang.reflect.Method;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Owns the renderer texture behind a {@code canvasSource} material. {@link CanvasSourceMode}
 * picks how the texture gets its pixels from the value's {@code producer} tag:
 *
 * <ul>
 *   <li>Surface modes: the texture owns a Surface, published through {@link CanvasSurfaces}.
 *       An untagged value (a native producer) always gets this. A {@code producer: "nitro"}
 *       value in an app that still ships nitro-canvas-in-Vision rive.4 or older also hands
 *       it to that package's CanvasSourceSurfaces class, found by reflection.</li>
 *   <li>Lookup mode ({@code producer: "nitro"} with rive.5 and later): the producer owns the AHardwareBuffer and the
 *       renderer resolves it from the surface id through {@code nitro_canvas_lookup_v2}.
 *       There is no Surface to offer, so the offer and publish code below never runs.</li>
 * </ul>
 *
 * <p>Locking: the monitor guards only this object's fields. Registry and Nitro calls run
 * listener callbacks, so they are made after the monitor is released; otherwise a slow
 * listener would block create() and dispose() on other threads, and a listener that touched
 * this bridge from another thread would deadlock against it.
 *
 * <p>Offers arrive from the render thread (ExternalSurfaceTexture's listener) and from create(),
 * which repeats the Surface the render thread already set. Two offers of different Surfaces
 * therefore never run at the same time, so publishes cannot reach the registry out of order.
 */
final class CanvasSourceBridge {
    private static final AtomicBoolean sLookupUnavailableLogged = new AtomicBoolean();
    private final CanvasSourceMode mode;
    private final int id;
    private final int width;
    private final int height;
    private final CanvasSourceStyle style;
    // Both null when nitro-canvas-in-Vision is not installed.
    private final Method provide;
    private final Method revoke;
    private ExternalSurfaceTexture texture;
    // The Surface most recently accepted by offer(), published or being published.
    private Surface offered;
    // offer() calls between accepting a Surface and finishing its publish.
    private int publishing;
    private boolean disposed;

    static boolean isSource(ReadableMap source) {
        return source != null && source.hasKey("canvasSource");
    }

    /**
     * @param source    the {@code canvasSource} texture value
     * @param blendMode the material's {@code blendMode}, or null when unset. PremultiplyAlpha
     *                  tells the renderer that the producer writes premultiplied alpha.
     */
    CanvasSourceBridge(ReadableMap source, String blendMode) {
        this(source, blendMode, CanvasSourceMode.select(CanvasSourceMode.CLASS_FOR_NAME,
                optionalString(source, "producer")));
    }

    CanvasSourceBridge(ReadableMap source, String blendMode, CanvasSourceMode mode) {
        this.mode = mode;
        id = positiveInt(source, "canvasSource");
        width = positiveInt(source, "width");
        height = positiveInt(source, "height");
        style = CanvasSourceStyle.of(blendMode, optionalNumber(source, "cornerRadius"),
                optionalNumber(source, "panelWidth"), optionalNumber(source, "panelHeight"));
        Method provideMethod = null;
        Method revokeMethod = null;
        Class<?> producer = null;
        if (mode == CanvasSourceMode.LEGACY_NITRO_SURFACE) {
            try {
                producer = Class.forName(CanvasSourceMode.LEGACY_PRODUCER);
            } catch (ClassNotFoundException error) {
                throw new IllegalStateException("canvasSource mode " + mode + " needs "
                        + CanvasSourceMode.LEGACY_PRODUCER, error);
            }
        }
        if (producer != null) {
            try {
                provideMethod = producer.getMethod("provideSurface", int.class, Surface.class,
                        int.class, int.class);
                revokeMethod = producer.getMethod("revokeSurface", int.class, Surface.class);
            } catch (NoSuchMethodException error) {
                throw new IllegalStateException("nitro-canvas-in-Vision is installed but its "
                        + "CanvasSourceSurfaces lacks provideSurface/revokeSurface", error);
            }
        }
        provide = provideMethod;
        revoke = revokeMethod;
    }

    private static int positiveInt(ReadableMap source, String key) {
        if (!source.hasKey(key) || source.isNull(key)
                || source.getType(key) != ReadableType.Number) {
            throw new IllegalArgumentException("canvasSource requires numeric " + key);
        }
        double value = source.getDouble(key);
        if (!Double.isFinite(value) || value < 1 || value > Integer.MAX_VALUE
                || value != Math.floor(value)) {
            throw new IllegalArgumentException("canvasSource " + key + " must be a positive integer");
        }
        return (int) value;
    }

    private static String optionalString(ReadableMap source, String key) {
        if (!source.hasKey(key) || source.isNull(key)) return null;
        if (source.getType(key) != ReadableType.String) {
            throw new IllegalArgumentException("canvasSource " + key + " must be a string");
        }
        return source.getString(key);
    }

    private static Double optionalNumber(ReadableMap source, String key) {
        if (!source.hasKey(key) || source.isNull(key)) return null;
        if (source.getType(key) != ReadableType.Number) {
            throw new IllegalArgumentException("canvasSource " + key + " must be a number");
        }
        return source.getDouble(key);
    }

    ExternalSurfaceTexture create(ViroContext context) {
        ExternalSurfaceTexture created;
        synchronized (this) {
            if (disposed) throw new IllegalStateException("canvasSource is disposed");
            if (texture != null) return texture;
            texture = mode.ownsSurface()
                    ? new ExternalSurfaceTexture(context, width, height, this::offer)
                    : forNitroSurface(context, id, width, height);
            texture.setPremultipliedAlpha(style.premultipliedAlpha);
            if (style.roundsCorners()) {
                texture.setCornerRadius(style.cornerRadiusM, style.panelWidthM, style.panelHeightM);
            }
            created = texture;
        }
        if (!mode.ownsSurface()) return created;
        Surface surface = created.getSurface();
        if (surface != null) offer(surface);
        return created;
    }

    // The renderer resolves the producer's buffer through nitro_canvas_lookup_v2 on each
    // frame. isNitroCanvasLookupAvailable() is false until libNitroCanvasInVision is loaded,
    // and the renderer re-checks it on a backoff, so the texture is created either way.
    private static ExternalSurfaceTexture forNitroSurface(ViroContext context, int surfaceId,
                                                          int width, int height) {
        if (!ExternalSurfaceTexture.isNitroCanvasLookupAvailable()
                && !sLookupUnavailableLogged.getAndSet(true)) {
            android.util.Log.w("CanvasSourceBridge", "nitro_canvas_lookup_v2 is not resolvable yet; "
                    + "canvasSource " + surfaceId + " stays blank until nitro-canvas-in-Vision loads");
        }
        return ExternalSurfaceTexture.createForNitroCanvasSurface(context, surfaceId, width, height);
    }

    private void offer(Surface surface) {
        synchronized (this) {
            if (disposed || offered == surface) return;
            offered = surface;
            publishing++;
        }
        ExternalSurfaceTexture orphan = null;
        boolean disposedMeanwhile;
        try {
            publish(surface);
        } finally {
            synchronized (this) {
                publishing--;
                disposedMeanwhile = disposed;
                // dispose() leaves the texture to the last publish still running, so the
                // Surface is not released while a listener may still be receiving it.
                if (disposed && publishing == 0) {
                    orphan = texture;
                    texture = null;
                }
            }
        }
        if (disposedMeanwhile) {
            // dispose() may have revoked before this publish reached the registry, so revoke
            // again. Both revokes are conditional on this Surface and the second is a no-op.
            withdraw(surface);
        }
        if (orphan != null) orphan.dispose();
    }

    void dispose() {
        Surface withdrawn;
        ExternalSurfaceTexture released = null;
        synchronized (this) {
            if (disposed) return;
            disposed = true;
            withdrawn = offered;
            offered = null;
            if (publishing == 0) {
                released = texture;
                texture = null;
            }
        }
        try {
            if (withdrawn != null) withdraw(withdrawn);
        } finally {
            // CanvasSurfaces.revoke returns after every listener's onSurfaceRevoked has returned,
            // so the Surface can go now. With a publish still running, that publish releases it.
            if (released != null) released.dispose();
        }
    }

    // Called without the monitor held.
    private void publish(Surface surface) {
        CanvasSurfaces.provide(id, surface, width, height);
        if (provide == null) return;
        try {
            provide.invoke(null, id, surface, width, height);
        } catch (ReflectiveOperationException error) {
            // Fail visibly without unwinding through a native rendering callback.
            android.util.Log.e("CanvasSourceBridge", "Cannot provide canvas Surface", error);
        }
    }

    // Called without the monitor held.
    private void withdraw(Surface surface) {
        CanvasSurfaces.revoke(id, surface);
        if (revoke == null) return;
        try {
            revoke.invoke(null, id, surface);
        } catch (ReflectiveOperationException error) {
            android.util.Log.e("CanvasSourceBridge", "Cannot revoke canvas Surface", error);
        }
    }
}
