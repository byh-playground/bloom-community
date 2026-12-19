import {ActionState,createDOMInput} from '../vendor/input.js';
import {FramePacer} from '../vendor/simloop.js';
const $=id=>document.getElementById(id), canvas=$('world'), c=canvas.getContext('2d'), actions=new ActionState(), pacer=new FramePacer({minHz:60});
const W=960,H=540, names=['나','Mori','Lumi','Pino'], colors=['#83c9ff','#f6b66d','#d8a5ef','#a6db83'];
const people=names.map((name,i)=>({name,x:380+i*62,y:290+i%2*35,cx:400+i*62,cy:240,color:colors[i],dx:0,dy:0}));
let party=null, selected=1, active=true, frame=0, last=0, pointer={}, joy=null;
const keys={KeyW:'up',KeyA:'left',KeyS:'down',KeyD:'right',ArrowUp:'up',ArrowLeft:'left',ArrowDown:'down',ArrowRight:'right'};
let input;
function bind(){input=createDOMInput({target:canvas,state:actions,keys,pointerButtons:{0:'click'},touchAction:'none',onGesture:()=>{},gestures:{tap:'select'}});}
bind();
const stick=$('stick'), knob=stick.firstElementChild;
function release(){joy=null;actions.releaseSource('joystick');knob.style.transform='';}
stick.onpointerdown=e=>{if(joy!==null)return;joy=e.pointerId;stick.setPointerCapture(joy);move(e)};
function move(e){if(e.pointerId!==joy)return;const r=stick.getBoundingClientRect(),x=e.clientX-r.left-r.width/2,y=e.clientY-r.top-r.height/2,l=Math.max(1,Math.hypot(x,y)),s=Math.min(38,l)/l;knob.style.transform='translate('+x*s+'px,'+y*s+'px)';for(const [k,v] of Object.entries({left:x<-12,right:x>12,up:y<-12,down:y>12}))actions.set(k,'joystick',v);}
stick.onpointermove=move;stick.onpointerup=stick.onpointercancel=stick.onlostpointercapture=e=>{if(e.pointerId===joy)release()};window.addEventListener('blur',release);document.addEventListener('visibilitychange',()=>{if(document.hidden)release()});
function toggle(){party=party===null?selected:null;$('party').textContent=party===null?'혼자 · AI 주민 3명':'파티 2명 · AI 동료';$('action').textContent=party===null?'손잡기':'손 놓기';}
$('action').onclick=toggle;
const portals=[{x:480,y:112,name:'소울모리',color:'#b8a2ff',enabled:true},{x:190,y:135,name:'쌀콩팡',color:'#f4cf82'},{x:770,y:135,name:'넘모리',color:'#80d6c9'},{x:190,y:425,name:'장기모리',color:'#f2a1a1'},{x:770,y:425,name:'핀모리',color:'#8fb9ff'}];
function rect(x,y,w,h,color){c.fillStyle=color;c.fillRect(Math.round(x),Math.round(y),w,h)}
function text(t,x,y,color='#fff',size=13){c.font='bold '+size+'px system-ui';c.textAlign='center';c.fillStyle='#172b26';c.fillText(t,x+1,y+2);c.fillStyle=color;c.fillText(t,x,y)}
const bg=document.createElement('canvas');bg.width=W;bg.height=H;const b=bg.getContext('2d');let seed=42;function rand(){seed=(seed*1664525+1013904223)>>>0;return seed/4294967296}
b.fillStyle='#52794b';b.fillRect(0,0,W,H);for(let i=0;i<3500;i++){b.fillStyle=['#5c824f','#476c46','#729358'][i%3];b.fillRect(rand()*W,rand()*H,3+rand()*5,2)}
b.fillStyle='#a89a75';b.fillRect(0,235,W,100);b.fillRect(425,0,110,H);b.fillRect(140,100,680,65);b.fillRect(140,390,680,65);
for(let i=0;i<900;i++){let x=rand()*W,y=rand()*H;if((y>235&&y<335)||(x>425&&x<535)||(x>140&&x<820&&((y>100&&y<165)||(y>390&&y<455)))){b.fillStyle='#c0b18a55';b.fillRect(x,y,8,3)}}
for(let i=0;i<32;i++){let x=25+rand()*910,y=20+rand()*500;if((x>120&&x<840)||(y>215&&y<350))continue;b.fillStyle='#344f37';b.fillRect(x-17,y-12,34,25);b.fillStyle='#735a3b';b.fillRect(x-4,y,8,22);b.fillStyle='#365c3b';b.fillRect(x-23,y-27,46,35);b.fillStyle='#628c50';b.fillRect(x-17,y-32,33,25)}
function draw(t){c.drawImage(bg,0,0);for(const p of portals){c.save();c.shadowColor=p.color;c.shadowBlur=14+Math.sin(t/300)*5;c.strokeStyle=p.color;c.lineWidth=5;c.beginPath();c.ellipse(p.x,p.y,25,35,0,0,Math.PI*2);c.stroke();c.shadowBlur=0;c.fillStyle='#263f4d';c.fill();c.restore();text(p.name,p.x,p.y+51,p.color);if(!p.enabled)text('준비 중',p.x,p.y+65,'#e2dfca',10)}
if(party!==null){c.strokeStyle='#f4d8a0';c.lineWidth=3;c.beginPath();c.moveTo(people[0].x,people[0].y-12);c.lineTo(people[party].x,people[party].y-12);c.stroke()}
for(const p of [...people].sort((a,b)=>a.y-b.y)){let x=p.x,y=p.y,bob=Math.abs(p.dx)+Math.abs(p.dy)>0?Math.sin(t/75)*2:0;c.fillStyle='#182c2855';c.beginPath();c.ellipse(x,y+3,17,6,0,0,7);c.fill();rect(x-12,y-27+bob,24,23,p.color);rect(x-10,y-43+bob,20,19,'#e9bd93');rect(x-12,y-47+bob,24,9,'#674c39');rect(x-6,y-35+bob,3,4,'#23312d');rect(x+4,y-35+bob,3,4,'#23312d');rect(x-9,y-4,7,7,'#36434a');rect(x+3,y-4,7,7,'#36434a');text(p.name,x,y-54,p.color);for(const [i,k] of ['W','A','S','D'].entries()){const on=[p.dy<0,p.dx<0,p.dy>0,p.dx>0][i];rect(x-26+i*13,y+12,12,13,on?p.color:'#263e39');text(k,x-20+i*13,y+22,on?'#172b26':'#d6e1d5',9)}c.strokeStyle=p.color;c.setLineDash([3,5]);c.beginPath();c.moveTo(x,y-22);c.lineTo(p.cx,p.cy);c.stroke();c.setLineDash([]);c.fillStyle=p.color;c.beginPath();c.moveTo(p.cx,p.cy);c.lineTo(p.cx+5,p.cy+17);c.lineTo(p.cx+9,p.cy+9);c.lineTo(p.cx+17,p.cy+7);c.closePath();c.fill();text(p.name,p.cx+24,p.cy+4,p.color,10)}
const g=c.createRadialGradient(W/2,H/2,120,W/2,H/2,540);g.addColorStop(0,'#0000');g.addColorStop(1,'#102b3055');c.fillStyle=g;c.fillRect(0,0,W,H)}
function tick(t){if(!active)return;frame=requestAnimationFrame(tick);if(!pacer.accept(t))return;const dt=Math.min(.05,(t-(last||t))/1000);last=t;const me=people[0], held=k=>actions.sample(k).held;me.dx=Number(held('right'))-Number(held('left'));me.dy=Number(held('down'))-Number(held('up'));if(input.sampleLatestPointerInto(pointer)){const r=canvas.getBoundingClientRect(),scale=Math.min(r.width/W,r.height/H);me.cx=(pointer.x-(r.width-W*scale)/2)/scale;me.cy=(pointer.y-(r.height-H*scale)/2)/scale}if(actions.sample('select').pressed){const p=people.findIndex((p,i)=>i>0&&Math.hypot(p.x-me.cx,p.y-20-me.cy)<35);if(p>0){selected=p;if(party===null)toggle()}if(Math.hypot(me.cx-480,me.cy-112)<45)$('portal').hidden=false}actions.consume();for(let i=1;i<people.length;i++){const p=people[i],tx=party===i?me.x+35:480+Math.sin(t/3300+i*2)*160,ty=party===i?me.y:290+Math.cos(t/4100+i)*85;const d=Math.hypot(tx-p.x,ty-p.y);p.dx=d>8?(tx-p.x)/d:0;p.dy=d>8?(ty-p.y)/d:0;p.cx=p.x+Math.sin(t/600+i)*45;p.cy=p.y-45+Math.cos(t/700+i)*20}for(const p of people){const d=Math.max(1,Math.hypot(p.dx,p.dy));p.x=Math.max(35,Math.min(W-35,p.x+p.dx/d*dt*125));p.y=Math.max(65,Math.min(H-35,p.y+p.dy/d*dt*125))}draw(t)}
frame=requestAnimationFrame(tick);
$('cancel').onclick=()=>$('portal').hidden=true;
$('enter').onclick=()=>{active=false;cancelAnimationFrame(frame);release();input.dispose();actions.releaseAll();actions.consume();$('portal').hidden=true;$('game').hidden=false;$('game').querySelector('iframe').src='https://byh-playground.github.io/bloom-soulmori/'};
$('back').onclick=()=>{$('game').querySelector('iframe').removeAttribute('src');$('game').hidden=true;bind();last=0;pacer.rebase();active=true;frame=requestAnimationFrame(tick)};
