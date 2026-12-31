//  Copyright © 2026 Viro External. All rights reserved.
//
//  Bridge surface for `@viro-external/splat-pass`. Resolves a scene-nav
//  view tag, walks down to its VROChoreographer native handle, and hands
//  it to libsplat_pass.so for attach/detach.
//
//  Built into viro_bridge unconditionally; if libsplat_pass.so is not
//  bundled in the host APK, isAvailable() returns false and every other
//  method throws — the honest error surface required by the
//  @viro-external/core PROMPT-4 rule.

package com.viromedia.bridge.module;

import android.util.Log;
import android.view.View;
import android.content.Context;
import android.net.Uri;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.ReadableArray;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.bridge.UIManager;
import com.facebook.react.bridge.UiThreadUtil;
import com.facebook.react.uimanager.UIManagerHelper;
import com.facebook.react.module.annotations.ReactModule;
import com.viro.core.Renderer;
import com.viromedia.bridge.component.VRT3DSceneNavigator;

@ReactModule(name = "ViroSplatPass")
public class ViroSplatPassModule extends ReactContextBaseJavaModule {

    private static final String TAG = "ViroSplatPass";
    private static final boolean LIBRARY_LOADED;

    static {
        boolean ok = false;
        try {
            System.loadLibrary("splat_pass");
            ok = true;
        } catch (UnsatisfiedLinkError e) {
            Log.i(TAG, "libsplat_pass.so not present in this build — splat-pass disabled");
        }
        LIBRARY_LOADED = ok;
    }

    public ViroSplatPassModule(ReactApplicationContext context) {
        super(context);
    }

    @Override
    public boolean canOverrideExistingModule() {
        return true;
    }

    @Override
    public String getName() {
        return "ViroSplatPass";
    }

    @ReactMethod(isBlockingSynchronousMethod = true)
    public boolean isAvailable() {
        return LIBRARY_LOADED;
    }

    @ReactMethod(isBlockingSynchronousMethod = true)
    public String deviceProfile() {
        if (!LIBRARY_LOADED) return "unavailable";
        return nativeDeviceProfile();
    }

    @ReactMethod(isBlockingSynchronousMethod = true)
    public WritableMap getDeviceProfile() {
        WritableMap map = Arguments.createMap();
        if (!LIBRARY_LOADED) {
            map.putString("id", "unavailable");
            map.putInt("maxSplats", 0);
            map.putInt("sortWorkgroupSize", 0);
            map.putInt("expectedFps", 0);
            return map;
        }
        map.putString("id", nativeDeviceProfile());
        map.putInt("maxSplats", nativeMaxSplats());
        map.putInt("sortWorkgroupSize", nativeSortWorkgroupSize());
        map.putInt("expectedFps", nativeExpectedFps());
        return map;
    }

    @ReactMethod
    public void registerPass(final int sceneNavTag, final ReadableMap opts, final Promise promise) {
        if (!LIBRARY_LOADED) {
            promise.reject("ENO_LIB", "libsplat_pass.so not present in this build");
            return;
        }
        final String uri = opts.hasKey("uri") ? opts.getString("uri") : "";
        final String format = opts.hasKey("format") ? opts.getString("format") : "spz";
        final int maxSplats = opts.hasKey("maxSplats") ? opts.getInt("maxSplats") : 500_000;
        final int priority = opts.hasKey("priority") ? opts.getInt("priority") : 0;
        final boolean has4D = opts.hasKey("has4D") && opts.getBoolean("has4D");

        // Fetch SPZ bytes on a worker thread so the UI thread block below
        // gets a ready-to-go byte[]. Network + disk both happen here.
        new Thread(new Runnable() {
            @Override public void run() {
                final byte[] spzBytes;
                try {
                    spzBytes = fetchSourceBytes(getReactApplicationContext(), uri);
                } catch (Throwable t) {
                    promise.reject("EFETCH", "ViroSplatPass: failed to fetch source: " + t.getMessage(), t);
                    return;
                }
                // Resolve on the main Looper directly — addUIBlock only runs
                // when a mount batch flushes, so a second registration can
                // starve forever on an idle tree.
                withChoreographer(sceneNavTag, promise, new ChoreographerAction() {
                    @Override public String attach(long choreoRef) {
                        return nativeAttach(choreoRef, uri, format, maxSplats, priority, has4D, spzBytes);
                    }
                });
            }
        }, "ViroSplatPass-fetch").start();
    }


