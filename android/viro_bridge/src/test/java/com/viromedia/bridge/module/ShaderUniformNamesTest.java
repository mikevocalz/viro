package com.viromedia.bridge.module;

import static org.junit.Assert.assertEquals;

import com.facebook.react.bridge.JavaOnlyArray;
import com.facebook.react.bridge.JavaOnlyMap;

import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;

import org.junit.Test;

public class ShaderUniformNamesTest {

    @Test
    public void readsTheDictionaryAndTheListShape() {
        JavaOnlyMap definition = JavaOnlyMap.of(
                "materialUniforms", JavaOnlyMap.of(
                        "mix", 0.5,
                        "cloth", JavaOnlyMap.of("type", "sampler2D", "value", "file:///cloth.png")),
                "shaderUniforms", JavaOnlyArray.of(
                        JavaOnlyMap.of("name", "gain", "type", "float", "value", 0.8)));
        assertEquals(new HashSet<>(Arrays.asList("mix", "cloth", "gain")), ShaderUniformNames.in(definition));
    }

    @Test
    public void aDefinitionWithoutUniformsHasNone() {
        assertEquals(Collections.emptySet(), ShaderUniformNames.in(null));
        assertEquals(Collections.emptySet(), ShaderUniformNames.in(JavaOnlyMap.of("lightingModel", "PBR")));
    }
}
