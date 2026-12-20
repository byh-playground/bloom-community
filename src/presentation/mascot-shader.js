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
    over(col,edge,coverage(d)); over(col,c,coverage(d+.99));
}
void main(){
    float rx=shape.x,ry=shape.y, side=face.x, gait=tint.a, bob=trait.w;
    vec3 base=tint.rgb, ink=base*vec3(.45,.36,.40)+vec3(.025,.035,.028);
    vec3 dim=base*vec3(.92,.82,.83), cream=mix(base,vec3(1.,.99,.93),.76);
    vec4 col=vec4(0);
    vec2 ground=p-vec2(0,1.8);
    float shade=1.-smoothstep(.24,1.,length(ground/vec2(rx*.91,4.5)));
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
    float lit=clamp(.28-.21*x-.20*u,0.,1.);
    float underside=smoothstep(.44,.51,u+.20*x+.29*x*x);
    vec3 skin=mix(mix(base,min(vec3(1),base*1.08+.05),lit),dim,underside*.78);
    outlined(col,d,skin,ink);
    float clip=coverage(d+.99);
    float edgeLight=1.-smoothstep(1.7,3.1,-d);
    over(col,cream,edgeLight*clip*(1.-smoothstep(-.25,.28,x+.9*u))*.69);
    vec2 spec=q-vec2(-rx*.32+shape.z*rx*.32,-ry*.63);
    vec2 tilted=vec2(.90*spec.x-.43*spec.y,.43*spec.x+.90*spec.y);
    float h=min(oval(tilted,vec2(rx*.225,ry*.085+0.4)),oval(tilted+vec2(rx*.29,-.20),vec2(rx*.075,1.10)));
    over(col,mix(cream,vec3(1),.66),coverage(h)*clip);
    // Three-quarter sides retain both eyes. The away view intentionally has none.
    if(face.y<.5){
        vec2 f=q-vec2(side*.30*rx,ry*(trait.z>1.5?-.12:.035));
        float ex=rx*(side==0.?.35:.29), ey=max(2.8,ry*.161);
        vec3 eyeInk=vec3(.205,.135,.15);
        vec2 nearest=f+vec2(ex,0.), furthest=f-vec2(ex,0.);
        float e=min(oval(nearest,vec2(side<0.?1.95:2.30,ey)),
                    oval(furthest,vec2(side>0.?1.95:2.30,ey)));
        over(col,eyeInk,coverage(e)*clip);
        float glint=min(length(nearest-vec2(-.42,-ey*.42)),length(furthest-vec2(-.42,-ey*.42)))-.88;
        over(col,vec3(1),coverage(glint)*clip);
        float blush=oval(vec2(abs(f.x)-ex-3.0,f.y-4.0),vec2(rx*.15,2.05));
        vec3 cheek=trait.z>.5 && trait.z<1.5 ? vec3(.72,.96,.81) : vec3(1.,.58,.48);
        over(col,cheek,coverage(blush)*.86*clip);
        vec2 m=f-vec2(0.,ey*.78);
        float mouth=max(oval(m,vec2(3.1,3.15)),-m.y-.80);
        over(col,vec3(.41,.17,.19),coverage(mouth)*clip);
        over(col,vec3(1.,.52,.48),coverage(mouth+.55)*smoothstep(.10,1.30,m.y)*clip);
    }
    // On the front and three-quarter views one mitten wraps forward over the belly.
    if(face.y<.5){
        vec2 nearHand=side<=0.?hands.zw:hands.xy;
        vec2 a=p-nearHand;
        float mitten=oval(a,vec2(5.25,4.2));
        vec3 handTint=mix(base,dim,smoothstep(.28,.64,a.y/4.2)*.78);
        outlined(col,mitten,handTint,ink);
    }
    frag=col;
}`;