    private interface ChoreographerAction {
        String attach(long choreoRef);
    }

    /**
     * On the UI Looper, finds the VRT3DSceneNavigator behind
     * `sceneNavTag`, takes its choreographer and runs `action` with it.
     * Resolves `promise` with the pass id, or rejects it.
     */
    private void withChoreographer(final int sceneNavTag, final Promise promise, final ChoreographerAction action) {
        UiThreadUtil.runOnUiThread(new Runnable() {
            @Override public void run() {
                UIManager uiManager = UIManagerHelper.getUIManager(getReactApplicationContext(), sceneNavTag);
                if (uiManager == null) {
                    promise.reject("ENO_UI", "UIManager not available");
                    return;
                }
                View view;
                try {
                    view = uiManager.resolveView(sceneNavTag);
                } catch (Throwable t) {
                    promise.reject("ENO_VIEW", "view is not a VRT3DSceneNavigator");
                    return;
                }
                if (!(view instanceof VRT3DSceneNavigator)) {
                    promise.reject("ENO_VIEW", "view is not a VRT3DSceneNavigator");
                    return;
                }
                VRT3DSceneNavigator nav = (VRT3DSceneNavigator) view;
                Renderer renderer = nav.getViroView() != null ? nav.getViroView().getRenderer() : null;
                if (renderer == null) {
                    promise.reject("ENO_RENDERER", "scene navigator has no active renderer");
                    return;
                }
                long choreoRef = renderer.getChoreographerRef();
                if (choreoRef == 0) {
                    promise.reject("ENO_CHOREO", "renderer has no choreographer");
                    return;
                }
                try {
                    promise.resolve(action.attach(choreoRef));
                } catch (Throwable t) {
                    renderer.releaseChoreographerRef(choreoRef);
                    promise.reject("EATTACH", t.getMessage(), t);
                }
            }
        });
    }

    /** Whether GaussianExpo is loaded with a splat API this pass speaks. */
    @ReactMethod(isBlockingSynchronousMethod = true)
    public boolean isGaussianAvailable() {
        return LIBRARY_LOADED && nativeGaussianAvailable();
    }

    /**
     * Registers a pass drawn from a GaussianExpo scene (a GaussianScene's
     * id). Every frame the pass takes the scene's posed splats, which the
     * avatar's driver moves; nothing passes through JavaScript per frame.
     * opts.reserveSplats leaves room past the head for bindHands.
     */
    @ReactMethod
    public void registerGaussianPass(final int sceneNavTag, final int sceneId, final ReadableMap opts, final Promise promise) {
        if (!LIBRARY_LOADED) {
            promise.reject("ENO_LIB", "libsplat_pass.so not present in this build");
            return;
        }
        final int priority = opts != null && opts.hasKey("priority") ? opts.getInt("priority") : 0;
        final int reserveSplats = opts != null && opts.hasKey("reserveSplats") ? opts.getInt("reserveSplats") : 0;
        withChoreographer(sceneNavTag, promise, new ChoreographerAction() {
            @Override public String attach(long choreoRef) {
                return nativeAttachGaussian(choreoRef, sceneId, priority, reserveSplats);
            }
        });
    }

    /**
     * Drives a file-sourced pass's SPD1 deform from a GaussianExpo scene's
     * solved expression weights, every frame, natively.
     */
    @ReactMethod
    public void feedExpression(String id, int sceneId, Promise promise) {
        if (!LIBRARY_LOADED) {
            promise.reject("ENO_LIB", "libsplat_pass.so not present in this build");
            return;
        }
        try {
            nativeFeedExpression(id, sceneId);
            promise.resolve(null);
        } catch (Throwable t) {
            promise.reject("EFEED", t.getMessage(), t);
        }
    }

