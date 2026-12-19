import { W,H,portals } from '../config.js';
export function createRenderer(canvas){
const c=canvas.getContext('2d');
function rect(x,y,w,h,color){c.fillStyle=color;c.fillRect(Math.round(x),Math.round(y),w,h)}
function text(t,x,y,color='#fff',size=13){c.font='bold '+size+'px system-ui';c.textAlign='center';c.fillStyle='#172b26';c.fillText(t,x+1,y+2);c.fillStyle=color;c.fillText(t,x,y)}
const bg=document.createElement('canvas');bg.width=W;bg.height=H;const b=bg.getContext('2d');let seed=42;function rand(){seed=(seed*1664525+1013904223)>>>0;return seed/4294967296}
b.fillStyle='#52794b';b.fillRect(0,0,W,H);for(let i=0;i<3500;i++){b.fillStyle=['#5c824f','#476c46','#729358'][i%3];b.fillRect(rand()*W,rand()*H,3+rand()*5,2)}
b.fillStyle='#a89a75';b.fillRect(0,235,W,100);b.fillRect(425,0,110,H);b.fillRect(140,100,680,65);b.fillRect(140,390,680,65);
for(let i=0;i<900;i++){let x=rand()*W,y=rand()*H;if((y>235&&y<335)||(x>425&&x<535)||(x>140&&x<820&&((y>100&&y<165)||(y>390&&y<455)))){b.fillStyle='#c0b18a55';b.fillRect(x,y,8,3)}}
for(let i=0;i<32;i++){let x=25+rand()*910,y=20+rand()*500;if((x>120&&x<840)||(y>215&&y<350))continue;b.fillStyle='#344f37';b.fillRect(x-17,y-12,34,25);b.fillStyle='#735a3b';b.fillRect(x-4,y,8,22);b.fillStyle='#365c3b';b.fillRect(x-23,y-27,46,35);b.fillStyle='#628c50';b.fillRect(x-17,y-32,33,25)}
function draw(t,people,party){c.drawImage(bg,0,0);for(const p of portals){c.save();c.shadowColor=p.color;c.shadowBlur=14+Math.sin(t/300)*5;c.strokeStyle=p.color;c.lineWidth=5;c.beginPath();c.ellipse(p.x,p.y,25,35,0,0,Math.PI*2);c.stroke();c.shadowBlur=0;c.fillStyle='#263f4d';c.fill();c.restore();text(p.name,p.x,p.y+51,p.color);if(!p.enabled)text('준비 중',p.x,p.y+65,'#e2dfca',10)}
if(party!==null){c.strokeStyle='#f4d8a0';c.lineWidth=3;c.beginPath();c.moveTo(people[0].x,people[0].y-12);c.lineTo(people[party].x,people[party].y-12);c.stroke()}
for(const p of [...people].sort((a,b)=>a.y-b.y)){let x=p.x,y=p.y,bob=Math.abs(p.dx)+Math.abs(p.dy)>0?Math.sin(t/75)*2:0;c.fillStyle='#182c2855';c.beginPath();c.ellipse(x,y+3,17,6,0,0,7);c.fill();rect(x-12,y-27+bob,24,23,p.color);rect(x-10,y-43+bob,20,19,'#e9bd93');rect(x-12,y-47+bob,24,9,'#674c39');rect(x-6,y-35+bob,3,4,'#23312d');rect(x+4,y-35+bob,3,4,'#23312d');rect(x-9,y-4,7,7,'#36434a');rect(x+3,y-4,7,7,'#36434a');text(p.name,x,y-54,p.color);for(const [i,k] of ['W','A','S','D'].entries()){const on=[p.dy<0,p.dx<0,p.dy>0,p.dx>0][i];rect(x-26+i*13,y+12,12,13,on?p.color:'#263e39');text(k,x-20+i*13,y+22,on?'#172b26':'#d6e1d5',9)}c.strokeStyle=p.color;c.setLineDash([3,5]);c.beginPath();c.moveTo(x,y-22);c.lineTo(p.cx,p.cy);c.stroke();c.setLineDash([]);c.fillStyle=p.color;c.beginPath();c.moveTo(p.cx,p.cy);c.lineTo(p.cx+5,p.cy+17);c.lineTo(p.cx+9,p.cy+9);c.lineTo(p.cx+17,p.cy+7);c.closePath();c.fill();text(p.name,p.cx+24,p.cy+4,p.color,10)}
const g=c.createRadialGradient(W/2,H/2,120,W/2,H/2,540);g.addColorStop(0,'#0000');g.addColorStop(1,'#102b3055');c.fillStyle=g;c.fillRect(0,0,W,H)}

return {draw};
}
