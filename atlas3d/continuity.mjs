import {exits} from './exits.mjs?v=pit4';

// Constant work per pixel even on the full-resolution permission grid.
function average(mask,w,h,k,r,convert){
  const pitch=w+1,sum=new Uint32Array(pitch*(h+1));
  for(let y=0;y<h;y++){
    let row=0;
    for(let i=0;i<w;i++){
      row+=mask[4*(y*w+i)+k];
      const j=y*pitch+i+1;
      sum[j+pitch]=sum[j]+row;
    }
  }
  for(let y=0;y<h;y++){
    const a=Math.max(0,y-r),b=Math.min(h,y+r+1);
    for(let i=0;i<w;i++){
      const l=Math.max(0,i-r),u=Math.min(w,i+r+1);
      const n=sum[b*pitch+u]-sum[b*pitch+l]-sum[a*pitch+u]+sum[a*pitch+l];
      mask[4*(y*w+i)+k]=convert(n/((u-l)*(b-a)));
    }
  }
}
export function water(mask,w,h){
  // Require a solid core, then restore its shores. Forest shade is fragmented.
  const r=w===640?6:2;
  average(mask,w,h,1,r,v=>v>=226?255:0);
  average(mask,w,h,1,r,v=>Math.min(255,v*11));
}

export function connections({x,z,w,h,mask,buildings}){
  const step=1280/w,roads=[];
  function pixel(a,b){
    const i=Math.floor((a-x)/step),j=Math.floor((b-z)/step);
    return i<0||j<0||i>=w||j>=h?-1:4*(j*w+i);
  }
  function light(a,b){const k=pixel(a,b);return k<0?0:mask[k+2];}
  for(const [sx,sz,dx,dz,width,dirt] of exits){
    let angle=Math.atan2(dz,dx);
    if(pixel(sx+2*Math.cos(angle),sz+2*Math.sin(angle))<0)continue;
    let a=sx,b=sz,miss=0;
    const points=[[a,b]],stride=step===2?18:32;
    // Search ahead for a continuous narrow ridge. Keep the public tangent
    // through the join. Stop on water, buildings or sustained loss of signal.
    for(let i=0;i<100;i++){
      let best=-Infinity,turn=0;
      for(let j=-5;j<=5;j++){
        const heading=angle+j*.095,c=Math.cos(heading),s=Math.sin(heading);
        let score=-Math.abs(j)*8;
        const offset=Math.max(step*1.6,width*.8+3);
        for(let l=1;l<=6;l++){
          const u=a+c*l*stride/4,v=b+s*l*stride/4;
          const middle=Math.max(1,width*.28);
          score+=.5*light(u,v)+.25*(light(u-s*middle,v+c*middle)+light(u+s*middle,v-c*middle))-.48*(light(u-s*offset,v+c*offset)+light(u+s*offset,v-c*offset));
        }
        if(score>best){best=score;turn=j*.095;}
      }
      miss=best<84?miss+stride:0;
      if(miss>65)break;
      if(i)angle+=turn*.75;
      const c=Math.cos(angle),s=Math.sin(angle);
      let len=stride;
      for(let l=2;l<=stride;l+=2){
        const u=a+c*l,v=b+s*l,k=pixel(u,v);
        if(k<0||mask[k+1]>100||buildings.some(([X,Z,W,D])=>Math.abs(X-u)<(W+width)/2+2&&Math.abs(Z-v)<(D+width)/2+2)){
          len=l-2;break;
        }
      }
      if(len<5)break;
      a+=len*c;b+=len*s;points.push([a,b]);
      if(len<stride)break;
    }
    // Smooth single-pixel jumps but leave the border tangent fixed.
    for(let pass=0;pass<2;pass++){
      const before=points.slice();
      for(let j=2;j+1<points.length;j++){
        points[j]=before[j].map((p,k)=>p*.5+.25*(before[j-1][k]+before[j+1][k]));
      }
    }
    if(points.length>1)roads.push({points,width,dirt});
  }
  return roads;
}

export function finishSurvey(t){
  const {w,h,x,z,mask,buildings,roads}=t;
  // Same metric scale and three overview channels as tools/atlas3d/cover.
  const overview=new Uint8Array(320*286*4);
  function paint(a,b,r,d,channel,value,angle=0){
    const c=Math.cos(angle),s=Math.sin(angle),size=Math.max(r,d)*1.5+3;
    for(let j=Math.max(0,Math.floor((b-z-size)/4));j<Math.min(286,(b-z+size)/4);j++)
    for(let i=Math.max(0,Math.floor((a-x-size)/4));i<Math.min(320,(a-x+size)/4);i++){
      const X=x+i*4+2-a,Z=z+j*4+2-b,u=X*c+Z*s,v=Z*c-X*s;
      const edge=channel?Math.min(r-Math.abs(u),d-Math.abs(v)):r-Math.hypot(u,v);
      const k=(j*320+i)*4+channel;
      overview[k]=Math.max(overview[k],Math.min(255,Math.min(1,.5+edge/4)*value*(channel?1:.86-.07*(u+v)/r)));
    }
  }
  const step=1280/w;
  for(const {points,width} of roads)for(let i=1;i<points.length;i++){
    const [a,b]=points[i-1],[u,v]=points[i],len=Math.hypot(u-a,v-b);
    paint((a+u)/2,(b+v)/2,len/2+1,width/2,1,width>5?255:157,Math.atan2(v-b,u-a));
    // Reserve the verge and suppress duplicate image-derived tracks.
    const R=width*.5+9;
    for(let j=Math.max(0,Math.floor((Math.min(b,v)-z-R)/step));j<Math.min(h,(Math.max(b,v)-z+R)/step);j++)
    for(let l=Math.max(0,Math.floor((Math.min(a,u)-x-R)/step));l<Math.min(w,(Math.max(a,u)-x+R)/step);l++){
      const X=x+(l+.5)*step-a,Z=z+(j+.5)*step-b;
      const f=Math.min(1,Math.max(0,(X*(u-a)+Z*(v-b))/(len*len)));
      if((X-f*(u-a))**2+(Z-f*(v-b))**2<R*R){
        const k=4*(j*w+l);mask[k+2]=0;mask[k+3]=0;
      }
    }
  }
  t.trees=t.trees.filter(([a,b])=>mask[4*(Math.floor((b-z)/step)*w+Math.floor((a-x)/step))+3]);
  for(const [a,b,r] of t.trees)paint(a,b,r*.43,r*.43,0,173+r*3);
  for(const [a,b,r,d,,,,angle=0] of buildings)paint(a,b,r/2,d/2,2,255,angle*Math.PI/180);
  for(const [kind,a,b,len,angle,width] of t.details||[]){
    if(kind==='rail'||kind==='beam')paint(a,b,len/2+.5,width/2,1,kind==='beam'?255:135,angle);
  }
  const radius=Math.round(20/step);
  for(let pass=0;pass<2;pass++)average(mask,w,h,0,radius,v=>v);
  // Drop isolated highlights before overwriting the source channels.
  const source=mask.slice();
  const offsets=[4,4*w,4*w-4,4*w+4];
  for(let k=0;k<mask.length;k+=4){
    const track=source[k+2];
    let support=false;
    if(track>35)for(const d of offsets)if(source[k+2-d]>35&&source[k+2+d]>35){support=true;break;}
    mask[k+2]=mask[k+3]?Math.min(237,mask[k]*1.4+45):255;
    mask[k+3]=support?track:0;
  }
  t.overview=overview;
  return t;
}
