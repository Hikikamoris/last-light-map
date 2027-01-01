// Both terrain grids share the same cross-section at the edge of the pit.
// Distances and levels here are in model units.
export function quarry(x,z,h){
  const u=(x-10240)/392,v=(z-2480)/231;
  const a=Math.abs(u+.084*Math.sin(5*v)+.05*Math.cos(9*v+2*u));
  const b=Math.abs(v+.1*Math.sin(4*u)+.06*Math.cos(8*u+3*v)-.09*u);
  const r=Math.max(a,b,.8*a+.57*b,.48*a+.86*b);
  const step=t=>{
    const f=Math.min(1,Math.max(0,t));
    return f*f*(3-2*f);
  };
  return h*step((r-.97)*6)-8*(step((1-r)*7)+step((.76-r)*7)+step((.52-r)*7)+step((.28-r)*7));
}
