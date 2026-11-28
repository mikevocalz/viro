package com.viromedia.bridge.module;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import org.junit.Test;

public class CanvasSourceModeTest {

    private static CanvasSourceMode.ClassProbe present(String... classNames) {
        Set<String> names = new HashSet<>(Arrays.asList(classNames));
        return names::contains;
    }

    private static final String NITRO = CanvasSourceMode.NITRO_PRODUCER;

    @Test
    public void rive5NitroValueLooksUpBySurfaceId() {
        assertEquals(CanvasSourceMode.NITRO_LOOKUP,
                CanvasSourceMode.select(present(CanvasSourceMode.NITRO_FACTORY), NITRO));
    }

    @Test
    public void rive4NitroValueKeepsTheReflectionSurfacePath() {
        assertEquals(CanvasSourceMode.LEGACY_NITRO_SURFACE, CanvasSourceMode.select(
                present(CanvasSourceMode.NITRO_FACTORY, CanvasSourceMode.LEGACY_PRODUCER), NITRO));
    }

    @Test
    public void legacyClassAloneStillSelectsTheReflectionPathForNitroValues() {
        assertEquals(CanvasSourceMode.LEGACY_NITRO_SURFACE,
                CanvasSourceMode.select(present(CanvasSourceMode.LEGACY_PRODUCER), NITRO));
    }

    @Test
    public void nitroValueWithoutNitroClassesStillLooksUp() {
        // The renderer retries the lookup, so a producer that loads later is picked up.
        assertEquals(CanvasSourceMode.NITRO_LOOKUP, CanvasSourceMode.select(present(), NITRO));
    }

    @Test
    public void untaggedValueGetsTheRegistrySurfaceEvenWithRive5Installed() {
        // The native whiteboard and Rive panels send untagged values and subscribe to
        // CanvasSurfaces. An app that also ships rive.5 used to send them to the lookup path.
        assertEquals(CanvasSourceMode.REGISTRY_SURFACE,
                CanvasSourceMode.select(present(CanvasSourceMode.NITRO_FACTORY), null));
    }

    @Test
    public void untaggedValueGetsTheRegistrySurfaceWithRive4Installed() {
        assertEquals(CanvasSourceMode.REGISTRY_SURFACE, CanvasSourceMode.select(
                present(CanvasSourceMode.NITRO_FACTORY, CanvasSourceMode.LEGACY_PRODUCER), null));
    }

    @Test
    public void withoutNitroOnlyTheNativeRegistryGetsTheSurface() {
        assertEquals(CanvasSourceMode.REGISTRY_SURFACE, CanvasSourceMode.select(present(), null));
    }

    @Test
    public void unknownProducerTagIsRejected() {
        for (String tag : new String[] {"Nitro", "native", "", "rive"}) {
            try {
                CanvasSourceMode.select(present(CanvasSourceMode.NITRO_FACTORY), tag);
                fail("accepted producer \"" + tag + "\"");
            } catch (IllegalArgumentException expected) {
                assertTrue(expected.getMessage(),
                        expected.getMessage().contains("\"" + tag + "\""));
                assertTrue(expected.getMessage(), expected.getMessage().contains("\"nitro\""));
            }
        }
    }

    @Test
    public void nitroTagMatchesTheJsHelper() {
        // components/CanvasPanel/useCanvasPanel.ts canvasTextureValue writes this string.
        assertEquals("nitro", CanvasSourceMode.NITRO_PRODUCER);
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
