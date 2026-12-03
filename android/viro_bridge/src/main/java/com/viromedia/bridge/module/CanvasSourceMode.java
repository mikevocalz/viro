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
 *
 * <p>The mode is chosen per canvasSource value, not per app. A value built from a Nitro
 * CanvasSurface (Viro's useCanvasPanel) carries {@code producer: "nitro"}; any other value
 * belongs to a native producer. Choosing from class presence alone sent every value to the
 * lookup path once rive.5 was installed, so native producers in the same app never got a
 * Surface.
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

    /** The {@code producer} tag a value built from a Nitro CanvasSurface carries. */
    static final String NITRO_PRODUCER = "nitro";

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
     * An untagged value always gets the registry Surface, whatever Nitro classes the app
     * ships. For a Nitro value the legacy class wins when it is present: an app that still
     * ships rive.4 renders into the Viro-owned Surface, and a lookup by id would find no
     * producer buffer.
     *
     * @param producer the value's {@code producer} tag, or null when the value has none
     * @throws IllegalArgumentException for a tag other than {@link #NITRO_PRODUCER}
     */
    static CanvasSourceMode select(ClassProbe probe, String producer) {
        if (producer == null) return REGISTRY_SURFACE;
        if (!NITRO_PRODUCER.equals(producer)) {
            throw new IllegalArgumentException("canvasSource producer must be \""
                    + NITRO_PRODUCER + "\" or left out, got \"" + producer + "\"");
        }
        return probe.isPresent(LEGACY_PRODUCER) ? LEGACY_NITRO_SURFACE : NITRO_LOOKUP;
    }

    boolean ownsSurface() {
        return this != NITRO_LOOKUP;
    }
}
