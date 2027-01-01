// Derive the hand-off from the last public segment, including the road class.
// The file contains no coordinates from outside the public rectangle.
export function exits(blocks){
  const result=new Map();
  for(const {streets} of blocks)for(const [width,x,z,u,v,,,,,dirt=0] of streets){
    for(const [a,b,c,d] of [[x,z,u,v],[u,v,x,z]]){
      if(a!==0&&a!==10240&&b!==0&&b<5719)continue;
      const key=a+','+b,row=[a,b,a-c,b-d,width,dirt];
      if(!result.has(key)||Math.abs(b-d)>Math.abs(result.get(key)[3]))result.set(key,row);
    }
  }
  return 'export const exits='+JSON.stringify([...result.values()].sort(([a,b],[c,d])=>a-c||b-d))+';\n';
}
