// Local debris footprints on the public park photograph.
// These are visual dressing only: no obstacles, damage scores or loot.
import {kit,random} from './finish.mjs';
import {rad} from './projection.mjs';

export function aftermath(b,[,x,z,w,d,angle],level) {
  const turn=rad(angle);
  const rng=random(x*3517+z*893);
  b.place(x,z,turn);
  const deck=(u,v)=> {
    const [wx,,wz]=b.local(u,0,v);
    return b.height(wx,wz)-b.y;
  };
  // An uneven band of fallen aggregate. Vary shape and bearing instead of
  // repeating regular cuboids. The fine dressing only costs work at close zoom.
  const stone=[0xa49685,0x816655,0xaca295,0x705043,0x766e66,0x615748,0x4a4741];
  const count=Math.floor(w*d*(level===2?.153:level?.043:.009));
  for(let i=0;i<count;i++) {
    const t=rng()*Math.PI*2,r=Math.sqrt(rng());
    const u=w*.5*r*Math.cos(t),v=d*.5*r*Math.sin(t);
    const y=deck(u,v)+.15+(1-r)*.17;
    const size=.21+(i%17===0?1.84+rng()*2.38:Math.pow(rng(),1.94)*1.94);
    const depth=size*(.35+.63*rng()),h=.16+depth*rng()*.52;
    const a=6.28*rng(),c=Math.cos(a),s=Math.sin(a);
    function point(dx,dz,dy) {
      return [u+c*dx*size-s*dz*depth,y+dy,v+s*dx*size+c*dz*depth];
    }
    const p0=point(-.46,.44,-.13),p1=point(.57,.4,-.14),p2=point(.34,-.53,-.19),p3=point(-.6,-.38,-.16);
    const tip=point(rng()*.28,rng()*.29,h),material=stone[Math.floor(rng()*stone.length)];
    b.quad(p0,p1,tip,tip,kit.worn,material);b.quad(p1,p2,tip,tip,kit.stone,material);
    b.quad(p2,p3,tip,tip,kit.worn,material);b.quad(p3,p0,tip,tip,kit.coal,material);
    if(i%17===0) {
      b.beam(point(-1.6,.1,.11),point(.91,0,.92),.21,0x664635,kit.worn);
      b.beam(point(.91,0,.92),point(1.34,.26,.23),.19,0x5f3d2c,kit.worn);
    }
  }
}
