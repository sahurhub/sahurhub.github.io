// Field, stadium shells and billboards. Static details are batched per material.
function addMesh(parent,geo,mat,x=0,y=0,z=0){
 const mesh=new T.Mesh(geo,mat);mesh.position.set(x,y,z);parent.add(mesh);return mesh
}
function flat(col,props={}){return new T.MeshBasicMaterial({color:col,side:T.DoubleSide,...props})}
function quads(parent,mat=flat(0xffffff,{vertexColors:true})){
 let pos=[],uv=[],col=[],indices=[],cache=new Map();
 function quad(a,b,c,d,colour=0xffffff,u=1,v=1,ox=0,oy=0){
  let t=pos.length/3;if(!cache.has(colour))cache.set(colour,new T.Color(colour));let k=cache.get(colour);
  pos.push(...a,...b,...c,...d);for(let i=0;i<4;i++)col.push(k.r,k.g,k.b);
  uv.push(ox,oy,ox+u,oy,ox+u,oy+v,ox,oy+v);indices.push(t,t+1,t+2,t,t+2,t+3)
 }
 function end(name){
  let g=new T.BufferGeometry();for(let [k,a,n] of [['position',pos,3],['uv',uv,2],['color',col,3]])g.setAttribute(k,new T.Float32BufferAttribute(a,n));g.setIndex(indices);let mesh=addMesh(parent,g,mat);mesh.name=name;return mesh
 }
 return {quad,end}
}
// The grass plane is the pitch plus a margin that reaches under the stands: PW x PH metres.
const grassSize=P=>[2*(P.W+8+P.out),2*(P.L+7.5+P.out)];
function fieldTex(P){
 let {L,W}=P,[PW,PH]=grassSize(P);
 return canvasTex(round(27.43*PW),round(27*PH),(c,w,h)=>{
  let dice=rng(83),data=c.createImageData(w,h),arr=data.data,box=L-P.bd,six=L-P.sd;
  for(let y=0;y<h;y++){
   let z=(y/h-.5)*PH,s=abs(z),stripe=(s<box?Math.floor(s/(box/6)):s<six?Math.floor((s-box)/(P.bd-P.sd)):0)%2;
   let tone=(stripe?5:-5)*(z>=0?1:-1)+sin(z*9)*.85+sin(z*1.2)*.7;
   for(let x=0;x<w;x++){
    let a=(x/w-.5)*PW,l=(y*w+x)*4;
    let f=(dice()+dice()+dice()-1.5)*22+tone+2.7*(((x/160)|0)%2)+sin(a*65+sin(z*5))*.9+sin(a*2.1+z*.3)+cos(a*.61-z*1.5);
    let worn=max(0,1-(a*a*.063+(s-L)**2*.15))*dice()*36;
    let bri=.86+.14*max(0,1-(a*a/(1500*P.sx*P.sx)+z*z/(4000*P.sz*P.sz)));
    arr[l]=(61+f+worn)*bri;arr[l+1]=(122+f*1.27)*bri;arr[l+2]=(52+f*.82)*bri;arr[l+3]=255
   }
  }c.putImageData(data,0,0);c.translate(w/2,h/2);c.scale(w/PW,h/PH);c.strokeStyle='#f1f4df';c.fillStyle='#f3f5dd';c.lineWidth=.119;
  let arc=(x,z,r,start=0,end=tau,fill=false)=>{c.beginPath();c.arc(x,z,r,start,end);fill?c.fill():c.stroke()};
  c.strokeRect(-W,-L,2*W,L*2);c.beginPath();c.moveTo(-W,0);c.lineTo(W,0);c.stroke();arc(0,0,P.circle);arc(0,0,.16,0,tau,true);
  for(let k=0;k<2;k++){c.rotate(PI);c.strokeRect(-P.bw,L-P.bd,2*P.bw,P.bd);c.strokeRect(-P.sw,L-P.sd,2*P.sw,P.sd);arc(0,L-P.spot,.139,0,tau,true);
   let r=P.circle,gap=P.bd-P.spot;if(gap<r){let a=Math.acos(gap/r);arc(0,L-P.spot,r,1.5*PI-a,1.5*PI+a)}arc(W,L,1,PI,PI*1.5);arc(-W,L,1,PI*1.5,tau)
  }
 })
}
function blades(parent,L){
 if(!cfg.grass)return null;
 let r=rng(99),count=[0,13000,29000,57000][cfg.grass],p=[],c=[];
 for(let i=0;i<count;i++){
  let x=(r()-.5)*12,z=(r()-.5)*12,h=.019+r()*.038,d=.005+r()*.009,t=.66+r()*.5;
  p.push(x,0,z,x+d,0,z+.007,x+r()*.022,h,z+.009);for(let v of [.52,.58,1.1])c.push(.061*t*v,.224*t*v,.041*t*v)
 }
 let g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setAttribute('color',new T.Float32BufferAttribute(c,3));return addMesh(parent,g,flat(0xffffff,{vertexColors:true}))
}
function bannerTex(text,bg,fg,h=128,repeat=1){
 return canvasTex(2048,h,(c,w,h)=>{c.fillStyle=bg;c.fillRect(0,0,w,h);c.fillStyle=fg;c.font='900 '+round(h*.68)+'px Arial';c.textAlign='center';c.textBaseline='middle';
 for(let i=0;i<repeat;i++)c.fillText(text,w*(i+.5)/repeat,h*.535,w/repeat*.89)})
}
function glowTex(){
 return canvasTex(128,128,c=>{let g=c.createRadialGradient(64,64,0,64,64,64);
 g.addColorStop(0,'rgba(255,255,255,1)');g.addColorStop(.04,'rgba(241,246,255,.84)');g.addColorStop(.14,'rgba(206,222,255,.38)');g.addColorStop(.4,'rgba(173,196,250,.11)');g.addColorStop(1,'rgba(154,194,255,0)');c.fillStyle=g;c.fillRect(0,0,128,128)})
}
function crowdTex(home,away){
 const rand=rng(82),pick=list=>list[Math.floor(rand()*list.length)];
 return canvasTex(1536,512,(c,w,h)=>{
 c.scale(1.5,1.5);for(let block=0;block<2;block++)for(let f=0;f<2;f++){
  c.save();c.translate(0,block*170.667+f*85.333);
  for(let i=0;i<32;i++){
   let x=16+i*32,y=33+rand()*13-f*7;
   c.fillStyle=pick(['#1c2028','#252837','#34323a']);c.fillRect(x-11,y+22,22,43);
   let cloth=pick([block?away:home,block?away:home,block?away:home,'#76212a','#142139','#252937','#23202a','#efe5cd','#252b35','#534959','#19242c','#84848e']),skin=pick(['#e6b795','#ba7657','#d7956c','#6c4433','#d48f66']);
   c.fillStyle=cloth;c.beginPath();c.roundRect(x-12,y-6,24,37,7);c.fill();
   for(let s of [-1,1]){
    let lift=f===1?rand()>.2:rand()>.82;
    c.strokeStyle=cloth;c.lineWidth=6;c.beginPath();c.moveTo(x+s*9,y);c.lineTo(x+s*14,y+(lift?-11:15));c.lineTo(x+s*13,y+(lift?-22:24));c.stroke();c.fillStyle=skin;c.beginPath();c.arc(x+s*13,y+(lift?-22:24),3,0,tau);c.fill()
   }
   c.fillStyle=skin;c.beginPath();c.ellipse(x,y-11,6,8,0,0,tau);c.fill();
   c.fillStyle=pick(['#342521','#272224','#392524','#a78563','#1d181b']);c.beginPath();c.arc(x,y-13,6.4,PI,tau+.3);c.fill();
   if(rand()<.3){c.strokeStyle='#e8e1cf';c.lineWidth=2;c.beginPath();c.moveTo(x-7,y-4);c.lineTo(x+6,y+3);c.lineTo(x+6,y+19);c.stroke()}
  }c.restore()
 }
 })
}
function stands(parent,P,night){
 const L=P.L,side0=P.W+4.6+P.out,end0=L+5+P.out,rowScale=clamp((P.sx+P.sz)*.62,.5,1);
 const venue=cfg.venue,red=venue!==2,team=red?'#bd142b':'#234890',rnd=rng(502),main=quads(parent),lights=quads(parent);
 const crowdmap=crowdTex(team,kits(1)[0]);crowdmap.wrapS=T.RepeatWrapping;
 const fans=quads(parent,flat(night?0xb3acac:0xe3dada,{map:crowdmap,alphaTest:.42}));
 const boards=[],badges=venue===0?['THE HILL END','FOUNDRY STAND','ROAD END','MAIN STAND']:venue===1?['NORTH TERRACE','EAST STAND','SOUTH END','WEST STAND']:['CD MESETA','ESTADIO DEL SOL','CD MESETA','MESETA'];
 let glow=glowTex(),lampMat=new T.SpriteMaterial({map:glow,color:0xe1eaff,transparent:true,opacity:night?.87:.28,blending:T.AdditiveBlending,depthWrite:false});
 const crowdscale=[0,.76,.9,1][cfg.crowd];
 let fanMats=[];
 for(let j=0;j<4;j++){
  // Looking down -Z towards the Hill End. Each stand has independently generated rake, depth and roof.
  let side=j%2,span=side?end0:side0,back=side?side0:end0,dir=j>1?-1:1;
  // Smaller pitches get smaller stands (fewer rows).
  let layers=(venue===0?[[44],[26,22],[28,31],[26,10,36]][j]:venue===1?[28,7,31]:[22,15,20,21]).map(n=>max(5,round(n*rowScale)));
  function pt(u,y,d){
   let curve=P.curve,ad=abs(u);
   let x=u*(span+d)*(1-curve*.5*ad**3),z=back+d-(back+d)*curve*.5*ad**4;
   if(venue)x+=u*(back-span+d*0)*curve*.25*ad**3,z-=ad**4*(span-back)*curve*.25;
   let wave=venue===1?1-.13*ad**3:1;
   return side?[dir*z,y*wave,dir*x]:[dir*x,y*wave,-dir*z]
  }
  let blocks=side?16:12,baseY=.48,baseD=0;
  function wall(q,u,v,y,h,d,e,color,tx=1,ty=1,x=0,z=0){
   q.quad(pt(u,y,d),pt(v,y,d),pt(v,h,e),pt(u,h,e),color,tx,ty,x,z)
  }
  function sign(text,u,v,y,h,d,color,fg,repeat=1){
   let tx=bannerTex(text,color,fg,128,repeat),q=quads(parent,flat(0xffffff,{map:tx}));
   for(let k=0;k<16;k++)wall(q,mix(u,v,k/16),mix(u,v,(k+1)/16),y,h,d,d,0xffffff,1/16,1,k/16,0);
   boards.push(q.end(text))
  }
  for(let level=0;level<layers.length;level++){
   let rows=layers[level],step=level===0?.406:.508,rise=level===0?.735:.69;
   if(level>0){baseD-=3.8;baseY+=4.25}
   for(let row=0;row<rows;row++){
    let d=baseD+row*rise,y=baseY+row*step;
    for(let k=0;k<blocks;k++){
     let u=k*2/blocks-1,v=u+2/blocks,aisle=.011;
     wall(main,u,v,y,y+step,d,d+rise,red?(row%2?0x811527:0x981729):0x24408a);
     wall(main,u,u+aisle,y+.06,y+step+.06,d-.02,d+rise-.02,row%2?0x7d7476:0x524e55);
     if(row<5&&k%3===2){
      wall(main,u+aisle,v-.012,y+.11,y+step+.11,d,d+rise,0x1b1e27);continue
     }
     if(crowdscale&&rnd()<crowdscale){
      let away=j===2&&level===0&&k<4;
      wall(fans,u+aisle,v-.004,y-.16,y+1.72,d+.08,d+.08,0xffffff,(span+d)*2/blocks/20,.248,rnd(),away?0:.5)
     }
    }
   }
   for(let k=0;k<blocks;k++){
    let u=k*2/blocks-1,v=u+2/blocks;
    wall(main,u,v,baseY-.72,baseY+.08,baseD-.19,baseD-.19,red?0x9b1c2a:0x192a53);
    if(level){
     wall(main,u,v,baseY-3.9,baseY-.8,baseD+.1,baseD+.1,0x101523);
     wall(main,u,v,baseY-2.28,baseY-1.4,baseD,baseD,0x4c4650);
     for(let a=0;a<5;a++){let l=mix(u,v,a/5);wall(main,l,l+.004,baseY-2.3,baseY-1.38,baseD-.06,baseD-.06,0x191d27)}
     wall(main,u,v,baseY-2.7,baseY-2.45,baseD-.1,baseD-.1,0xaca693)
    }
   }
   if(level)sign(level===1?badges[j]:'✦    TOUCHLINE    ✦',-1,1,baseY-1.29,baseY+.22,baseD-.34,team,'#f6e8db',3);
   if(!level&&j===0&&venue===0){
    for(let a=0;a<5;a++)sign(['IRONBRIDGE','EST. 1904','WELCOME TO IRONWORKS PARK','THE FOUNDRY','STAND TOGETHER'][a],-.89+a*.37,-.62+a*.37,2.8,4.44,.58,a%2?'#fbeac7':'#b11021',a%2?'#b91827':'#fff2e0')
   }
   baseY+=rows*step;baseD+=rows*rise
  }
  let top=baseY+(venue===0&&j===0?1.35:4.45),lip=(venue===0?1.6:3.4),roof=top+lip;
  for(let k=0;k<blocks*2;k++){
   let u=k/blocks-1,v=u+1/blocks;
   wall(main,u,v,baseY-1,top+1,baseD+.14,baseD+.14,0x131824);
   wall(main,u,v,top,roof,baseD+1,-1.15,k%2?0x303744:0x343d4a);
   wall(main,u,v,roof-.22,roof+.52,-1.15,-1.15,0x7e8897);
   wall(main,u,v,roof-2.42,roof-2.18,-1,-1,0x87919e);
   wall(main,u,v,roof-2.45,roof-1.69,-1.05,-1.05,0x1b2131);
   wall(main,u,u+.003,top-.19,roof-.19,baseD,-1.3,0x828898);
   wall(main,u,u+.005,roof-2.22,roof,-1.07,-1.07,0x9ea6ae);
   for(let n=0;n<2;n++){
    let start=mix(u,v,n/2),end=mix(u,v,(n+1)/2);
    wall(main,start,start+.004,roof-1.83,roof-.18,-1.14,-1.14,0x737e8e);
    let y1=roof-(n?1.85:.28),y2=roof-(n?.28:1.85);
    main.quad(pt(start,y1,-1.22),pt(end,y2,-1.22),pt(end,y2+.132,-1.22),pt(start,y1+.132,-1.22),0x969fae);
   }
   for(let q=0;q<6;q++){
    let d=baseD*q/6,y=mix(roof,top,q/6);
    wall(main,u,v,y-.48,y-.3,d,d,0x596170)
   }
   if(k%2===0||venue===2){
    for(let a=0;a<7;a++)for(let r=0;r<2;r++){
     let from=mix(u,v,.05+a*.13);wall(lights,from,from+.102/blocks,roof-2.28+r*.3,roof-2.04+r*.3,-1.26,-1.26,night?0xfffefa:0xb6c1c7)
    }
    let sp=new T.Sprite(lampMat);sp.position.set(...pt((u+v)/2,roof-1.95,-1.64));sp.scale.set(13,11,1);parent.add(sp);
    let sp2=new T.Sprite(lampMat);sp2.position.copy(sp.position);sp2.scale.set(9,2,1);parent.add(sp2)
   }
  }
  if(venue===2)sign('✦     MESETA     ✦',-1,1,roof-6.3,roof-2.6,-1.5,'#14225b','#edebff',4);
  else sign(badges[j],-.32,.32,roof-1.65,roof-.08,-1.37,venue?'#9a0e22':'#71202a','#f8eee4');
  let words=venue===0?'STAND TOGETHER':venue===1?'KINGSGATE':'MESETA';
  for(let k=0;k<6;k++){
   let u=(k-3)/3,v=u+.333,top=.965,bottom=.038;
   if(!side&&k===2)v=-.105;if(!side&&k===3)u=.105;
   sign([words,'✦    TOUCHLINE','F O O T B A L L     /     2 6','MATCHDAY    +','PLAY  THE  GAME',words][k],u,v,bottom,top,-1.79,[team,'#152640','#f7f7ee','#14507b','#141926',team][k],k===2?'#141628':'#ffffff',k===0||k===5?1:2)
  }
  if(j===3){
   for(let s of [-1,1]){
    let u=s*.16;wall(main,u-.065,u+.065,0,2.35,-1.4,-1.18,0x182537);wall(main,u-.065,u+.065,2.3,2.45,-3,-1.19,0x64788c);
    for(let k=0;k<12;k++){let p=u-.058+.01*k;wall(main,p,p+.009,.22,1.43,-2,-1.9,0x772033)}
   }
   wall(main,-.044,.044,0,3.65,-.68,-.68,0x090d13);sign('PLAYERS',-.044,.044,3.58,4.2,-.71,team,'#ffffff')
  }
 }
 main.end('Structure');lights.end('Floodlight arrays');let people=fans.end('Supporters');
 return {crowdmap,people}
}
function goals(parent,P){
 let L=P.L,post=P.gw+.06,bar=P.gh+.06,nd=P.nd,top=nd*.66,cols=round(2*post/.2325),cw=2*post/cols,ch=bar/10;
 let frame=new T.MeshStandardMaterial({color:0xf9faf4,roughness:.6}),nets=[];
 const netTex=canvasTex(128,128,c=>{c.clearRect(0,0,128,128);c.strokeStyle='#fffcf0';c.lineWidth=3;
 for(let k=0;k<4;k++){c.strokeRect(0,k*32,128,32);c.strokeRect(k*32,0,32,128)}});netTex.wrapS=netTex.wrapT=T.RepeatWrapping;
 for(let s of [-1,1]){
  for(let x of [-post,post]){let p=addMesh(parent,new T.CylinderGeometry(.06,.06,bar+.06,12),frame,x,(bar+.06)/2,s*L);p.castShadow=true}
  let cross=addMesh(parent,new T.CylinderGeometry(.06,.06,2*post+.07,12),frame,0,bar,s*L);cross.rotation.z=PI/2;cross.castShadow=true;
  const lines=quads(parent,flat(0xffffff,{map:netTex,transparent:true,opacity:.74,depthWrite:false}));
  for(let i=0;i<cols;i++){
   let x=-post+i*cw,b=x+cw;
   for(let k=0;k<10;k++){
    let a=k/10,y=k*ch,z=s*(L+nd-a*(nd-top)),z2=z-s*(nd-top)/10;
    lines.quad([x,y,z],[b,y,z],[b,y+ch,z2],[x,y+ch,z2],0xffffff,.5,.5,i*.5,k*.5)
   }
   lines.quad([x,bar,s*L],[b,bar,s*L],[b,bar,s*(L+top)],[x,bar,s*(L+top)],0xffffff,.5,3,i*.5,0)
  }
  for(let k of [-1,1]){
   let x=post*k;lines.quad([x,0,s*L],[x,0,s*(L+nd)],[x,bar,s*(L+top)],[x,bar,s*L],0xffffff,4.4,5);
   addMesh(parent,new T.CylinderGeometry(.024,.024,1.61,8),frame,k*P.W,.805,s*L);
   let flag=addMesh(parent,new T.PlaneGeometry(.45,.32),flat(0xffd338),k*P.W+.21,1.44,s*L);flag.rotation.y=.38
  }
  let n=lines.end('Net');nets.push([n,s,n.geometry.attributes.position.array.slice()])
 }return nets
}
function buildStadium(root,size=0){
 let P=pitchFor(size,cfg.venue),L=P.L,night=cfg.time===0,wet=cfg.weather===1,cloud=cfg.weather===2;
 let colors=night?['#0a1121','#22324a','#718295']:cloud||wet?['#637689','#afbac4','#dddcd7']:cfg.time===2?['#426395','#f09b65','#fff2b9']:['#477dc7','#99c7f1','#d4e7ff'];
 let sky=canvasTex(32,512,c=>{let g=c.createLinearGradient(0,0,0,512);g.addColorStop(0,colors[0]);g.addColorStop(.36,colors[0]);g.addColorStop(.48,colors[1]);g.addColorStop(.55,colors[2]);c.fillStyle=g;c.fillRect(0,0,32,512)});
 addMesh(root,new T.SphereGeometry(198,32,32),flat(0xffffff,{map:sky,side:T.BackSide,fog:false}));
 scene.fog=new T.FogExp2(night?0x626c88:0xc3d7e1,wet?.007:night?.0045:.0037);
 let pitchMap=fieldTex(P);
 let turf=new T.MeshStandardMaterial({map:pitchMap,roughness:wet?.53:.95,metalness:.015});
 let pitch=addMesh(root,new T.PlaneGeometry(...grassSize(P)),turf);pitch.rotation.x=-PI/2;pitch.receiveShadow=true;
 const hemi=new T.HemisphereLight(night?0xe6eeff:0xfff9ed,0x8e9c77,night?1.64:1.82);root.add(hemi);
 let sun=new T.DirectionalLight(cfg.time===2?0xffc078:0xfffbf5,cloud?.94:night?1.91:2.05);root.add(sun,sun.target);
 sun.castShadow=!!cfg.shadows;let sz=cfg.shadows>1?2048:1024;sun.shadow.mapSize.set(sz,sz);Object.assign(sun.shadow.camera,{left:-13,right:13,bottom:-13,top:13,near:.5,far:72});sun.shadow.normalBias=.018;sun.shadow.bias=-.00045;sun.shadow.camera.updateProjectionMatrix();
 const rim=new T.DirectionalLight(0xcfe4ff,night?1.24:.55);rim.position.set(-12,7,-13);root.add(rim);
 const tr=stands(root,P,night),nets=goals(root,P),grass=blades(root,L);
 let rain;
 if(wet){let g=new T.BufferGeometry(),v=[];for(let i=0;i<3200;i++){let x=random()*30-15,z=random()*30-15,y=random()*19;v.push(x,y,z,x+.033,y+.28,z)}g.setAttribute('position',new T.Float32BufferAttribute(v,3));rain=new T.LineSegments(g,new T.LineBasicMaterial({color:0xd6e2eb,opacity:.34,transparent:true}));root.add(rain)}
 return {update(p,t,match){
  if(grass)grass.position.set(round(p.x),0,round(p.z));
  if(rain)rain.position.set(p.x,-(t*12%10),p.z);
  sun.position.set(p.x+15,night?29:20,p.z+12);sun.target.position.set(p.x,0,p.z);
  let party=match&&(match.state==='goal'||match.state==='celebrate');
  tr.crowdmap.offset.y=party?(Math.floor(t*5)%2?-.25:0):0;
  for(let [mesh,sign,orig] of nets){
   if(!match||(!mesh.userData.hit&&match.state!=='goal'))continue;
   let a=mesh.geometry.attributes.position,v=a.array,k=match.state==='goal'&&match.ball.z*sign>0?max(0,match.wait-.15)*.9:0;
   for(let i=0;i<v.length;i+=3){let dx=orig[i]-match.ball.x;v[i+2]=orig[i+2]+sign*.31*k*exp(-dx*dx*.4)*(.5+.5*sin(t*21))}
   a.needsUpdate=true;mesh.userData.hit=!!k
  }
 },L,P}
}

