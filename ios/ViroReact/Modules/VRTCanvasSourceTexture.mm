//
//  VRTCanvasSourceTexture.mm
//  ViroReact
//

#import "VRTCanvasSourceTexture.h"
#include <climits>
#include <cmath>

#if __has_include(<ViroKit/VROExternalSurfaceTexture.h>)
#import <ViroKit/VROExternalSurfaceTexture.h>
#define VRT_HAS_EXTERNAL_SURFACE_TEXTURE 1
#else
#define VRT_HAS_EXTERNAL_SURFACE_TEXTURE 0
#endif

// TODO(virocore-3.3.0): signature. The only call to the renderer's lookup-by-surface-id API,
// which the virocore 3.3.0 sync is adding. The signature here is assumed; when the rebuilt
// ViroKit lands, match it in this function and nowhere else. A ViroKit without the header
// returns nullptr, and the caller reports it.
static std::shared_ptr<VROTexture> VRTForNitroSurface(int surfaceId, int width, int height) {
#if VRT_HAS_EXTERNAL_SURFACE_TEXTURE
    return VROExternalSurfaceTexture::forNitroSurface(surfaceId, width, height);
#else
    return nullptr;
#endif
}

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
    std::shared_ptr<VROTexture> texture = VRTForNitroSurface(surfaceId, width, height);
    if (!texture && error) {
        *error = [NSString stringWithFormat:@"canvasSource %d: this ViroKit build cannot look up "
                  "a Nitro canvas surface by id (needs the virocore 3.3.0 renderer)", surfaceId];
    }
    return texture;
}

@end
