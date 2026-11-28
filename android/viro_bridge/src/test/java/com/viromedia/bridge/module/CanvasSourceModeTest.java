package com.viromedia.bridge.module;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import org.junit.Test;

public class CanvasSourceModeTest {

    private static CanvasSourceMode.ClassProbe present(String... classNames) {
        Set<String> names = new HashSet<>(Arrays.asList(classNames));
        return names::contains;
    }

    @Test
    public void rive5WithoutCanvasSourceSurfacesLooksUpBySurfaceId() {
        assertEquals(CanvasSourceMode.NITRO_LOOKUP,
                CanvasSourceMode.select(present(CanvasSourceMode.NITRO_FACTORY)));
    }

    @Test
    public void rive4KeepsTheReflectionSurfacePath() {
        assertEquals(CanvasSourceMode.LEGACY_NITRO_SURFACE, CanvasSourceMode.select(
                present(CanvasSourceMode.NITRO_FACTORY, CanvasSourceMode.LEGACY_PRODUCER)));
    }

    @Test
    public void legacyClassAloneStillSelectsTheReflectionPath() {
        assertEquals(CanvasSourceMode.LEGACY_NITRO_SURFACE,
                CanvasSourceMode.select(present(CanvasSourceMode.LEGACY_PRODUCER)));
    }

    @Test
    public void withoutNitroOnlyTheNativeRegistryGetsTheSurface() {
        assertEquals(CanvasSourceMode.REGISTRY_SURFACE, CanvasSourceMode.select(present()));
    }

    @Test
    public void onlyLookupModeLeavesTheBufferToTheProducer() {
        assertFalse(CanvasSourceMode.NITRO_LOOKUP.ownsSurface());
        assertTrue(CanvasSourceMode.LEGACY_NITRO_SURFACE.ownsSurface());
        assertTrue(CanvasSourceMode.REGISTRY_SURFACE.ownsSurface());
    }

    @Test
    public void probeNamesMatchTheNitroPackage() {
        // rive.5 deleted CanvasSourceSurfaces; its Nitro factory keeps this name and package.
        assertEquals("com.margelo.nitro.nitrocanvasinVision.CanvasSourceSurfaces",
                CanvasSourceMode.LEGACY_PRODUCER);
        assertEquals("com.margelo.nitro.nitrocanvasinVision.HybridCanvasSurfaceFactory",
                CanvasSourceMode.NITRO_FACTORY);
    }

    @Test
    public void classForNameProbeReportsMissingClasses() {
        assertTrue(CanvasSourceMode.CLASS_FOR_NAME.isPresent("java.lang.String"));
        assertFalse(CanvasSourceMode.CLASS_FOR_NAME.isPresent(CanvasSourceMode.LEGACY_PRODUCER));
    }
}
