// One bounded local patch. The field is in world pixels; derivatives keep its edge the
// width of a device pixel. No texture, render target, contour walk or screen-wide pass.
export const vertex = `#version 300 es
in vec2 a_corner;
in vec4 i_anchor; // x,y, horizontal facing, back
in vec4 i_shape; // rx,ry,bend,taper
in vec4 i_trait; // notch,crown,family,bob
in vec4 i_tint; // RGB, gait
in vec4 i_hands; // left/right hand centers
uniform vec4 u_camera, u_view;
out vec2 p;
flat out vec4 shape,trait,tint,hands;
flat out vec2 face;
void main() {
    shape=i_shape; trait=i_trait; tint=i_tint; hands=i_hands; face=i_anchor.zw;
    p=mix(vec2(-shape.x-9.,-2.*shape.y-13.),vec2(shape.x+9.,8.),a_corner);
    vec2 w=i_anchor.xy+p;
    vec2 pixel=mat2(u_camera.xy,u_camera.zw)*w+u_view.xy;
    gl_Position=vec4(pixel/u_view.zw*vec2(2.,-2.)+vec2(-1.,1.),0,1);
}`;
export const fragment = `#version 300 es
precision highp float;
in vec2 p;
flat in vec4 shape,trait,tint,hands;
flat in vec2 face;
out vec4 frag;
float oval(vec2 q,vec2 r) {return (length(q/r)-1.)*min(r.x,r.y);}
float coverage(float d){float aa=max(.24,.55*fwidth(d));return 1.-smoothstep(-aa,aa,d);}
void over(inout vec4 col,vec3 c,float a){col=vec4(c*a,a)+col*(1.-a);}
void outlined(inout vec4 col,float d,vec3 c,vec3 edge) {
    over(col,edge,coverage(d)); over(col,c,coverage(d+1.35));
}
void main(){
    float rx=shape.x,ry=shape.y, side=face.x, gait=tint.a, bob=trait.w;
    vec3 base=tint.rgb, ink=base*vec3(.45,.36,.40)+vec3(.025,.035,.028);
    vec3 dim=base*vec3(.81,.78,.78), cream=mix(base,vec3(1.,.99,.93),.76);
    vec4 col=vec4(0);
    vec2 ground=p-vec2(0,1.8);
    float shade=1.-smoothstep(.24,1.,length(ground/vec2(rx*.91,4.5)));
    over(col,vec3(.13,.17,.19),shade*.29);
    float feetX=rx*(side==0.? .46:.36);
    vec2 leftFoot=vec2(-feetX+side*gait*2.8,-1.8-max(0.,gait)*3.5);
    vec2 rightFoot=vec2(feetX-side*gait*2.8,-1.8-max(0.,-gait)*3.5);
    float feet=min(oval(p-leftFoot,vec2(4.5,4.2)),oval(p-rightFoot,vec2(4.5,4.2)));
    outlined(col,feet,dim,ink);
    float arms=min(oval(p-hands.xy,vec2(5.0,5.8)),oval(p-hands.zw,vec2(5.0,5.8)));
    outlined(col,arms,mix(base,dim,.44),ink);
    vec2 q=p-vec2(0,-ry-4.+bob);
    float u=q.y/ry, top=clamp(-u,0.,1.);
    float mirror=side<0.?-1.:1.;
    float x=q.x*mirror/rx-shape.z*top*top;
    float pinch=exp(-14.*(u+trait.y-.36)*(u+trait.y-.36));
    float width=max(.37,1.+shape.w*u-trait.x*pinch*smoothstep(-.12,.52,x));
    x/=width;
    // A low, softly squared base on the butter family, not a scaled teardrop.
    float y=u;
    if(trait.z>1.5){y+=.13*x*x*smoothstep(-.6,.9,u); y-=.065*exp(-12.*(x+.17)*(x+.17))*top;}
    float d=(length(vec2(x,y))-1.)*min(rx,ry);
    float turn=side*.17;
    float lit=clamp(.27-.24*x-.22*u,0.,1.);
    float underside=smoothstep(.42,.82,u+.19*x+.08*x*x);
    vec3 skin=mix(mix(base,min(vec3(1),base*1.09+.055),lit),dim,underside*.85);
    outlined(col,d,skin,ink);
    float clip=coverage(d+2.);
    float h=oval(q-vec2(-rx*.32+shape.z*rx*.30,-ry*.60),vec2(rx*.18,ry*.12));
    over(col,cream,coverage(h)*clip*.85);
    if(face.y<.5){
        vec2 f=q-vec2((side*.36+turn)*rx,ry*(trait.z>1.5?.20:.22));
        float ex=rx*(side==0.?.32:.25), ey=ry*.145;
        vec3 eyeInk=vec3(.16,.14,.16);
        vec2 nearEye=vec2(side==0.? abs(f.x)-ex : f.x+side*ex,f.y);
        float e=oval(nearEye,vec2(2.25,ey));
        if(side!=0.)e=min(e,oval(f-vec2(side*ex,0.),vec2(1.55,ey*.82)));
        over(col,eyeInk,coverage(e)*clip);
        over(col,vec3(1),coverage(length(nearEye-vec2(-.45,-ey*.40))-.75)*clip);
        float blush=oval(vec2(abs(f.x)-ex-2.9,f.y-3.6),vec2(3.0,1.55));
        over(col,vec3(.98,.49,.48),coverage(blush)*.68*clip);
        vec2 m=f-vec2(0.,ey*.79);
        float mouth=max(oval(m,vec2(2.25,2.0)),-m.y-.15);
        over(col,eyeInk,coverage(mouth)*clip);
        over(col,vec3(.98,.56,.53),coverage(mouth)*smoothstep(.35,1.1,m.y)*clip);
    }
    frag=col;
}`;
