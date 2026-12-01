package com.viromedia.bridge.module;

/**
 * The code of a shader modifier registered from JS, ready for the renderer.
 *
 * <p>A surface modifier gets the PBR inputs appended: the renderer injects custom surface
 * modifiers after the built-in pbr_surface modifier, which has already copied
 * {@code _surface.diffuse_color} into {@code albedo} and {@code F0}, so without this a
 * surface modifier that recolours a PBR material changes nothing the lighting reads. The
 * appended macros make the lighting code that follows read {@code albedo} and {@code F0}
 * from the surface as it stands. They expand only where lighting code names them, so
 * shaders without PBR are unchanged. Every other entry point is returned as it is. iOS
 * does the same in VRTShaderModifierCode (VRTMaterialManager.mm).
 */
public final class ShaderModifierCode {

    static final String PBR_SURFACE_INPUTS = "\n"
            + "#ifndef albedo\n"
            + "#define albedo (_surface.diffuse_color.xyz)\n"
            + "#define F0 (mix(vec3(0.04), _surface.diffuse_color.xyz, _surface.metalness))\n"
            + "#endif\n";

    private ShaderModifierCode() {}

    public static String forEntryPoint(String entryPointName, String code) {
        if (code == null || !"surface".equalsIgnoreCase(entryPointName)) {
            return code;
        }
        return code + PBR_SURFACE_INPUTS;
    }
}
