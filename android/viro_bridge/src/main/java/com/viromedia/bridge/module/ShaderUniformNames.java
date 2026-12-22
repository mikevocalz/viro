//  Copyright © 2026 ReactVision. All rights reserved.
//
//  Licensed under the same MIT license as the rest of @reactvision/react-viro.

package com.viromedia.bridge.module;

import com.facebook.react.bridge.ReadableArray;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.ReadableMapKeySetIterator;
import com.facebook.react.bridge.ReadableType;

import java.util.HashSet;
import java.util.Set;

/** The names of the uniforms a material definition gives a value. */
public final class ShaderUniformNames {

    private ShaderUniformNames() {}

    /** Reads the shapes MaterialManager.parseShaderUniforms takes. A null definition has none. */
    public static Set<String> in(ReadableMap definition) {
        Set<String> names = new HashSet<>();
        if (definition == null) {
            return names;
        }
        for (String key : new String[]{"materialUniforms", "shaderUniforms"}) {
            if (!definition.hasKey(key)) {
                continue;
            }
            if (definition.getType(key) == ReadableType.Map) {
                ReadableMap uniforms = definition.getMap(key);
                ReadableMapKeySetIterator iter = uniforms.keySetIterator();
                while (iter.hasNextKey()) {
                    names.add(iter.nextKey());
                }
            } else if (definition.getType(key) == ReadableType.Array) {
                ReadableArray uniforms = definition.getArray(key);
                for (int i = 0; i < uniforms.size(); i++) {
                    if (uniforms.getType(i) == ReadableType.Map && uniforms.getMap(i).hasKey("name")) {
                        names.add(uniforms.getMap(i).getString("name"));
                    }
                }
            }
        }
        return names;
    }
}
