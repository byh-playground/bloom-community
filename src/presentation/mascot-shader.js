import { hats, scarves } from './avatar-art.js';
// A two-world-pixel cell follows the resident, independent of camera motion.
// Only artwork is quantized. Simulation, interpolation and the camera stay continuous.
export const vertex = `#version 300 es
in vec2 a_corner;
in vec4 i_anchor; // x,y, horizontal facing, back
in vec4 i_shape; // rx,ry,bend,taper
in vec4 i_trait; // notch,crown,family,bob
in vec4 i_tint; // RGB, gait
in vec4 i_hands; // left/right hand centers
in vec4 i_gear; // head anchor, hat ID, scarf ID
uniform vec4 u_camera, u_view;
out vec2 local;
flat out vec4 shape,trait,tint,hands,gear;
flat out vec2 face;
void main() {
    shape=i_shape; trait=i_trait; tint=i_tint; hands=i_hands; gear=i_gear; face=i_anchor.zw;
    float extent=max(shape.x+9.,abs(gear.x)+18.);
    local=mix(vec2(-extent,gear.y-20.),vec2(extent,8.),a_corner);
    vec2 w=i_anchor.xy+local;
    vec2 pixel=mat2(u_camera.xy,u_camera.zw)*w+u_view.xy;
    gl_Position=vec4(pixel/u_view.zw*vec2(2.,-2.)+vec2(-1.,1.),0,1);
}`;
export const fragment = `#version 300 es
precision highp float;
in vec2 local;
flat in vec4 shape,trait,tint,hands,gear;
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
// Head pieces are built in local dot coordinates and stay attached when turning.
void headwear(inout vec4 col, vec2 p, vec3 ink){
    vec2 h=floor((p-snap(gear.xy))/cell);
    float x=h.x, y=h.y;
    if(gear.z==${hats.sprout}.){
        float stalk=x-floor(tint.a*min(1.,-y*.2)+.5);
        if(abs(stalk)<=1. && y>=-5. && y<=0.)
            col=vec4(stalk==0.?vec3(.45,.75,.25):ink,1.);
        vec2 leaf=vec2(abs(stalk)-3.,y+5.+abs(stalk)*.42+(stalk<0.?0.:1.));
        float d=oval(leaf,vec2(3.5,2.4));
        if(d<=0.) col=vec4(d>-.8?ink:leaf.y<0.?vec3(.82,.98,.37):vec3(.33,.76,.31),1.);
    }else if(gear.z==${hats.beret}.){
        float tilt=x*sign(shape.z)*(face.x<0.?-1.:1.);
        float w=clamp(floor(shape.x/3.),5.,7.);
        vec2 v=vec2(tilt+1.,y+2.+tilt*.19);
        if(abs(x)<=1. && y>=-7. && y<=-5.) col=vec4(x==0.?vec3(1.,.74,.31):ink,1.);
        float d=oval(v,vec2(w+1.,3.9));
        if(d<=0.) col=vec4(d>-.9?ink:v.y<0.?vec3(1.,.36,.37):vec3(.8,.16,.28),1.);
        if(y>=0. && y<=1. && abs(x)<w) col=vec4(y==1.?ink:vec3(.61,.16,.29),1.);
        if(v.y<-1. && v.y>-3. && v.x<=0. && v.x>=-2.) col=vec4(1.,.78,.57,1.);
    }else if(gear.z==${hats.crown}.){
        float ax=abs(x);
        float peak=min(-7.+ax*1.5,-6.+(5.-ax)*1.4);
        if(ax<=5. && y>=peak && y<=1.){
            vec3 gold=y< -2.?vec3(1.,.91,.42):vec3(1.,.64,.16);
            if(ax==5. || y<peak+1. || y==1.) gold=ink;
            if(ax<=1. && y == -1. && face.y<.5) gold=vec3(.97,.26,.42);
            col=vec4(gold,1.);
        }
    }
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
    // Clip the wrap to the body contour. The knot follows the face;
    // the loose end sways one cell opposite the stride.
    if(gear.w>0.){
        vec3 wool=gear.w==${scarves.coral}.?vec3(.99,.31,.30):vec3(.55,.42,.98);
        float band=floor((q.y-ry*.48)/cell+1.7*x*x);
        if(d<-1. && band>=0. && band<=2.)
            col=vec4(band==2.?ink:band==0.?mix(wool,vec3(1.),.32):wool,1.);
        vec2 knot=snap(vec2(rx*(side*.30-.17),-.52*ry-4.+bob));
        vec2 tail=floor((p-knot)/cell);
        if(face.y<.5 && tail.y>=0. && tail.y<=4.){
            float edge=abs(tail.x+floor(gait*tail.y*.25+.5));
            if(edge<=2.) col=vec4(edge==2. || tail.y==4.?ink:tail.y==0.?mix(wool,vec3(1.),.42):wool*.88,1.);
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
    headwear(col,p,ink);
    frag=col;
}`;
