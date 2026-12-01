package com.viromedia.bridge.module;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** What MaterialManager hands the renderer for a shader modifier registered from JS. */
public class ShaderModifierCodeTest {

    @Test
    public void appendsThePbrInputsToASurfaceModifier() {
        String code = ShaderModifierCode.forEntryPoint("Surface", "_surface.diffuse_color = vec4(1.0);");
        assertTrue(code.startsWith("_surface.diffuse_color = vec4(1.0);\n"));
        assertTrue(code.contains("#define albedo (_surface.diffuse_color.xyz)\n"));
        assertTrue(code.contains("#define F0 (mix(vec3(0.04), _surface.diffuse_color.xyz, _surface.metalness))\n"));
        // Guarded, so two surface modifiers on one material define the macros once.
        assertTrue(code.contains("#ifndef albedo\n"));
        assertTrue(code.endsWith("#endif\n"));
    }

    @Test
    public void leavesOtherEntryPointsAlone() {
        assertEquals("frag_color = vec4(0.0);", ShaderModifierCode.forEntryPoint("fragment", "frag_color = vec4(0.0);"));
        assertEquals("x", ShaderModifierCode.forEntryPoint("lightingModel", "x"));
        assertNull(ShaderModifierCode.forEntryPoint("surface", null));
    }
}
