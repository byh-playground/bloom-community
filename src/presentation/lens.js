// Resolve the lit scene on the GPU before labels, input badges and cursors.
// Screen-space tilt shift follows the mockup; geometry itself uses a depth buffer.
const vertex = `#version 300 es
in vec2 corner;
out vec2 uv;
void main(){uv=corner*.5+.5;gl_Position=vec4(corner,0.,1.);}`;
const fragment = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D scene;
uniform vec2 pixel;
out vec4 frag;
void main(){
    vec3 raw=texture(scene,uv).rgb;
    float edge=smoothstep(.28,.52,abs(uv.y-.48));
    vec2 radius=pixel*(.7+2.6*edge);
    vec3 soft=texture(scene,uv+radius).rgb+texture(scene,uv-radius).rgb;
    radius.y=-radius.y;
    soft+=texture(scene,uv+radius).rgb+texture(scene,uv-radius).rgb;
    soft*=.25;
    // Reuse the four lens taps for high-contrast silhouettes only.
    float contrast=length(raw-soft);
    float coverage=.38*smoothstep(.06,.4,contrast);
    vec3 c=mix(raw,soft,mix(coverage,.72,edge));
    vec3 glow=max(soft-.71,vec3(0.));
    c+=glow*vec3(.32,.24,.16);
    vec2 q=uv-.5;
    c=mix(c,c*vec3(.73,.68,.78),smoothstep(.12,.5,dot(q,q)));
    frag=vec4(c,1.);
}`;

export function createLens(device) {
    const pipeline = device.createPipeline({
        vertex,
        fragment,
        stride: 8,
        attributes: [{ name: 'corner', offset: 0, size: 2 }],
        uniforms: { scene: '1i', pixel: '2f' },
    });
    const corners = new Float32Array([-1, -1, 3, -1, -1, 3]);
    const buffer = device.createVertexBuffer({ capacityBytes: corners.byteLength });
    let texture,
        generation = -1;
    return {
        draw(camera) {
            const { width, height } = device.canvas;
            if (generation !== device.stats.restores) {
                generation = device.stats.restores;
                device.uploadVertices(buffer, corners);
            }
            if (texture?.width !== width || texture.height !== height) {
                if (texture) device.deleteTexture(texture);
                texture = device.createTexture({ width, height, data: null });
            }
            device.copyFrameToTexture(texture);
            device.draw({
                pipeline,
                buffer,
                count: 3,
                textures: [texture],
                uniforms: { scene: 0, pixel: [camera.dpr / width, camera.dpr / height] },
            });
        },
        dispose() {
            if (texture) device.deleteTexture(texture);
            device.deleteVertexBuffer(buffer);
            device.deletePipeline(pipeline);
        },
    };
}
