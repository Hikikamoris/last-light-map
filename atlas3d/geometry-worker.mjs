// The worker receives only one visible public cell's survey; it has no map, credentials or save state.
import {span} from './ranges.mjs';
import {Batch} from './batch.mjs';
import {swatches} from './finish.mjs';
import {Ground} from './projection.mjs?v=flow1';
import {building} from './building.mjs';
import {prop,street} from './streets.mjs?v=flow1';

const ground=Object.create(Ground.prototype);
self.onmessage=({data})=>{
  if(data.samples) {
    ground.samples=data.samples;
    if(data.textures!==false&&typeof OffscreenCanvas==='function') {
      try {
        const pixels=swatches();
        self.postMessage({pixels},[pixels.buffer]);
      } catch { /* Main thread uses regular Canvas2D if unavailable. */ }
    }
    return;
  }
  const {id,level,buildings,details,streets}=data;
  try {
    const b=new Batch(ground),spans=[];
    for(const [entries,generate] of [[buildings,building],[details,prop],[streets,street]]) {
      for(const row of entries){
        const first=b.pos.length,start=b.indices.length;
        generate(b,row,level);
        const box=span(b,first,start);
        if(box)spans.push(box);
      }
    }
    const mesh=b.build();
    if(!mesh){self.postMessage({id,level,empty:true});return;}
    const geo=mesh.geometry,attrs={},transfer=[];
    for(const [key,attr] of Object.entries(geo.attributes)){
      attrs[key]=[attr.array,attr.itemSize];
      transfer.push(attr.array.buffer);
    }
    const index=geo.index.array;
    transfer.push(index.buffer);
    const {center,radius}=geo.boundingSphere;
    self.postMessage({id,level,index,attrs,spans,sphere:[...center,radius],count:buildings.length},transfer);
  }catch(error){self.postMessage({id,level,error:error.message});}
};
