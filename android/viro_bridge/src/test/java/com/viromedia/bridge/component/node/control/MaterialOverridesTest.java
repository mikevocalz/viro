package com.viromedia.bridge.component.node.control;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import com.facebook.react.bridge.JavaOnlyArray;
import com.facebook.react.bridge.JavaOnlyMap;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import org.junit.Test;

/** Viro3DObject's materialOverrides prop as VRT3DObjectManager hands it to VRTNode. */
public class MaterialOverridesTest {

    @Test
    public void takesOneNameOrAListPerModelMaterial() {
        JavaOnlyMap prop = JavaOnlyMap.of(
                "Upholstery", "clothBlend",
                "Cushion", JavaOnlyArray.of("clothBlend", "wear"));
        Map<String, List<String>> parsed = MaterialOverrides.parse(prop);
        assertEquals(Collections.singletonList("clothBlend"), parsed.get("Upholstery"));
        assertEquals(Arrays.asList("clothBlend", "wear"), parsed.get("Cushion"));
        assertEquals(2, parsed.size());
    }

    @Test
    public void dropsEntriesThatNameNothing() {
        JavaOnlyMap prop = JavaOnlyMap.of(
                "Upholstery", "",
                "Oak", JavaOnlyArray.of("", 3),
                "Cushion", 4);
        assertNull(MaterialOverrides.parse(prop));
    }

    @Test
    public void nullClearsTheOverrides() {
        assertNull(MaterialOverrides.parse(null));
    }
}
