import {ActionState,createDOMInput} from '../vendor/input.js';
import {W,H} from './config.js';
export function createInput(canvas,stick){
const actions=new ActionState();let joy=null;
const keys={KeyW:'up',KeyA:'left',KeyS:'down',KeyD:'right',ArrowUp:'up',ArrowLeft:'left',ArrowDown:'down',ArrowRight:'right'};
let input;
function bind(){input=createDOMInput({target:canvas,state:actions,keys,pointerButtons:{0:'click'},touchAction:'none',onGesture:()=>{},gestures:{tap:'select'}});}
bind();
const knob=stick.firstElementChild;
function release(){joy=null;actions.releaseSource('joystick');knob.style.transform='';}
stick.onpointerdown=e=>{if(joy!==null)return;joy=e.pointerId;stick.setPointerCapture(joy);move(e)};
function move(e){if(e.pointerId!==joy)return;const r=stick.getBoundingClientRect(),x=e.clientX-r.left-r.width/2,y=e.clientY-r.top-r.height/2,l=Math.max(1,Math.hypot(x,y)),s=Math.min(38,l)/l;knob.style.transform='translate('+x*s+'px,'+y*s+'px)';for(const [k,v] of Object.entries({left:x<-12,right:x>12,up:y<-12,down:y>12}))actions.set(k,'joystick',v);}
stick.onpointermove=move;stick.onpointerup=stick.onpointercancel=stick.onlostpointercapture=e=>{if(e.pointerId===joy)release()};const visibility=()=>{if(document.hidden)release()};window.addEventListener('blur',release);document.addEventListener('visibilitychange',visibility);

const pointer={};
return {sample(){const held=k=>actions.sample(k).held;const result={dx:Number(held('right'))-Number(held('left')),dy:Number(held('down'))-Number(held('up'))};if(input.sampleLatestPointerInto(pointer)){const r=canvas.getBoundingClientRect(),scale=Math.min(r.width/W,r.height/H);result.cx=(pointer.x-(r.width-W*scale)/2)/scale;result.cy=(pointer.y-(r.height-H*scale)/2)/scale;}result.select=actions.sample('select').pressed;actions.consume();return result;},dispose(){release();input.dispose();window.removeEventListener('blur',release);document.removeEventListener('visibilitychange',visibility);stick.onpointerdown=stick.onpointermove=stick.onpointerup=stick.onpointercancel=stick.onlostpointercapture=null;}};
}
