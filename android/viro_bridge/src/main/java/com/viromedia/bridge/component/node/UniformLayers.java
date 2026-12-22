//  Copyright © 2026 ReactVision. All rights reserved.
//
//  Licensed under the same MIT license as the rest of @reactvision/react-viro.

package com.viromedia.bridge.component.node;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The registered materials merged into one material's copy, in merge order, and which of them
 * each of the copy's uniforms came from: the last that sets it. VRTNode.mm keeps the same
 * record on iOS.
 */
final class UniformLayers {

    private final List<String> mMaterials = new ArrayList<>();
    private final Map<String, Integer> mShown = new HashMap<>();

    /** Records that a registered material, with a value for each of `uniforms`, merged next. */
    void merge(String materialName, Set<String> uniforms) {
        mMaterials.add(materialName);
        for (String uniform : uniforms) {
            mShown.put(uniform, mMaterials.size() - 1);
        }
    }

    /**
     * Whether a new value for `uniform` on `materialName` shows on the copy: that material was
     * merged into it and none merged later sets the uniform.
     */
    boolean update(String materialName, String uniform) {
        int layer = mMaterials.lastIndexOf(materialName);
        Integer shown = mShown.get(uniform);
        if (layer < 0 || (shown != null && shown > layer)) {
            return false;
        }
        mShown.put(uniform, layer);
        return true;
    }

    List<String> getMaterials() {
        return mMaterials;
    }
}
