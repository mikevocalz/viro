//
//  VRTCanvasSourceTexture.h
//  ViroReact
//
//  Builds the texture behind a {canvasSource, width, height, producer: "nitro"}
//  material value.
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
/// value is malformed or is not tagged producer: "nitro". It shows nothing until attachTexture:context:driver:.
+ (std::shared_ptr<VROTexture>)textureForCanvasSource:(NSDictionary *)json
                                                error:(NSString **)error;

/// Polls the producer every frame through the context's frame synchronizer.
/// Main (rendering) thread. A texture that is not a canvas texture is ignored.
+ (void)attachTexture:(std::shared_ptr<VROTexture>)texture
              context:(VRORenderContext *)context
               driver:(std::shared_ptr<VRODriver>)driver;

/// Stops the per-frame polling. Main (rendering) thread.
+ (void)detachTexture:(std::shared_ptr<VROTexture>)texture;

@end
