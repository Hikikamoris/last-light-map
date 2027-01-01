// The same bays drive the mesh and the offline pedestrian network.
// Signed one-based indices distinguish opposite facades, including a cut wing.
export function isEntry(i,n,side,bays) {
  return bays ? bays.includes(side*(i+1)) : (i+3)%7===0 || (n<5&&i===1);
}
export function entrances([x,z,w0,d0,,kind,cut=0,a=0,bays],all=false) {
  if(kind==='F'||kind==='M')return []; // loading bays
  const rural=kind==='V'||kind==='L';
  const w=Math.max(w0,d0),d=Math.min(w0,d0),span=rural?w:w*(1-Math.abs(cut));
  const n=Math.max(rural?1:2,Math.round(span/(rural?kind==='V'?6.55:8.2:5.25)));
  const rot=(a+(d0>w0?90:0)+(!rural&&cut<0?180:0))*Math.PI/180;
  const c=Math.cos(rot),s=Math.sin(rot),out=[];
  if(span<=2.5)return out;
  for(const side of [1,-1])for(let i=0;i<n;i++){
    if(!all&&!(rural&&!bays?side===1&&i===Math.floor(n/2):isEntry(i,n,side,bays)))continue;
    const u=(span-w)/2+side*span*((i+.5)/n-.5);
    const at=(v,t=0)=>[x+c*(u+t)-s*side*(d/2+v),z+s*(u+t)+c*side*(d/2+v)];
    out.push({side,code:side*(i+1),at,rot,rural,u,span,w});
  }
  return out;
}
