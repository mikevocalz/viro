package com.viromedia.bridge.utility;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import com.facebook.react.bridge.JavaOnlyArray;
import com.facebook.react.bridge.JavaOnlyMap;
import com.facebook.react.bridge.ReadableArray;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.ReadableMapKeySetIterator;
import com.facebook.react.bridge.ReadableType;
import com.facebook.react.bridge.WritableArray;
import com.facebook.react.bridge.WritableMap;
import com.viro.core.ViroViewOpenXR.HandJoints;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.Test;

/**
 * The onHandUpdate payload. In the app every map and array comes from
 * Arguments.createMap / createArray (WritableNativeMap / WritableNativeArray,
 * the only containers the bridge converts); this JVM test supplies
 * JavaOnlyMap / JavaOnlyArray, which implement the same interfaces without
 * the native library, and fails if the payload holds a java.util collection.
 *
 * Run from a host app: ./gradlew :viro_bridge:testDebugUnitTest
 */
public class HandUpdatePayloadTest {

    private static final HandUpdatePayload.Factory FACTORY = new HandUpdatePayload.Factory() {
        @Override
        public WritableMap createMap() {
            return new JavaOnlyMap();
        }

        @Override
        public WritableArray createArray() {
            return new JavaOnlyArray();
        }
    };

    private static final int VALID = HandJoints.FLAG_POSITION_VALID | HandJoints.FLAG_ORIENTATION_VALID;

    /** Left hand active with joint j at [j, j + 0.5, -j], radius j / 1000; right inactive. */
    private static float[] leftHandOnly() {
        float[] joints = new float[HandJoints.FLOAT_COUNT];
        int hand = HandJoints.LEFT_HAND_OFFSET;
        joints[hand + HandJoints.ACTIVE] = 1f;
        for (int j = 0; j < HandJoints.JOINT_COUNT; ++j) {
            int o = HandJoints.jointOffset(hand, j);
            joints[o + HandJoints.POSITION_X] = j;
            joints[o + HandJoints.POSITION_Y] = j + 0.5f;
            joints[o + HandJoints.POSITION_Z] = -j;
            joints[o + HandJoints.ORIENTATION_W] = 1f;
            joints[o + HandJoints.RADIUS] = j / 1000f;
            joints[o + HandJoints.FLAGS] = VALID;
        }
        return joints;
    }

    @Test
    public void reportsOnlyValidSceneRotationsInXyzwOrder() {
        float[] joints = leftHandOnly();
        int o = HandJoints.jointOffset(HandJoints.LEFT_HAND_OFFSET, 1);
        joints[o + HandJoints.ORIENTATION_Y] = 1f;
        ReadableArray q = write(joints).getMap("left").getMap("wrist").getArray("orientation");
        assertEquals(4, q.size());
        assertEquals(0, q.getDouble(0), 1e-6);
        assertEquals(Math.sqrt(0.5), q.getDouble(1), 1e-6);
        assertEquals(0, q.getDouble(2), 1e-6);
        assertEquals(Math.sqrt(0.5), q.getDouble(3), 1e-6);
        joints[o + HandJoints.FLAGS] = HandJoints.FLAG_POSITION_VALID;
        assertFalse(write(joints).getMap("left").getMap("wrist").hasKey("orientation"));
        joints[o + HandJoints.FLAGS] = VALID;
        joints[o + HandJoints.ORIENTATION_Y] = Float.NaN;
        assertFalse(write(joints).getMap("left").getMap("wrist").hasKey("orientation"));
    }

    private static JavaOnlyMap write(float[] joints) {
        JavaOnlyMap out = new JavaOnlyMap();
        HandUpdatePayload.write(joints, out, FACTORY);
        return out;
    }

    /** Joint names in the order of ../../__test__/fixtures/handUpdateEvent.json, which the JS test checks. */
    private static List<String> fixtureJointNames() throws Exception {
        File fixture = new File("../../__test__/fixtures/handUpdateEvent.json");
        String json = new String(Files.readAllBytes(fixture.toPath()), StandardCharsets.UTF_8);
        Matcher m = Pattern.compile("\"(\\w+)\": \\{\\s*\"position\"").matcher(json);
        List<String> names = new ArrayList<>();
        while (m.find()) {
            names.add(m.group(1));
        }
        return names;
    }

    private static List<String> keys(ReadableMap map) {
        List<String> keys = new ArrayList<>();
        ReadableMapKeySetIterator it = map.keySetIterator();
        while (it.hasNextKey()) {
            keys.add(it.nextKey());
        }
        return keys;
    }