    /**
     * Places a GaussianExpo pass: [x, y, z, qx, qy, qz, qw, scale].
     * Returns false when the pass has no GaussianExpo feed.
     */
    @ReactMethod(isBlockingSynchronousMethod = true)
    public boolean setPlacement(String id, ReadableArray placement) {
        if (!LIBRARY_LOADED || placement == null || placement.size() != 8) return false;
        float[] v = new float[8];
        for (int i = 0; i < 8; i++) v[i] = (float) placement.getDouble(i);
        return nativeSetPlacement(id, v);
    }

    /**
     * Read SPZ bytes from a uri. Supports: file://, content:// (via
     * ContentResolver), and http(s)://. RN bundled asset paths (no
     * scheme, starting with `/`) are treated as file paths.
     */
    private static byte[] fetchSourceBytes(Context ctx, String uri) throws Exception {
        if (uri == null || uri.isEmpty()) return null;
        InputStream in = null;
        try {
            if (uri.startsWith("http://") || uri.startsWith("https://")) {
                HttpURLConnection conn = (HttpURLConnection) new URL(uri).openConnection();
                conn.setConnectTimeout(15_000);
                conn.setReadTimeout(60_000);
                in = conn.getInputStream();
            } else if (uri.startsWith("content://")) {
                in = ctx.getContentResolver().openInputStream(Uri.parse(uri));
            } else {
                String path = uri.startsWith("file://") ? uri.substring(7) : uri;
                in = new FileInputStream(new File(path));
            }
            ByteArrayOutputStream bos = new ByteArrayOutputStream(64 * 1024);
            byte[] buf = new byte[16 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) {
                bos.write(buf, 0, n);
            }
            return bos.toByteArray();
        } finally {
            if (in != null) try { in.close(); } catch (Throwable ignored) {}
        }
    }

    @ReactMethod
    public void unregisterPass(String id, Promise promise) {
        if (!LIBRARY_LOADED) {
            promise.resolve(null);
            return;
        }
        try {
            nativeDetach(id);
            promise.resolve(null);
        } catch (Throwable t) {
            promise.reject("EDETACH", t.getMessage(), t);
        }
    }

    /**
     * Bind an SPD1 expression-deform basis to a registered pass. Same URI
     * fetch path as the splat source; resolves once native has the bytes
     * (upload happens on the render thread once the source is staged).
     */
    @ReactMethod
    public void bindBasis(final String id, final String uri, final Promise promise) {
        if (!LIBRARY_LOADED) {
            promise.reject("ENO_LIB", "libsplat_pass.so not present in this build");
            return;
        }
        new Thread(new Runnable() {
            @Override public void run() {
                try {
                    byte[] bytes = fetchSourceBytes(getReactApplicationContext(), uri);
                    if (bytes == null || bytes.length == 0) {
                        promise.reject("EBIND", "empty basis source");
                        return;
                    }
                    nativeBindBasis(id, bytes);
                    promise.resolve(null);
                } catch (Throwable t) {
                    promise.reject("EBIND", "ViroSplatPass: basis fetch failed: " + t.getMessage(), t);
                }
            }
        }, "ViroSplatPass-basis").start();
    }

    /**
     * Readies Viro's render thread for textures that are still uploading
     * when first drawn (a large 360 background): queues its placeholder
     * textures' creation there, ahead of anything mounted afterwards. Call
     * from inside an XR scene. False when the pass library is absent.
     */
    @ReactMethod(isBlockingSynchronousMethod = true)
    public boolean prepareRenderThread() {
        if (!LIBRARY_LOADED) return false;
        nativePrepareRenderThread();
        return true;
    }

