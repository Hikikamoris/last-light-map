// The worker receives only one visible public cell's survey; it has no map, credentials or save state.
import {Batch} from './batch.mjs';
import {swatches} from './finish.mjs';
import {Ground} from './projection.mjs';
import {building} from './building.mjs';
import {prop,street} from './streets.mjs';

const ground=Object.create(Ground.prototype);
self.onmessage=({data})=>{
  if(data.samples) {
    ground.samples=data.samples;
    if(typeof OffscreenCanvas==='function') {
      try {
        const pixels=swatches();
        self.postMessage({pixels},[pixels.buffer]);
      } catch { /* Main thread uses regular Canvas2D if unavailable. */ }
    }
    return;
  }
  const {id,level,buildings,details,streets}=data;
  try {
    const b=new Batch(ground);
    for(const o of buildings)building(b,o,level);
    for(const o of details)prop(b,o,level);
    for(const o of streets)street(b,o,level);
    const mesh=b.build();
    if(!mesh){self.postMessage({id,level,empty:true});return;}
    const geo=mesh.geometry,attrs={},transfer=[];
    for(const [key,attr] of Object.entries(geo.attributes)){
      attrs[key]=[attr.array,attr.itemSize];
      transfer.push(attr.array.buffer);
    }
    const index=geo.index.array;
    transfer.push(index.buffer);
    self.postMessage({id,level,index,attrs,count:buildings.length},transfer);
  }catch(error){self.postMessage({id,level,error:error.message});}
};
