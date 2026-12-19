import {createSimulationHost} from '../vendor/simulation-host.js';
import {FramePacer} from '../vendor/simloop.js';
import {createPeople} from './config.js';
import {FRAME_BYTES,readFrame} from './frame.js';
import {createRenderer} from './presentation/renderer.js';
import {createInput} from './input.js';
const $=id=>document.getElementById(id);
const canvas=$('world'),renderer=createRenderer(canvas),pacer=new FramePacer({minHz:60});
const people=createPeople();
let host,input,frame,party=null,state='loading',lastInput='';
function fail(error){console.error(error);$('hint').textContent='마을 실행 오류: '+error.message;}
function updateParty(value){party=value;$('party').textContent=party===null?'혼자 · AI 주민 3명':'파티 2명 · AI 동료';$('action').textContent=party===null?'손잡기':'손 놓기';}
function event(value){if(value.type==='party')updateParty(value.party);if(value.type==='portal'&&state==='village')$('portal').hidden=false;}
function render(t){
    if(state!=='village')return;
    frame=requestAnimationFrame(render);if(!pacer.accept(t))return;
    const {select,...command}=input.sample(),encoded=JSON.stringify(command);
    if(encoded!==lastInput){host.send({type:'input',input:command});lastInput=encoded;}
    if(select&&Number.isFinite(command.cx))host.send({type:'select',x:command.cx,y:command.cy});
    host.readFrame(bytes=>{party=readFrame(bytes,people);});
    renderer.draw(t,people,party);
}
async function start(){
    state='loading';
    host=await createSimulationHost({runtimeModuleUrl:new URL('./simulation/runtime.js',import.meta.url),frameBytes:FRAME_BYTES,mode:crossOriginIsolated?'shared':'transfer',init:{party},onEvent:event,onError:fail});
    document.documentElement.dataset.simulationMode=host.mode;
    input=createInput(canvas,$('stick'));lastInput='';pacer.rebase();state='village';frame=requestAnimationFrame(render);
}
$('action').onclick=()=>{if(state==='village')host.send({type:'toggle'});};
$('cancel').onclick=()=>$('portal').hidden=true;
$('enter').onclick=async()=>{if(state!=='village')return;state='loading';cancelAnimationFrame(frame);input.dispose();await host.close();$('portal').hidden=true;$('game').hidden=false;$('game').querySelector('iframe').src='https://byh-playground.github.io/bloom-soulmori/';state='game';};
$('back').onclick=()=>{if(state!=='game')return;$('game').querySelector('iframe').removeAttribute('src');$('game').hidden=true;start().catch(fail);};
start().catch(fail);
