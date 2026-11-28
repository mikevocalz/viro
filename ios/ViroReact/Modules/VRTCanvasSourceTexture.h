//
//  VRTCanvasSourceTexture.h
//  ViroReact
//
//  Builds the texture behind a {canvasSource, width, height} material value.
//  nitro-canvas-in-Vision rive.5 and later own the IOSurface; the renderer
//  resolves it from the surface id through nitro_canvas_lookup_v2.
//

#import <Foundation/Foundation.h>
#import <ViroKit/ViroKit.h>
#include <memory>

@interface VRTCanvasSourceTexture : NSObject

/// True when a texture value is a canvasSource dictionary.
+ (BOOL)isCanvasSource:(id)json;

/// The texture for a canvasSource value, or nullptr with *error set when the
/// value is malformed or the renderer build has no lookup-by-surface-id API.
+ (std::shared_ptr<VROTexture>)textureForCanvasSource:(NSDictionary *)json
                                                error:(NSString **)error;

@end
