import * as T from '../vendor/three-0.180.0/three.module.min.js';

export function random(seed) {
  let a=seed|0;
  return ()=>{ a=(a+0x6d2b79f5)|0;let t=Math.imul(a^(a>>>15),1|a);
    t=t+Math.imul(t^(t>>>7),61|t)^t;
    return ((t^(t>>>14))>>>0)/4294967296; };
}
export const kit={stone:0,brick:1,plaster:2,steel:3,felt:4,road:5,slab:6,paint:7,
  door:32,metalDoor:33,garage:34,siding:35,glass:36,vent:37,tiles:38,worn:39,
  court:40,clear:41,blister:42,signs:43,crack:44,ground:45,coal:46,glasshouse:47};

// Deterministic diffuse swatches. Holes, projections and silhouettes are meshes.
export function swatches() {
  const size=256,n=8;
  const canvas=typeof document==='undefined'?new OffscreenCanvas(size*n,size*6):document.createElement('canvas');
  canvas.width=size*n;canvas.height=size*6;
  const g=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
  const rng=random(914);
  const rect=(x,y,w,h,color)=>{g.fillStyle=color;g.fillRect(x,y,w,h);};
  function stroke(x,y,x1,y1,w,color) {
    g.beginPath();g.moveTo(x,y);g.lineTo(x1,y1);g.lineWidth=w;g.strokeStyle=color;g.stroke();
  }
  function seam(x,y,w,h,v=false) {
    rect(x,y,w,h,'#160e085c');
    rect(x+(v?w:0),y+(v?0:h),w,h,'#fffff561');
  }
  function spots(amount,w,h,color,ny=1) {
    for(let i=0;i<amount;i++) {
      const x=rng()*size,y=rng()*size*ny;
      rect(x,y,1+rng()*w,1+rng()*h,color);
    }
  }
  function rust() {
    for(let i=0;i<10;i++){
      const x=rng()*size,y=rng()*size;
      for(let j=0;j<20;j++)rect(x+rng()*17,y+rng()*19,rng()*8,rng()*8,'#613a1b29');
    }
  }
  function weather(count) {
    for(let k=0;k<count;k++) {
      const x=rng()*size,y=rng()*size,w=4+30*rng(),h=12+100*rng();
      const f=g.createLinearGradient(0,y,0,y+h);
      f.addColorStop(0,'#2c251b19');f.addColorStop(1,'#2c251b00');
      rect(x,y,w,h,f);
      rect(x+2,y,1+rng()*4,h*1.5,f);
    }
    spots(340,3,6,'#ffe9c12b');spots(250,2,7,'#291c132c');
  }
  function base(style) {
    rect(0,0,256,256,['#d5d4ce','#d3c9b9','#d9d7d0','#bebeb9','#bab9b4','#bdbbb2','#c9c6bb','#e7e2d9'][style]||'#dbd6ca');
    if(style===1) {
      for(let i=0;i<32;i++) {
        const y=i*8;
        rect(0,y,256,1,'#f9f4e3b8');
        for(let x=i%2?-11:0;x<256;x+=22) {
          rect(x,y,1,8,'#e6decb');
          rect(x+1,y+1,21,7,'rgba(76,38,22,'+rng()*.23+')');
        }
      }
    } else if(style===0||style===6) {
      seam(0,0,256,3);seam(0,0,2,256,true);
      if(style===6){seam(128,0,2,256,true);seam(0,128,256,2);}
    } else if(style===3) {
      for(let x=0;x<256;x+=16){seam(x,0,3,256,true);rect(x+5,0,8,256,'#e5e3dd54');}
      for(let y=8;y<256;y+=125)for(let x=0;x<256;x+=32)rect(x+5,y,3,3,'#59493e');
      rust();
    } else if(style===4) {
      for(let x=0;x<256;x+=64)seam(x,0,2,256,true);
      rect(0,1,256,2,'#19171430');spots(14,47,19,'#2c23171f');
    } else if(style===5) {
      spots(4500,2,2,'#30281a46');
      spots(600,2,2,'#f2eee48c');
      for(let k=0;k<4;k++) {
        let u=rng()*190,v=rng()*190;
        for(let j=0;j<14;j++){
          const x=u+9*rng()-2,y=v+13*rng()-6;
          stroke(u,v,x,y,.8,'#322c21ac');u=x;v=y;
        }
      }
    }
    weather(style===5?4:26);
    if(style===5||style===6) {
      // Broken surface courses and faded aggregate, including irregular
      // erosion along both kerbs. Local seeds keep window variants stable.
      const dice=random(style*229);
      for(let j=0;j<280;j++){
        const a=dice()*size,b=dice()*size;
        const wear=Math.pow(Math.abs(b-128)/128,4);
        rect(a,b,1+dice()*11,1+dice()*4,'rgba(49,43,33,'+(.033+wear*.28)+')');
      }
      for(let k=0;k<8;k++){
        let x=dice()*233,y=dice()*226;
        for(let j=0;j<7+k;j++){
          const a=x-2+10*dice(),b=y-4+9*dice();
          stroke(x,y,a,b,.6,'#392c1f66');stroke(x,y+1,a,b+1,.6,'#fff8df55');
          x=a;y=b;
        }
      }
    }
  }
  function windowBay(t) {
    const row=(t-8)>>3,variant=(t-8)%8;
    base(row===0?0:row===1?1:2);
    const industrial=row===2, broken=variant===5||variant===6;
    const w=industrial?220:variant===1?108:146,h=industrial?136:122;
    const x=(size-w)/2,y=industrial?52:54;
    const dust=random(16797*t);
    const edging=g.createLinearGradient(0,0,0,256);
    edging.addColorStop(0,'#41362a4f');edging.addColorStop(.18,'#72625100');
    edging.addColorStop(.77,'#675d4300');edging.addColorStop(1,'#67554223');
    rect(0,0,256,256,edging);
    for(let i=0;i<42;i++){
      const left=dust()*256,top=dust()*144;
      rect(left,top,.4+dust()*4,7+dust()*101,'rgba(61,56,46,'+(.012+.087*dust())+')');
    }
    const frame=variant===4?'#736455':variant===6?'#615a50':'#e2ddcb';
    rect(x-10,y-9,w+20,h+22,'#745f4d45');rect(x-7,y-6,w+14,h+15,'#60554898');
    rect(x-3,y-3,w+6,h+7,'#35352f');rect(x+3,y+3,w-6,h-6,frame);
    const cols=industrial?5:variant===1?2:3,rows=industrial?3:2;
    const cw=(w-14)/cols,bright=variant===3||variant===7;
    for(let i=0;i<cols;i++)for(let j=0;j<rows;j++){
      const a=x+7+i*cw,b=y+8+(industrial?j*40:j*31),d=industrial?37:j?76:27;
      const glass=g.createLinearGradient(a,b,a+4,b+d);
      glass.addColorStop(0,bright?'#485059':'#202628');
      glass.addColorStop(.7,bright?'#85939c':'#465155');
      glass.addColorStop(1,bright?'#756d60':'#373936');
      rect(a,b,cw-4,d,glass);
      if (variant===2 && !industrial && j===1) {
        rect(a+2,b+1,cw-8,d*.7,'#ccc6b698');
        for(let k=4;k<cw-3;k+=6)rect(a+k,b,2,d*.72,'#39322b30');
      }
      if(broken && rng()<.72) {
        rect(a,b,cw-3,d,'#191b1a');
        for(let k=0;k<5;k++)stroke(a+rng()*12,b+d,a+rng()*15,b+d-11,1,'#a8b2a7');
      }
      if(variant===7&&!industrial&&j===1){
        rect(a,b,cw-4,d*.51,'#aa9c7bab');
        for(let v=3;v<d*.51;v+=5)rect(a,b+v,cw-4,1.2,'#382f264c');
      }else if(!broken&&variant!==2){
        stroke(a+4,b+d*.7,a+cw*.6,b+.18*d,2.1,'#ddf5f33d');
      }
      if(variant===6||variant===4) {
        const ax=a+cw*.63,ay=b+d*.56;
        stroke(ax,ay,a+dust()*cw,b,.86,'#e1e4dc9d');
        stroke(ax,ay,a+cw-3,b+d*.37,.74,'#c0cfc5a6');
        stroke(ax,ay,a+1,b+d*.83,.84,'#bdcec0b0');
      }
      rect(a,b,cw-4,6,'#0407086e');rect(a,b,3,d,'#09090563');
    }
    rect(x-8,y+h,w+16,12,'#201a155e');rect(x-6,y+h-4,w+12,6,'#d7cfba');
    for(let j=0;j<16;j++)rect(x+rng()*w,y+h+8,1+rng()*5,10+rng()*65,'#35271629');
    if(variant===5)for(let i=0;i<4;i++) {
      g.save();g.translate(x-8,y+26+i*26);g.rotate(-.16+rng()*.16);
      rect(0,0,w+13,20,'#251c169d');rect(0,0,w+16,15,['#8b6947','#b29875','#6a503b'][i%3]);
      rect(0,0,w+16,2,'#d5aa80');rect(10,6,3,3,'#2b211a');rect(w,6,3,3,'#261e19');g.restore();
    }
    if(variant===6) {
      const soot=g.createRadialGradient(122,40,4,126,69,137);
      soot.addColorStop(0,'#191812cc');soot.addColorStop(1,'#2b231900');rect(0,0,256,254,soot);
      spots(55,7,30,'#1c130f55',.3);
    }
  }
  for(let id=0;id<48;id++){
    g.save();g.translate((id%8)*size,Math.floor(id/8)*size);
    g.beginPath();g.rect(0,0,size,size);g.clip();
    if(id<8)base(id);
    else if(id<32)windowBay(id);
    else if(id<=34) {
      base(0);
      rect(27,0,201,256,'#292827');rect(39,9,177,247,id===32?'#515849':'#646663');
      if(id===34)for(let y=18;y<256;y+=11)seam(40,y,174,3);
      else {
        rect(58,31,140,68,'#232a2c');rect(122,30,7,226,'#322f2c');
        rect(105,125,6,36,'#d3c9ad');rect(136,125,6,36,'#dfd1bd');rust();
      }
    }else if(id===35){base(7);for(let y=0;y<256;y+=21)seam(0,y,256,3);}
    else if(id===36){
      base(3);rect(0,0,256,256,'#2a373bed');
      for(let x=1;x<256;x+=64){
        const light=g.createLinearGradient(x,13,x+38,224);
        light.addColorStop(0,'#43535b55');light.addColorStop(.52,'#aabaaf99');
        light.addColorStop(.68,'#65767566');light.addColorStop(1,'#201e16cc');
        rect(x+7,11,54,232,light);rect(x,0,6,256,'#c8c0ad');
        rect(x+7,164,54,2,'#24252577');rect(x+7,74,54,5,'#ada495');
      }
      rect(0,5,256,8,'#d7cdb5');rect(0,243,256,9,'#817769');rect(165,84,31,151,'#514c409c');
    }
    else if(id===37){base(0);for(let y=12;y<245;y+=16){rect(12,y,232,12,'#272421');rect(12,y,232,3,'#a29a8c');}}
    else if(id===38){base(3);for(let y=0;y<256;y+=32){seam(0,y,256,5);}}
    else if(id===39){base(0);rust();weather(36);}
    else if(id===40) {
      base(5);g.strokeStyle='#e2d7bd';g.lineWidth=2;g.strokeRect(12,14,232,228);g.strokeRect(12,90,44,74);g.strokeRect(200,90,44,74);
      stroke(128,14,128,242,2,'#dbd6c1');g.beginPath();g.arc(128,128,20,0,Math.PI*2);g.stroke();
      for(const x of [18,238]){g.beginPath();g.arc(x,128,73,x<100?-1.48:1.67,x<100?1.48:4.62);g.stroke();}
      weather(15);
    }
    else if(id===41)rect(0,0,256,256,'#fff');
    else if(id===42){base(3);rust();rust();rust();weather(55);}
    else if(id===43){
      // Four letterboards share one unused cell. Painted locally, no fonts or logos fetched.
      for(const [i,title] of ['Пятёрочка','МАГНИТ','ГАЗЕТЫ','ТАБАК'].entries()){
        const y=4+62*i,bg=['#266040','#ad302a','#294b62','#6d3023'][i];
        rect(0,y-4,256,69,bg);
        g.fillStyle='#fff2d5';g.textAlign='center';g.textBaseline='middle';
        if(i<2){
          g.beginPath();
          if(!i)g.arc(33,y+31,23,0,Math.PI*2);else g.roundRect(11,y+9,44,44,9);
          g.fill();g.fillStyle='#b43124';g.font='900 38px Arial';
          g.fillText(i?'М':'5',33,y+33,38);
          if(!i){g.fillStyle='#8cba52';g.beginPath();g.ellipse(47,y+12,11,5,-.5,0,Math.PI*2);g.fill();}
        }
        g.fillStyle='#fff4d9';g.font=i<2?'bold 38px Arial':'bold 44px Arial';
        g.fillText(title,i<2?154:128,y+34,i<2?184:218);
      }
      weather(9);
    }
    else if(id===44||id===46){base(5);rust();spots(360,12,12,'#1b140c55');}
    else if(id===45){base(5);spots(550,4,12,'#b3a77466');}
    else {base(3);for(let x=0;x<256;x+=32)for(let y=0;y<256;y+=42)rect(x+1,y+2,29,39,'#222c2cca');}
    g.restore();
  }
  const pixels=g.getImageData(0,0,canvas.width,size*6);
  for(let i=0;i<pixels.data.length;i+=4){
    const shift=(rng()+rng()-1)*21;
    for(let j=i;j<i+3;j++)pixels.data[j]+=shift;
  }
  return new Uint8Array(pixels.data.buffer);
}
export function surfaces(bytes) {
  // A transferred RGBA atlas avoids stalling the UI to paint every brick.
  // The synchronous path supports browsers without a 2D OffscreenCanvas.
  const map=new T.DataTexture(bytes||swatches(),2048,1536);
  map.colorSpace=T.SRGBColorSpace;
  map.anisotropy=4;
  map.minFilter=T.LinearMipmapLinearFilter;map.magFilter=T.LinearFilter;
  map.generateMipmaps=true;map.needsUpdate=true;
  const mat=new T.MeshLambertMaterial({map,side:T.DoubleSide,vertexColors:true});
  mat.onBeforeCompile=shader=>{
    shader.vertexShader='attribute float tile; varying float swatch; varying vec3 physical;\n'+shader.vertexShader
      .replace('#include <uv_vertex>','#include <uv_vertex>\nswatch=tile;physical=position;');
    shader.fragmentShader='varying float swatch; varying vec3 physical;\n'+shader.fragmentShader
      .replace('#include <map_fragment>',`
        float id=floor(swatch+.5);
        vec2 base=vec2(mod(id,8.),floor(id/8.));
        vec2 coord=(base+.016+.968*vec2(fract(vMapUv.x),1.-fract(vMapUv.y)))/vec2(8.,6.);
        vec2 dx=dFdx(vMapUv)/vec2(8.,-6.),dy=dFdy(vMapUv)/vec2(8.,-6.);
        vec4 tx=textureGrad(map,coord,clamp(dx,-.006,.006),clamp(dy,-.006,.006));
        // A second weather layer in map space breaks up identical bays,
        // smooths material transitions and wears lane markings into the asphalt.
        vec2 st=(physical.xz+physical.y*vec2(.749,.491))*.048;
        vec2 stepUV=vec2(8.,6.);
        vec3 patina=textureGrad(map,(vec2(4.,5.)+.035+.93*fract(st))/stepUV,
                            dFdx(st)/stepUV,dFdy(st)/stepUV).rgb;
        float age=clamp(dot(patina,vec3(.39,.46,.15))-.411,-.31,.24);
        float gain=(id==4.||id==5.||id==6.)?.71:.38;
        tx.rgb*=(1.+gain*age);
        if(id==39.)tx.rgb*=1.+.67*age;
        diffuseColor*=tx;
      `);
  };
  return mat;
}