    /**
     * Binds a hand rig (hand-rig.bin) to a GaussianExpo pass, drawn after its
     * head in the same sort. Fetches like bindBasis; rejects when the rig is
     * malformed or the pass reserved too little room.
     */
    @ReactMethod
    public void bindHands(final String id, final String uri, final Promise promise) {
        if (!LIBRARY_LOADED) {
            promise.reject("ENO_LIB", "libsplat_pass.so not present in this build");
            return;
        }
        new Thread(new Runnable() {
            @Override public void run() {
                try {
                    byte[] bytes = fetchSourceBytes(getReactApplicationContext(), uri);
                    if (bytes == null || bytes.length == 0) {
                        promise.reject("EHANDS", "empty hand rig source");
                        return;
                    }
                    String refused = nativeBindHands(id, bytes);
                    if (refused != null) {
                        promise.reject("EHANDS", "ViroSplatPass: " + refused);
                        return;
                    }
                    promise.resolve(null);
                } catch (Throwable t) {
                    promise.reject("EHANDS", "ViroSplatPass: hand rig fetch failed: " + t.getMessage(), t);
                }
            }
        }, "ViroSplatPass-hands").start();
    }

    /**
     * One pose of both hands (554 floats; see SkinnedHands.h). Returns false
     * when the pass has no hands or the pose is malformed.
     */
    @ReactMethod(isBlockingSynchronousMethod = true)
    public boolean setHandPose(String id, ReadableArray pose) {
        if (!LIBRARY_LOADED || pose == null) return false;
        final int n = pose.size();
        float[] f = new float[n];
        for (int i = 0; i < n; i++) f[i] = (float) pose.getDouble(i);
        return nativeSetHandPose(id, f);
    }

    /**
     * One frame of expression coefficients (rig order, ≤256 floats).
     * Called per frame while the persona speaks — memcpy into a pending
     * slot; the render thread owns the SSBO upload.
     */
    @ReactMethod
    public void setExpression(String id, ReadableArray coeffs) {
        if (!LIBRARY_LOADED || coeffs == null) return;
        final int n = Math.min(coeffs.size(), 256);
        if (n <= 0) return;
        float[] f = new float[n];
        for (int i = 0; i < n; i++) {
            f[i] = (float) coeffs.getDouble(i);
        }
        nativeSetExpression(id, f);
    }

    /**
     * True once a worker-sorted draw order is resident on the GPU — the
     * pass's first correctly-ordered frame. JS polls this so the loader
     * drops exactly when the persona appears (never unsorted).
     */
    @ReactMethod(isBlockingSynchronousMethod = true)
    public boolean isSplatSorted(String id) {
        if (!LIBRARY_LOADED) return false;
        return nativeIsSorted(id);
    }

    @ReactMethod(isBlockingSynchronousMethod = true)
    public int splatCount(String id) {
        if (!LIBRARY_LOADED) return 0;
        return nativeSplatCount(id);
    }

    @ReactMethod(isBlockingSynchronousMethod = true)
    public WritableMap metrics(String id) {
        WritableMap map = Arguments.createMap();
        if (!LIBRARY_LOADED) return map;
        map.putInt("splatCount", nativeSplatCount(id));
        map.putDouble("lastFrameMs", nativeLastFrameMs(id));
        map.putInt("droppedFrames", nativeDroppedFrames(id));
        return map;
    }

    // JNI surface — implemented in @viro-external/splat-pass libsplat_pass.so.
    private static native String nativeAttach(long choreographerRef,
                                              String uri,
                                              String format,
                                              int maxSplats,
                                              int priority,
                                              boolean has4D,
                                              byte[] spzBytes);
    private static native void   nativeDetach(String id);
    private static native boolean nativeGaussianAvailable();
    private static native String nativeAttachGaussian(long choreographerRef, int sceneId, int priority, int reserveSplats);
    private static native String nativeBindHands(String id, byte[] bytes);
    private static native void   nativePrepareRenderThread();
    private static native boolean nativeSetHandPose(String id, float[] pose);
    private static native void   nativeFeedExpression(String id, int sceneId);
    private static native boolean nativeSetPlacement(String id, float[] placement);
    private static native void   nativeBindBasis(String id, byte[] bytes);
    private static native void   nativeSetExpression(String id, float[] coeffs);
    private static native int    nativeSplatCount(String id);
    private static native boolean nativeIsSorted(String id);
    private static native double nativeLastFrameMs(String id);
    private static native int    nativeDroppedFrames(String id);
    private static native String nativeDeviceProfile();
    private static native int    nativeMaxSplats();
    private static native int    nativeSortWorkgroupSize();
    private static native int    nativeExpectedFps();
}
