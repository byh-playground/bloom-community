import { W, H, village, residentScale } from '../config.js';
import { createHall } from './hall.js';
import { createScenery } from './scenery.js';

// All geometry, including upright actor planes, uses the same near plane.
export const projection = `
uniform vec3 u_eye;
uniform vec4 u_right, u_up;
uniform vec3 u_forward;
vec4 projectWorld(vec3 world) {
    vec3 delta=world-u_eye;
    float depth=dot(delta,u_forward);
    return vec4(dot(delta,u_right.xyz)*u_right.w,dot(delta,u_up.xyz)*u_up.w,depth-24.,depth);
}`;
export const viewLayout = { u_eye: '3f', u_right: '4f', u_up: '4f', u_forward: '3f' };
export function viewUniforms({ eye, right, up, forward, width, height, focal }) {
    return {
        u_eye: [eye.x, eye.y, eye.z],
        u_right: [right.x, right.y, 0, (2 * focal) / width],
        u_up: [up.x, up.y, up.z, (2 * focal) / height],
        u_forward: [forward.x, forward.y, forward.z],
    };
}
const vertex = `#version 300 es
in vec3 a_position;
in vec2 a_uv;
in vec3 a_material;
in vec4 a_bounds;
flat out vec4 bounds;
out vec2 uv;
out vec3 world;
flat out vec3 material;
${projection}
void main(){
    world=a_position;uv=a_uv;material=a_material;bounds=a_bounds;
    gl_Position=projectWorld(world);
}`;
const fragment = `#version 300 es
precision highp float;
uniform highp sampler2D u_tex;
flat in vec4 bounds;
uniform vec4 u_focus;
in vec2 uv;
in vec3 world;
flat in vec3 material;
out vec4 frag;

// Clamp each tap inside its atlas rectangle. A rotated face can otherwise
// borrow a transparent gutter or the colour of the adjacent roof tile.
vec4 sampleFace(vec2 p,vec2 size){
    return textureLod(u_tex,clamp(p,bounds.xy,bounds.zw)/size,0.);
}
vec4 filterFace(vec2 coord){
    vec2 size=vec2(textureSize(u_tex,0));
    vec2 p=coord*size;
    vec2 dx=dFdx(p),dy=dFdy(p);
    vec2 footprint=abs(dx)+abs(dy);
    // Magnified pixels keep a flat centre. Blend only over the projected edge.
    vec2 centre=floor(p)+.5;
    vec2 width=clamp(footprint,vec2(.68),vec2(1.));
    vec2 sharp=centre+sign(p-centre)*max((abs(p-centre)-.5)/width+.5,0.);
    if(max(footprint.x,footprint.y)<=.64)return sampleFace(sharp,size);
    // Oblique and distant surfaces cover multiple texels per screen pixel.
    vec2 spread=.29*smoothstep(vec2(.64),vec2(1.6),footprint);
    vec2 a=(dx+dy)*spread,b=(dx-dy)*spread;
    return .25*(sampleFace(sharp+a,size)+sampleFace(sharp-a,size)+
                sampleFace(sharp+b,size)+sampleFace(sharp-b,size));
}
void main(){
    float depth=1./gl_FragCoord.w;
    bool ground=material.z<0.;
    bool meadow=ground && (min(uv.x,uv.y)<0. || max(uv.x,uv.y)>1.);
    vec4 tex=filterFace(uv);
    if(tex.a<.48 && !meadow) discard;
    vec3 c=tex.rgb/max(tex.a,.001);
    if(material.z < -1.5){ c=tex.rgb; }else if(ground){
        // Remap the original moonlit paving and turf to sunlit ochre and grass.
        float turf=smoothstep(-.002,.055,c.g-c.b);
        vec3 paving=c*vec3(2.05,1.47,1.05)+vec3(.14,.07,.025);
        vec3 grass=c*vec3(1.98,2.30,.76)+vec3(.065,.09,.025);
        vec2 border=min(uv,1.-uv)*vec2(960.,552.);
        float blades=.5+.25*sin(world.x*.42)+.25*cos(world.y*.35);
        vec3 distant=vec3(.355,.566,.227)+blades*.044;
        c=mix(distant,mix(paving,grass,turf),smoothstep(0.,24.,min(border.x,border.y)));
        c*=.96+.04*sin(.067*world.x+.03*world.y);
    }else{
        c*=vec3(1.12,1.055,1.)*material.x;
        c+=material.y*vec3(.38,.25,.08);
    }
    if(material.z>=-1.) c=mix(c,vec3(1.,.855,.65),smoothstep(580.,1310.,depth)*.87);
    float opacity=1.;
    if(!ground && depth<u_focus.z-4.){
        // Continuous cutaway centred on the local resident, even during a swing.
        float d=length(gl_FragCoord.xy-u_focus.xy)/u_focus.w;
        opacity=mix(.085,1.,smoothstep(28.,52.,d));
    }
    frag=vec4(c*opacity,opacity);
}`;

function shade(points) {
    const [a, b, c, d] = points;
    const e = c.map((v, i) => v - a[i]),
        f = d.map((v, i) => v - b[i]);
    let x = e[1] * f[2] - e[2] * f[1],
        y = e[2] * f[0] - e[0] * f[2],
        z = e[0] * f[1] - e[1] * f[0];
    const length = Math.hypot(x, y, z) || 1;
    if (z < 0) {
        x = -x;
        y = -y;
        z = -z;
    }
    return 0.79 + 0.38 * Math.max(0, (-0.52 * x + 0.46 * y + 0.72 * z) / length);
}

