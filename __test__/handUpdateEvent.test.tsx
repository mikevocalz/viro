/**
 * onHandUpdate reaches the app.
 *
 * Native sends the joints as "onHandUpdateViro", the name
 * VRTVRSceneNavigatorManager registers (ViroEvents.ON_HAND_UPDATE). The prop
 * used to be spread onto the native view as `onHandUpdate`, a name native never
 * registered, so a dispatched event had nowhere to land. ViroVRSceneNavigator
 * now maps it the way it maps onExitViro: the native view gets
 * `onHandUpdateViro`, and the handler passes the event on to `onHandUpdate`.
 *
 * The payload checked here is the shared fixture HandUpdatePayloadTest (JVM)
 * builds from a joints array, so both sides agree on the ViroHandJoints keys.
 */
import * as React from "react";
import type { NativeSyntheticEvent } from "react-native";
import type { ViroHandJoints, ViroHandUpdateEvent } from "../components/Types/ViroEvents";

jest.mock("react-native", () => ({
  NativeModules: {},
  Platform: { OS: "android", select: (o: any) => o.android ?? o.default, constants: {} },
  StyleSheet: { create: (s: any) => s, absoluteFill: {} },
  findNodeHandle: jest.fn(() => 1),
  // A string type renders as a host node, so the test can read the props native gets.
  requireNativeComponent: jest.fn(() => "VRTVRSceneNavigator"),
  View: "View",
  Text: "Text",
}));
jest.mock("../components/Utilities/ViroPlatform", () => ({
  isQuest: true,
  isMetaHorizonXR: true,
  isPico: false,
  isVisionOS: false,
  isWeb: false,
}));

import { ViroVRSceneNavigator } from "../components/ViroVRSceneNavigator";

const fixture: ViroHandUpdateEvent = require("./fixtures/handUpdateEvent.json");

// Every ViroHandJoints key, checked by the compiler in both directions.
const JOINT_KEYS: Record<keyof ViroHandJoints, true> = {
  wrist: true,
  thumbMetacarpal: true, thumbProximal: true, thumbDistal: true, thumbTip: true,
  indexMetacarpal: true, indexProximal: true, indexIntermediate: true, indexDistal: true, indexTip: true,
  middleMetacarpal: true, middleProximal: true, middleIntermediate: true, middleDistal: true, middleTip: true,
  ringMetacarpal: true, ringProximal: true, ringIntermediate: true, ringDistal: true, ringTip: true,
  littleMetacarpal: true, littleProximal: true, littleIntermediate: true, littleDistal: true, littleTip: true,
};

const Scene = () => null;

/** The host element ViroVRSceneNavigator renders for the native view. */
function nativeView(props: Partial<React.ComponentProps<typeof ViroVRSceneNavigator>>) {
  const navigator = new ViroVRSceneNavigator({
    initialScene: { scene: Scene },
    ...props,
  } as any);
  const root = navigator.render() as React.ReactElement<any>;
  const children = React.Children.toArray(root.props.children) as React.ReactElement<any>[];
  const view = children.find((child) => child.type === "VRTVRSceneNavigator");
  if (!view) throw new Error("native view not rendered");
  return view.props;
}

describe("ViroVRSceneNavigator onHandUpdate", () => {
  it("hands native the registered event name and passes the event to onHandUpdate", () => {
    const onHandUpdate = jest.fn();
    const props = nativeView({ onHandUpdate });

    expect(props.hasOnHandUpdateCallback).toBe(true);
    expect(typeof props.onHandUpdateViro).toBe("function");

    const event = { nativeEvent: fixture } as NativeSyntheticEvent<ViroHandUpdateEvent>;
    props.onHandUpdateViro(event);

    expect(onHandUpdate).toHaveBeenCalledTimes(1);
    expect(onHandUpdate).toHaveBeenCalledWith(event);
  });

  it("tells native nobody listens when the prop is absent", () => {
    const props = nativeView({});
    expect(props.hasOnHandUpdateCallback).toBe(false);
    expect(() => props.onHandUpdateViro({ nativeEvent: fixture })).not.toThrow();
  });

  it("uses the same event name the Android view manager registers", () => {
    const fs = require("fs");
    const path = require("path");
    const events = fs.readFileSync(
      path.join(__dirname, "../android/viro_bridge/src/main/java/com/viromedia/bridge/utility/ViroEvents.java"),
      "utf8"
    );
    expect(events).toMatch(/ON_HAND_UPDATE\s*=\s*"onHandUpdateViro"/);
    expect(nativeView({ onHandUpdate: () => {} })).toHaveProperty("onHandUpdateViro");
  });
});

describe("hand update payload", () => {
  it("carries exactly the ViroHandJoints keys, each a position and a radius", () => {
    expect(fixture.right).toBeNull();
    const left = fixture.left!;
    expect(Object.keys(left).sort()).toEqual(Object.keys(JOINT_KEYS).sort());
    for (const joint of Object.values(left)) {
      expect(Object.keys(joint).sort()).toEqual(["position", "radius"]);
      expect(joint.position).toHaveLength(3);
      joint.position.forEach((value) => expect(typeof value).toBe("number"));
      expect(typeof joint.radius).toBe("number");
    }
  });
});
