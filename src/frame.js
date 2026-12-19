import { names } from './config.js';
const fields = ['x','y','cx','cy','dx','dy'];
export const FRAME_BYTES = 4 + names.length * fields.length * 4;
export function writeFrame(bytes, people, party) {
    const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    view.setInt32(0,party ?? -1,true);
    let offset=4;
    for(const p of people) for(const k of fields){view.setFloat32(offset,p[k],true);offset+=4;}
}
export function readFrame(bytes,people){
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    let offset=4;
    for(const p of people) for(const k of fields){p[k]=view.getFloat32(offset,true);offset+=4;}
    const party=view.getInt32(0,true);
    return party<0?null:party;
}
