//  Copyright © 2026 ReactVision. All rights reserved.
//
//  Licensed under the same MIT license as the rest of @reactvision/react-viro.

package com.viromedia.bridge.component.node.control;

import androidx.annotation.Nullable;

import com.facebook.react.bridge.ReadableArray;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.ReadableMapKeySetIterator;
import com.facebook.react.bridge.ReadableType;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Viro3DObject's {@code materialOverrides} prop: a model material's name (glTF
 * {@code materials[].name}) to one registered material name or an array of them.
 */
final class MaterialOverrides {

    private MaterialOverrides() {}

    /**
     * The prop as VRTNode keeps it, each value a list of names. Empty names and entries
     * that name nothing are dropped, and null comes back when nothing is left, which is
     * what tells VRTNode to put the model's own materials back.
     */
    @Nullable
    static Map<String, List<String>> parse(@Nullable ReadableMap prop) {
        if (prop == null) {
            return null;
        }
        Map<String, List<String>> overrides = new HashMap<>();
        ReadableMapKeySetIterator keys = prop.keySetIterator();
        while (keys.hasNextKey()) {
            String modelMaterial = keys.nextKey();
            List<String> names = new ArrayList<>();
            ReadableType type = prop.getType(modelMaterial);
            if (type == ReadableType.String) {
                names.add(prop.getString(modelMaterial));
            } else if (type == ReadableType.Array) {
                ReadableArray array = prop.getArray(modelMaterial);
                for (int i = 0; i < array.size(); i++) {
                    if (array.getType(i) == ReadableType.String) {
                        names.add(array.getString(i));
                    }
                }
            }
            names.removeIf(name -> name == null || name.isEmpty());
            if (!names.isEmpty()) {
                overrides.put(modelMaterial, names);
            }
        }
        return overrides.isEmpty() ? null : overrides;
    }
}
