//  Copyright © 2026 ReactVision. All rights reserved.
//
//  Licensed under the same MIT license as the rest of @reactvision/react-viro.

package com.viromedia.bridge.utility;

import com.facebook.react.bridge.WritableArray;
import com.facebook.react.bridge.WritableMap;
import com.viro.core.ViroViewOpenXR.HandJoints;

/**
 * Builds the {@code onHandUpdate} payload ({@code ViroHandUpdateEvent} in
 * components/Types/ViroEvents.ts) from the joints array a
 * {@link com.viro.core.ViroViewOpenXR.HandJointsListener} receives.
 *
 * The payload is {@code { left, right }}, each a {@code ViroHandJoints} map
 * (joint name to {@code { position: [x, y, z], radius, orientation? }}) or null when that
 * hand is not tracked. A hand counts as tracked when the runtime reports it
 * active and every one of the 25 named joints has a valid position; a hand
 * with any joint missing is null rather than drawn with joints at the origin.
 * OpenXR's palm joint has no {@code ViroHandJoints} key and is dropped.
 *
 * Every map and array comes from {@code factory}. React Native's bridge only
 * converts WritableNativeMap and WritableNativeArray, so the view passes
 * {@code Arguments::createMap} and {@code Arguments::createArray}; a
 * {@code java.util} collection here would fail at dispatch.
 */
public final class HandUpdatePayload {

    /** Makes the maps and arrays the payload is built from. */
    public interface Factory {
        WritableMap createMap();
        WritableArray createArray();
    }

    /**
     * {@code ViroHandJoints} keys indexed by XrHandJointEXT. Index 0 (palm) is
     * null: it is not part of the JS shape.
     */
    static final String[] JOINT_NAMES = {
            null,
            "wrist",
            "thumbMetacarpal", "thumbProximal", "thumbDistal", "thumbTip",
            "indexMetacarpal", "indexProximal", "indexIntermediate", "indexDistal", "indexTip",
            "middleMetacarpal", "middleProximal", "middleIntermediate", "middleDistal", "middleTip",
            "ringMetacarpal", "ringProximal", "ringIntermediate", "ringDistal", "ringTip",
            "littleMetacarpal", "littleProximal", "littleIntermediate", "littleDistal", "littleTip",
    };

    private HandUpdatePayload() {}

    /**
     * Fill {@code out} with {@code left} and {@code right} from {@code joints},
     * which must hold at least {@link HandJoints#FLOAT_COUNT} floats.
     */
    public static void write(float[] joints, WritableMap out, Factory factory) {
        if (joints == null || joints.length < HandJoints.FLOAT_COUNT) {
            throw new IllegalArgumentException("hand joints array shorter than "
                    + HandJoints.FLOAT_COUNT);
        }
        writeHand(joints, HandJoints.LEFT_HAND_OFFSET, "left", out, factory);
        writeHand(joints, HandJoints.RIGHT_HAND_OFFSET, "right", out, factory);
    }

    private static void writeHand(float[] joints, int hand, String key,
                                  WritableMap out, Factory factory) {
        if (!isTracked(joints, hand)) {
            out.putNull(key);
            return;
        }
        WritableMap handMap = factory.createMap();
        for (int j = 0; j < HandJoints.JOINT_COUNT; ++j) {
            String name = JOINT_NAMES[j];
            if (name == null) {
                continue;
            }
            int o = jointOffset(hand, j);
            WritableArray position = factory.createArray();
            position.pushDouble(joints[o + HandJoints.POSITION_X]);
            position.pushDouble(joints[o + HandJoints.POSITION_Y]);
            position.pushDouble(joints[o + HandJoints.POSITION_Z]);
            WritableMap joint = factory.createMap();
            joint.putArray("position", position);
            joint.putDouble("radius", joints[o + HandJoints.RADIUS]);
            int flags = (int) joints[o + HandJoints.FLAGS];
            if ((flags & HandJoints.FLAG_ORIENTATION_VALID) != 0) {
                float x = joints[o + HandJoints.ORIENTATION_X];
                float y = joints[o + HandJoints.ORIENTATION_Y];
                float z = joints[o + HandJoints.ORIENTATION_Z];
                float w = joints[o + HandJoints.ORIENTATION_W];
                double norm = Math.sqrt(x*x + y*y + z*z + w*w);
                if (norm > 1e-6 && Double.isFinite(norm)) {
                    WritableArray rotation = factory.createArray();
                    rotation.pushDouble(x / norm);
                    rotation.pushDouble(y / norm);
                    rotation.pushDouble(z / norm);
                    rotation.pushDouble(w / norm);
                    joint.putArray("orientation", rotation);
                }
            }
            handMap.putMap(name, joint);
        }
        out.putMap(key, handMap);
    }

    // HandJoints.jointOffset, computed here so this class reads only the
    // compile-time constants of HandJoints and loads on a renderer without it.
    private static int jointOffset(int hand, int joint) {
        return hand + 1 + joint * HandJoints.FLOATS_PER_JOINT;
    }

    private static boolean isTracked(float[] joints, int hand) {
        if (joints[hand + HandJoints.ACTIVE] == 0f) {
            return false;
        }
        for (int j = 0; j < HandJoints.JOINT_COUNT; ++j) {
            if (JOINT_NAMES[j] == null) {
                continue;
            }
            int flags = (int) joints[jointOffset(hand, j) + HandJoints.FLAGS];
            if ((flags & HandJoints.FLAG_POSITION_VALID) == 0) {
                return false;
            }
        }
        return true;
    }
}
