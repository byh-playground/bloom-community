export const W = 960, H = 540;
export const names = ['나','Mori','Lumi','Pino'];
export const colors = ['#83c9ff','#f6b66d','#d8a5ef','#a6db83'];
export const tickHz = 20;
export const portals = [{x:480,y:112,name:'소울모리',color:'#b8a2ff',enabled:true},{x:190,y:135,name:'쌀콩팡',color:'#f4cf82'},{x:770,y:135,name:'넘모리',color:'#80d6c9'},{x:190,y:425,name:'장기모리',color:'#f2a1a1'},{x:770,y:425,name:'핀모리',color:'#8fb9ff'}];
export function createPeople(){return names.map((name,i)=>({name,color:colors[i],x:380+i*62,y:290+i%2*35,cx:400+i*62,cy:240,dx:0,dy:0}));}