    @Test
    public void namesEveryViroHandJointsKeyAndDropsThePalm() throws Exception {
        ReadableMap left = write(leftHandOnly()).getMap("left");
        List<String> expected = fixtureJointNames();
        assertEquals(25, expected.size());
        List<String> actual = keys(left);
        Collections.sort(actual);
        List<String> sorted = new ArrayList<>(expected);
        Collections.sort(sorted);
        assertEquals(sorted, actual);
        assertFalse(left.hasKey("palm"));
    }

    @Test
    public void mapsEachJointByItsOpenXRIndex() throws Exception {
        ReadableMap left = write(leftHandOnly()).getMap("left");
        List<String> names = fixtureJointNames();
        // The fixture lists joints in XrHandJointEXT order from the wrist (index 1).
        for (int i = 0; i < names.size(); ++i) {
            int j = i + 1;
            ReadableMap joint = left.getMap(names.get(i));
            ReadableArray position = joint.getArray("position");
            assertEquals(3, position.size());
            assertEquals(j, position.getDouble(0), 1e-6);
            assertEquals(j + 0.5, position.getDouble(1), 1e-6);
            assertEquals(-j, position.getDouble(2), 1e-6);
            assertEquals(j / 1000.0, joint.getDouble("radius"), 1e-6);
        }
        assertEquals(HandJoints.JOINT_WRIST, 1);
    }

    @Test
    public void untrackedHandIsNull() {
        JavaOnlyMap out = write(leftHandOnly());
        assertTrue(out.hasKey("right"));
        assertEquals(ReadableType.Null, out.getType("right"));
        assertEquals(ReadableType.Map, out.getType("left"));
    }

    @Test
    public void handWithAnInvalidJointIsNull() {
        float[] joints = leftHandOnly();
        joints[HandJoints.jointOffset(HandJoints.LEFT_HAND_OFFSET, 10) + HandJoints.FLAGS] =
                HandJoints.FLAG_ORIENTATION_VALID;
        assertEquals(ReadableType.Null, write(joints).getType("left"));
    }

    @Test
    public void invalidPalmDoesNotDropTheHand() {
        float[] joints = leftHandOnly();
        joints[HandJoints.jointOffset(HandJoints.LEFT_HAND_OFFSET, HandJoints.JOINT_PALM)
                + HandJoints.FLAGS] = 0;
        assertEquals(ReadableType.Map, write(joints).getType("left"));
    }

    @Test
    public void bothHandsGoneIsTwoNulls() {
        JavaOnlyMap out = write(new float[HandJoints.FLOAT_COUNT]);
        assertEquals(ReadableType.Null, out.getType("left"));
        assertEquals(ReadableType.Null, out.getType("right"));
    }

    @Test
    public void everyContainerComesFromTheFactoryNeverAJavaCollection() {
        final int[] made = {0, 0};
        HandUpdatePayload.Factory counting = new HandUpdatePayload.Factory() {
            @Override
            public WritableMap createMap() {
                made[0]++;
                return new JavaOnlyMap();
            }

            @Override
            public WritableArray createArray() {
                made[1]++;
                return new JavaOnlyArray();
            }
        };
        JavaOnlyMap out = new JavaOnlyMap();
        HandUpdatePayload.write(leftHandOnly(), out, counting);

        // One map per hand plus one per joint; valid rotations add a second array per joint.
        assertEquals(1 + 25, made[0]);
        assertEquals(2 * 25, made[1]);
        assertEquals(2, keys(out).size());

        Object left = out.getMap("left");
        assertTrue(left instanceof JavaOnlyMap);
        assertFalse(left instanceof Map);
        ReadableMap wrist = ((ReadableMap) left).getMap("wrist");
        assertTrue(wrist instanceof JavaOnlyMap);
        Object position = wrist.getArray("position");
        assertTrue(position instanceof JavaOnlyArray);
        assertFalse(position instanceof List);
        Object orientation = wrist.getArray("orientation");
        assertTrue(orientation instanceof JavaOnlyArray);
        assertFalse(orientation instanceof List);
    }

    @Test
    public void rejectsAShortArray() {
        try {
            HandUpdatePayload.write(new float[10], new JavaOnlyMap(), FACTORY);
            fail("expected IllegalArgumentException");
        } catch (IllegalArgumentException expected) {
            // ok
        }
    }
}
