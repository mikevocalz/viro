package com.viromedia.bridge.module;

/**
 * How a {@code canvasSource} texture gets its pixels.
 *
 * <p>nitro-canvas-in-Vision up to rive.4 rendered into a Surface that Viro owned: Viro created
 * the {@code ExternalSurfaceTexture} and handed its Surface to the producer through the
 * {@code CanvasSourceSurfaces} class. rive.5 deleted that class. The producer now allocates and
 * owns the AHardwareBuffer, and Viro resolves it by surface id through the C export
 * {@code nitro_canvas_lookup_v2}. Native producers that subscribe to
 * {@link com.viromedia.bridge.canvas.CanvasSurfaces} still need a Viro-owned Surface.
 */
enum CanvasSourceMode {
    /** Viro owns the Surface and also hands it to rive.4 and older through reflection. */
    LEGACY_NITRO_SURFACE,
    /** Viro owns the Surface and publishes it only through CanvasSurfaces. */
    REGISTRY_SURFACE,
    /** The rive.5+ producer owns the buffer; Viro looks it up by surface id. */
    NITRO_LOOKUP;

    /** Class that only nitro-canvas-in-Vision rive.4 and older ship. */
    static final String LEGACY_PRODUCER =
            "com.margelo.nitro.nitrocanvasinVision.CanvasSourceSurfaces";
    /** Nitro factory every nitro-canvas-in-Vision release ships, rive.5 included. */
    static final String NITRO_FACTORY =
            "com.margelo.nitro.nitrocanvasinVision.HybridCanvasSurfaceFactory";

    /** Answers whether a class can be loaded. Swapped out in unit tests. */
    interface ClassProbe {
        boolean isPresent(String className);
    }

    static final ClassProbe CLASS_FOR_NAME = className -> {
        try {
            Class.forName(className);
            return true;
        } catch (ClassNotFoundException absent) {
            return false;
        }
    };

    /**
     * The legacy class wins when both are present: an app that still ships rive.4 renders into
     * the Viro-owned Surface, and a lookup by id would find no producer buffer.
     */
    static CanvasSourceMode select(ClassProbe probe) {
        if (probe.isPresent(LEGACY_PRODUCER)) return LEGACY_NITRO_SURFACE;
        if (probe.isPresent(NITRO_FACTORY)) return NITRO_LOOKUP;
        return REGISTRY_SURFACE;
    }

    boolean ownsSurface() {
        return this != NITRO_LOOKUP;
    }
}
