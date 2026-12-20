// A two-world-pixel cell follows the resident, independent of camera motion.
// Only artwork is quantized. Simulation, interpolation and the camera stay continuous.
export const vertex = `#version 300 es
in vec2 a_corner;
in vec4 i_anchor; // x,y, horizontal facing, back
in vec4 i_shape; // rx,ry,bend,taper
in vec4 i_trait; // notch,crown,family,bob
in vec4 i_tint; // RGB, gait
in vec4 i_hands; // left/right hand centers
uniform vec4 u_camera, u_view;
out vec2 local;
flat out vec4 shape,trait,tint,hands;
flat out vec2 face;
void main() {
    shape=i_shape; trait=i_trait; tint=i_tint; hands=i_hands; face=i_anchor.zw;
    local=mix(vec2(-shape.x-9.,-2.*shape.y-13.),vec2(shape.x+9.,8.),a_corner);
    vec2 w=i_anchor.xy+local;
    vec2 pixel=mat2(u_camera.xy,u_camera.zw)*w+u_view.xy;
    gl_Position=vec4(pixel/u_view.zw*vec2(2.,-2.)+vec2(-1.,1.),0,1);
}`;
export const fragment = `#version 300 es
precision highp float;
in vec2 local;
flat in vec4 shape,trait,tint,hands;
flat in vec2 face;
out vec4 frag;
float oval(vec2 q,vec2 r) {return (length(q/r)-1.)*min(r.x,r.y);}
const float cell=2.;
float coverage(float d){return step(d,0.);}
vec2 snap(vec2 v){return floor(v/cell+.5)*cell;}
void over(inout vec4 col,vec3 c,float a){col=vec4(c*a,a)+col*(1.-a);}
void outlined(inout vec4 col,float d,vec3 c,vec3 edge) {
    over(col,edge,coverage(d)); over(col,c,coverage(d+cell));
}
void main(){
    vec2 p=(floor(local/cell)+.5)*cell;
    float rx=shape.x,ry=shape.y, side=face.x, gait=tint.a, bob=trait.w;
    vec3 base=tint.rgb, ink=vec3(.13,.115,.21)+base*.09;
    vec3 dim=base*vec3(.88,.72,.74), cream=mix(base,vec3(1.,.99,.93),.76);
    vec4 col=vec4(0);
    vec2 ground=p-vec2(0,1.8);
    float shade=step(length(ground/vec2(rx*.91,4.5)),1.);
    over(col,vec3(.13,.17,.19),shade*.29);
    float feetX=rx*(side==0.? .43:.34);
    vec2 leftFoot=vec2(-feetX+side*gait*2.8,-3.7-max(0.,gait)*3.5);
    vec2 rightFoot=vec2(feetX-side*gait*2.8,-3.7-max(0.,-gait)*3.5);
    float feet=min(oval(p-leftFoot,vec2(5.25,5.15)),oval(p-rightFoot,vec2(5.25,5.15)));
    outlined(col,feet,dim,ink);
    float leftArm=oval(p-hands.xy,vec2(5.0,4.6)), rightArm=oval(p-hands.zw,vec2(5.0,4.6));
    float arms=face.y>.5 ? min(leftArm,rightArm) : (side<=0. ? leftArm : rightArm);
    outlined(col,arms,mix(base,dim,.44),ink);
    vec2 q=p-vec2(0,-ry-4.+bob);
    float u=q.y/ry, top=clamp(-u,0.,1.);
    float mirror=side<0.?-1.:1.;
    float x=q.x*mirror/rx-shape.z*top*top;
    float pinch=exp(-11.*(u-trait.y+.18)*(u-trait.y+.18));
    float width=max(.40,1.+shape.w*u-trait.x*pinch*mix(.59,1.,smoothstep(-.22,.3,x)));
    if(trait.z<.5){float shoulder=(u+.52)*3.8;
        width-=.12*exp(-shoulder*shoulder)*smoothstep(0.,.52,x*sign(shape.z));}
    x/=width;
    // Retain a broad grounded skirt and give the low body a little raised crown.
    float y=u;
    if(trait.z>1.5){y-=.13*x*x*smoothstep(-.3,.9,u); y+=.18*exp(-15.*(x+.10)*(x+.10))*top;}
    float d=(length(vec2(x,y))-1.)*min(rx,ry);
    float underside=u+.2*x+.29*x*x;
    vec3 skin=underside>.44 ? dim : base;
    if(underside>.77) skin=dim*.88;
    if(d>-4. && x+.9*u<-.38) skin=mix(base,cream,.54);
    outlined(col,d,skin,ink);
    if(d < -cell){
        vec2 shine=(p-snap(vec2(-rx*.32+shape.z*rx*.32,-1.63*ry-4.+bob)))/cell;
        if((abs(shine.x)<1.6 && abs(shine.y)<1.) ||
           (shine.x>1. && shine.x<2. && shine.y>0. && shine.y<2.))
            col=vec4(cream,1.);
        if(face.y<.5){
            // Keep the eye spacing and smile on whole cells at every scale.
            vec2 f=(p-snap(vec2(side*.30*rx,-ry-4.+bob+(trait.z>1.5?-.12:.035)*ry)))/cell;
            float ex=max(3.,floor(rx*(side==0.?.35:.29)/cell+.5));
            vec2 eye=vec2(abs(f.x)-ex,f.y);
            if(abs(eye.x)<1. && eye.y>=-1.5 && eye.y<1.){
                col=vec4(ink,1.);
                if(eye.y < -1. && f.x-sign(f.x)*ex<0.) col=vec4(1.);
            }
            if(abs(eye.x-2.)<1.5 && eye.y>1. && eye.y<2.)
                col=vec4(trait.z==1.?vec3(.72,.98,.77):vec3(1.,.49,.43),1.);
            if((abs(f.x)<1. && f.y>1. && f.y<2.) ||
               (abs(f.x)>1. && abs(f.x)<2. && f.y>0. && f.y<1.))
                col=vec4(ink,1.);
        }
    }
    // On the front and three-quarter views one mitten wraps forward over the belly.
    if(face.y<.5){
        vec2 nearHand=side<=0.?hands.zw:hands.xy;
        vec2 a=p-nearHand;
        float mitten=oval(a,vec2(5.25,4.2));
        vec3 handTint=mix(base,dim,step(1.,a.y)*.78);
        outlined(col,mitten,handTint,ink);
    }
    frag=col;
}`;
