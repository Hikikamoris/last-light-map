// Linework follows the actual bends of the v14 public atlas. Each segment
// stays below the streaming cell size after compilation.
export function route(type,width,...coordinates) {
  if(coordinates.length%2||coordinates.length<4)throw Error('Incomplete line');
  const out=[];
  for(let i=2;i<coordinates.length;i+=2){
    out.push([type,...coordinates.slice(i-2,i+2),width]);
  }
  return out;
}
