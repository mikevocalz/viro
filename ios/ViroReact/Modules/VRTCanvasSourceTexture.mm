//
//  VRTCanvasSourceTexture.mm
//  ViroReact
//

#import "VRTCanvasSourceTexture.h"
#import <React/RCTLog.h>
#import <ViroKit/VROExternalSurfaceTexture.h>
#import <ViroKit/VRONitroCanvasLookup.h>
#include <atomic>
#include <climits>
#include <cmath>

// Returns 0 and sets *error unless value is a whole number in [1, INT_MAX].
static int VRTPositiveInt(NSDictionary *json, NSString *key, NSString **error) {
    id value = json[key];
    if (![value isKindOfClass:[NSNumber class]]) {
        *error = [NSString stringWithFormat:@"canvasSource requires numeric %@", key];
        return 0;
    }
    double number = [value doubleValue];
    if (!std::isfinite(number) || number < 1 || number > INT_MAX || number != std::floor(number)) {
        *error = [NSString stringWithFormat:@"canvasSource %@ must be a positive integer", key];
        return 0;
    }
    return (int)number;
}

@implementation VRTCanvasSourceTexture

+ (BOOL)isCanvasSource:(id)json {
    return [json isKindOfClass:[NSDictionary class]] && json[@"canvasSource"] != nil;
}

+ (std::shared_ptr<VROTexture>)textureForCanvasSource:(NSDictionary *)json
                                                error:(NSString **)error {
    NSString *problem = nil;
    int surfaceId = VRTPositiveInt(json, @"canvasSource", &problem);
    int width = problem ? 0 : VRTPositiveInt(json, @"width", &problem);
    int height = problem ? 0 : VRTPositiveInt(json, @"height", &problem);
    if (problem) {
        if (error) *error = problem;
        return nullptr;
    }
    // The lookup re-resolves on a backoff, so a producer that loads later still
    // gets picked up; say once that it is not there yet.
    static std::atomic<bool> loggedUnavailable(false);
    if (!VRONitroCanvasLookup::isAvailable() && !loggedUnavailable.exchange(true)) {
        RCTLogWarn(@"[Viro] nitro_canvas_lookup_v2 is not resolvable yet; canvasSource %d stays "
                   "blank until nitro-canvas-in-Vision loads", surfaceId);
    }
    return VROExternalSurfaceTexture::createForNitroCanvasSurface(surfaceId, width, height, true);
}

+ (void)attachTexture:(std::shared_ptr<VROTexture>)texture
              context:(VRORenderContext *)context
               driver:(std::shared_ptr<VRODriver>)driver {
    std::shared_ptr<VROExternalSurfaceTexture> canvas =
        std::dynamic_pointer_cast<VROExternalSurfaceTexture>(texture);
    if (!canvas || !context || !driver) return;
    canvas->attachToFrameSynchronizer(context->getFrameSynchronizer(), driver);
}

+ (void)detachTexture:(std::shared_ptr<VROTexture>)texture {
    std::shared_ptr<VROExternalSurfaceTexture> canvas =
        std::dynamic_pointer_cast<VROExternalSurfaceTexture>(texture);
    if (canvas) canvas->detachFromFrameSynchronizer();
}

@end