// Upload a static triangle list per material; no geometry rebuild on camera movement.
function mesh(device, texture, objects, materialType = 1) {
    const vertices = [];
    for (const object of objects)
        for (const { points, uv, light = 0 } of object.faces) {
            const [x, y, w, h] = uv;
            const value = materialType < 0 ? 1 : shade(points);
            for (const i of [0, 1, 2, 0, 2, 3]) {
                const u = (x + (i === 1 || i === 2 ? w : 0)) / texture.width;
                const v = (y + (i >= 2 ? h : 0)) / texture.height;
                vertices.push(
                    ...points[i],
                    u,
                    v,
                    value,
                    light,
                    materialType,
                    x + 0.5,
                    y + 0.5,
                    x + w - 0.5,
                    y + h - 0.5,
                );
            }
        }
    const data = new Float32Array(vertices);
    const buffer = device.createVertexBuffer({ capacityBytes: data.byteLength });
    const tex = device.createTexture(texture, { filter: 'linear' });
    let generation = -1;
    return {
        draw(pipeline, uniforms) {
            if (generation !== device.stats.restores) {
                device.uploadVertices(buffer, data);
                generation = device.stats.restores;
            }
            device.draw({
                pipeline,
                buffer,
                count: data.length / 12,
                depth: true,
                textures: [tex],
                uniforms,
            });
        },
        dispose() {
            device.deleteVertexBuffer(buffer);
            device.deleteTexture(tex);
        },
    };
}
function shadeGround(ground, objects) {
    const c = ground.getContext('2d');
    for (const o of objects) {
        if (o.height > 200) continue;
        const x = o.x + o.height * 0.18,
            y = o.y - o.height * 0.14;
        c.save();
        c.translate(x, y);
        c.rotate(-0.53);
        c.scale(o.width * 0.52 + o.height * 0.24, Math.max(5, o.depth * 0.58));
        const shadow = c.createRadialGradient(0, 0, 0.18, 0, 0, 1);
        shadow.addColorStop(0, '#111629a8');
        shadow.addColorStop(0.75, '#11233873');
        shadow.addColorStop(1, '#14283800');
        c.fillStyle = shadow;
        c.fillRect(-1, -1, 2, 2);
        c.restore();
    }
}
export function createWorldPass(device, map) {
    const scenery = map.indoor ? createHall(map) : createScenery(map);
    const objects = [...scenery.objects, ...map.buildings];
    const lamps = objects.filter((o) => o.lamp).map((o) => o.lamp);
    const obstacles = objects.filter((o) => o.height > 32 && o.height < 200);
    if (!map.indoor) shadeGround(map.ground, objects);
    const pipeline = device.createPipeline({
        vertex,
        fragment,
        stride: 48,
        attributes: [
            { name: 'a_position', size: 3, offset: 0 },
            { name: 'a_uv', size: 2, offset: 12 },
            { name: 'a_material', size: 3, offset: 20 },
            { name: 'a_bounds', size: 4, offset: 32 },
        ],
        uniforms: { ...viewLayout, u_tex: '1i', u_focus: '4f' },
    });
    const margin = 1800;
    const plane = mesh(
        device,
        map.ground,
        [
            {
                faces: [
                    {
                        points: [
                            [-margin, -margin, 0],
                            [W + margin, -margin, 0],
                            [W + margin, H + margin, 0],
                            [-margin, H + margin, 0],
                        ],
                        uv: [-margin, -margin, W + 2 * margin, H + 2 * margin],
                    },
                ],
            },
        ],
        map.indoor ? -2 : -1,
    );
    const groups = [
        mesh(device, scenery.texture, scenery.objects),
        ...map.buildings.map((b) => mesh(device, b.texture, [b])),
    ];
    let uniforms;
    // Labels and input badges are screen overlays; test the camera segment
    // against each building before drawing a resident hidden behind its walls.
    function hidden(camera, pose) {
        const eye = camera.eye;
        return map.buildings.some(({ x, y, width, depth, height }) => {
            let near = 0,
                far = 1;
            for (const [a, b, low, high] of [
                [pose.x, eye.x, x - width / 2, x + width / 2],
                [pose.y, eye.y, y - depth / 2, y + depth / 2],
                [village.selectionOffsetYPx, eye.z, 0, height * 0.7],
            ]) {
                if (Math.abs(b - a) < 1e-6) {
                    if (a < low || a > high) return false;
                    continue;
                }
                const t0 = (low - a) / (b - a),
                    t1 = (high - a) / (b - a);
                near = Math.max(near, Math.min(t0, t1));
                far = Math.min(far, Math.max(t0, t1));
                if (near >= far) return false;
            }
            return true;
        });
    }
    return {
        lamps,
        hidden,
        ground(camera, player) {
            const focus = camera.project(player.x, player.y, village.selectionOffsetYPx);
            uniforms = {
                ...viewUniforms(camera),
                u_tex: 0,
                u_focus: [
                    focus.x * camera.dpr,
                    (camera.height - focus.y) * camera.dpr,
                    focus.depth,
                    camera.dpr * focus.scale * residentScale,
                ],
            };
            plane.draw(pipeline, uniforms);
            const blocker = obstacles.find((o) => {
                const a = camera.project(o.x, o.y),
                    b = camera.project(o.x, o.y, o.height);
                return (
                    a.depth > 12 &&
                    a.depth < focus.depth - 5 &&
                    a.y > focus.y &&
                    b.y < focus.y &&
                    Math.abs(a.x - focus.x) < o.width * 0.45 * a.scale
                );
            });
            camera.setOccluded(
                !!blocker,
                blocker && camera.project(blocker.x, blocker.y).x < focus.x ? -1 : 1,
            );
            return !!blocker;
        },
        structures() {
            for (const group of groups) group.draw(pipeline, uniforms);
        },
        dispose() {
            plane.dispose();
            for (const group of groups) group.dispose();
            device.deletePipeline(pipeline);
        },
    };
}
