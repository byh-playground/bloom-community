import { W,H,createPeople,tickHz,portals } from '../config.js';
import { writeFrame } from '../frame.js';
export function createSimulationRuntime(io,init){
    const people=createPeople();
    let party=init?.party??null,selected=party??1,tick=0,input={dx:0,dy:0};
    const stepMs=1000/tickHz;
    function publish(){io.publish(bytes=>writeFrame(bytes,people,party));}
    function toggle(){party=party===null?selected:null;io.emit({type:'party',party});publish();}
    function step(){
        const t=++tick*stepMs,me=people[0],commands=[input];
        for(let i=1;i<people.length;i++){
            const p=people[i],tx=party===i?me.x+35:480+Math.sin(t/3300+i*2)*160,ty=party===i?me.y:290+Math.cos(t/4100+i)*85,d=Math.hypot(tx-p.x,ty-p.y);
            commands.push({dx:d>8?(tx-p.x)/d:0,dy:d>8?(ty-p.y)/d:0,cx:p.x+Math.sin(t/600+i)*45,cy:p.y-45+Math.cos(t/700+i)*20});
        }
        for(let i=0;i<people.length;i++){
            const p=people[i],cmd=commands[i];p.dx=cmd.dx;p.dy=cmd.dy;
            if(Number.isFinite(cmd.cx)&&Number.isFinite(cmd.cy)){p.cx=cmd.cx;p.cy=cmd.cy;}
            const d=Math.max(1,Math.hypot(p.dx,p.dy));
            p.x=Math.max(35,Math.min(W-35,p.x+p.dx/d*stepMs/1000*125));
            p.y=Math.max(65,Math.min(H-35,p.y+p.dy/d*stepMs/1000*125));
        }
        publish();
    }
    const timer=setInterval(step,stepMs);publish();
    return {command(value){
        if(value.type==='input')input=value.input;
        else if(value.type==='toggle')toggle();
        else if(value.type==='select'){
            const p=people.findIndex((p,i)=>i>0&&Math.hypot(p.x-value.x,p.y-20-value.y)<35);
            if(p>0){selected=p;if(party===null)toggle();}
            if(portals.some(p=>p.enabled&&Math.hypot(value.x-p.x,value.y-p.y)<45))io.emit({type:'portal'});
        }
    },close(){clearInterval(timer);}};
}
