package com.viromedia.bridge.component.node;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;

import org.junit.Test;

public class UniformLayersTest {

    private static Set<String> uniforms(String... names) {
        return new HashSet<>(Arrays.asList(names));
    }

    /** cloth, then finish, which shares cloth's `gain`. */
    private static UniformLayers clothThenFinish() {
        UniformLayers layers = new UniformLayers();
        layers.merge("cloth", uniforms("gain", "mix"));
        layers.merge("finish", uniforms("gain"));
        return layers;
    }

    @Test
    public void anEarlierMaterialKeepsOnlyTheUniformsNoLaterOneSets() {
        UniformLayers layers = clothThenFinish();
        assertTrue(layers.update("cloth", "mix"));
        assertFalse(layers.update("cloth", "gain"));
        assertTrue(layers.update("finish", "gain"));
        assertFalse(layers.update("cloth", "gain"));
    }

    @Test
    public void aUniformFirstSetByALiveUpdateTakesPartInTheOrder() {
        UniformLayers layers = clothThenFinish();
        assertTrue(layers.update("finish", "mix"));
        assertFalse(layers.update("cloth", "mix"));

        assertTrue(layers.update("cloth", "tint"));
        assertTrue(layers.update("finish", "tint"));
        assertFalse(layers.update("cloth", "tint"));
    }

    @Test
    public void aMaterialMergedTwiceCountsAtItsLastPlace() {
        UniformLayers layers = clothThenFinish();
        layers.merge("cloth", uniforms("gain", "mix"));
        assertTrue(layers.update("cloth", "gain"));
        assertFalse(layers.update("finish", "gain"));
        assertEquals(Arrays.asList("cloth", "finish", "cloth"), layers.getMaterials());
    }

    @Test
    public void aMaterialThatWasNotMergedChangesNothing() {
        UniformLayers layers = clothThenFinish();
        assertFalse(layers.update("denim", "gain"));
        assertFalse(new UniformLayers().update("cloth", "gain"));
        layers.merge("plain", Collections.emptySet());
        assertTrue(layers.update("finish", "gain"));
    }
}
