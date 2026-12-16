// Real time rig. Bind coordinates are metres in world space, Y up.
function canvasTex(w,h,draw,repeat=1){
 const c=document.createElement('canvas');c.width=w;c.height=h;draw(c.getContext('2d'),w,h);
 const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;
 if(repeat!==1){t.wrapS=t.wrapT=T.RepeatWrapping;t.repeat.set(repeat,repeat)}return t
}
function shirt(name,number,kit,club,variant,large){
 return canvasTex(large?1024:384,large?768:288,(ctx,w,h)=>{
 ctx.scale(w/1024,h/768);ctx.fillStyle='white';ctx.fillRect(0,0,1024,768);
 let [main,ink]=kit;
 ctx.fillStyle=main;ctx.fillRect(0,0,1024,744);
 const dice=rng(number+903);
 if(variant===0&&[2,3,4,7,16,18,21].includes(club)){
  ctx.fillStyle=ink;for(let i=-1;i<8;i++)ctx.fillRect(i*128-32,0,64,744);
  ctx.fillStyle=main;ctx.fillRect(365,90,294,490)
 }
 for(let i=0;i<1024;i+=36){
  ctx.fillStyle='rgba(0,0,0,.06)';ctx.fillRect(i,0,18,744);
  for(let j=0;j<740;j+=38){ctx.beginPath();ctx.moveTo(i,j);ctx.lineTo(i+14,j+9);ctx.lineTo(i+14,j+22);ctx.lineTo(i,j+14);ctx.fillStyle='rgba(255,255,255,.055)';ctx.fill()}
 }
 ctx.fillStyle=ink;ctx.textAlign='center';ctx.textBaseline='middle';
 for(let side of [-1,1]){
  ctx.fillRect(512+side*251,45,6,683);
  ctx.fillRect(512+side*(251+10),45,3,683);
 }
 ctx.save();ctx.translate(512,132);ctx.scale(.8,1.18);ctx.font='900 53px Arial';
 let n=name.toUpperCase().slice(0,12),step=min(44,335/n.length);
 for(let i=0;i<n.length;i++){let x=(i-(n.length-1)/2)*step;ctx.save();ctx.translate(x,x*x*.00094);ctx.rotate(x*.00185);ctx.fillText(n[i],0,0,step-1);ctx.restore()}ctx.restore();
 ctx.save();ctx.translate(512,390);ctx.scale(.64,1);ctx.font='bold 444px Arial';ctx.fillText(number,0,0,412);
 ctx.globalAlpha=.55;ctx.strokeStyle=main;ctx.lineWidth=4;ctx.strokeText(number,0,0,412);ctx.restore();
 ctx.font='bold 16px Arial';ctx.fillText('✦',512,66);
 for(let x of [0,1024]){
  ctx.font='bold 41px Arial';ctx.fillText('TOUCHLINE',x,343,306);
  ctx.font='bold 14px Arial';ctx.fillText('F O O T B A L L   C L U B',x,382)
 }
 ctx.beginPath();ctx.moveTo(78,168);ctx.lineTo(128,168);ctx.lineTo(125,210);ctx.lineTo(103,225);ctx.lineTo(81,210);ctx.closePath();ctx.fill();
 ctx.fillStyle=main;ctx.font='900 15px Arial';ctx.fillText(clubs[club]?.code||'TL',103,191);
 for(let i=0;i<3;i++){ctx.fillStyle=ink;ctx.fillRect(910+10*i,200-i*8,7,10+i*8)}
 ctx.fillStyle='#fff';ctx.fillRect(0,745,1024,23);
 if(large)for(let i=0;i<68000;i++){ctx.fillStyle=dice()>.5?'#ffffff13':'#00000013';ctx.fillRect(dice()*1024,dice()*742,1,2)}
 })
}
function decode(s){let raw=atob(s);return Uint8Array.from(raw,x=>x.charCodeAt(0))}
const templates=new Map();
function bodyMesh(id){
 if(templates.has(id))return templates.get(id);
 const [vs,fs]=id<0?athletes.lod:athletes.models[id],v=new DataView(decode(vs).buffer),f=new Uint16Array(decode(fs).buffer);
 let pos=[],norm=[],skin=[],weight=[],uv=[],mat=[],ao=[],ind=[];
 for(let a=0;a<v.byteLength;a+=14){
  for(let k=0;k<3;k++){pos.push(v.getInt16(a+k*2,true)/15000);norm.push(v.getInt8(a+6+k)/126)}
  let b=v.getUint8(a+9);skin.push(b,0,0,0);weight.push(1,0,0,0);
  mat.push(v.getUint8(a+10));uv.push(v.getUint8(a+11)/255,v.getUint8(a+12)/255);ao.push(v.getUint8(a+13)/255)
 }
 for(let k=0;k<f.length;k+=4)ind.push(f[k],f[k+1],f[k+2],f[k],f[k+2],f[k+3]);
 let g=new T.BufferGeometry();g.setIndex(ind);for(let [key,a,n] of [['position',pos,3],['normal',norm,3],['uv',uv,2],['skinWeight',weight,4]])g.setAttribute(key,new T.Float32BufferAttribute(a,n));
 g.setAttribute('skinIndex',new T.Uint16BufferAttribute(skin,4));let t={g,mat,ao};templates.set(id,t);return t
}
const skinTones=['#85432d','#582c20','#bd7751','#df9975','#9c5536','#edb38d'],bootColours=['#f4eedd','#ff683a','#182338','#9ce2f7','#baf252','#dcb05a'];
function footballer(p,hero=false){
 let root=new T.Group(),isRef=p.side===2,keep=p.role=='GK',look=p.look??p.i*11+p.side*7,face=p.hair??look%3;
 let kit=isRef?['#1a1b22','#ffffff']:keep?(p.side?['#f9be23','#172337']:['#21a367','#f0fcff']):kits(p.side);
 let [main,trim,short=main]=kit,club=p.side?cfg.away:cfg.home,variant=p.side?cfg.ak:cfg.kit;
 let skin=skinTones[p.skin??look%6],hair=['#241b18','#171317','#473328','#271b15','#352119','#100f12','#825a3a'][look%7],boot=bootColours[p.boot??look%6];
 let list=['#ffffff',short,main,trim,skin,new T.Color(skin).multiplyScalar(.55),hair,boot,'#202128','#f1f0e2','#ede2cc','#221811','#78392e',isRef?'#181919':'#f5f2df',keep?'#eef7d5':skin,trim,main].map(c=>new T.Color(c));
 let map=shirt(isRef?'':p.name,isRef?'':p.no,kit,club,isRef||keep?1:variant,hero);
 let m=new T.MeshStandardMaterial({map,vertexColors:true,roughness:.78,metalness:0});
 let bones=athletes.bind.map(([name,par,x,y,z])=>{let b=new T.Bone();b.name=name;b.position.set(x,y,z);return b});
 for(let i=bones.length-1;i>0;i--){let par=bones[athletes.bind[i][1]];bones[i].position.sub(par.position);par.add(bones[i])}
 const skeleton=new T.Skeleton(bones),cache={};let mesh=null;
 function detail(level){
  if(mesh&&mesh.userData.level===level)return;
  if(mesh)root.remove(mesh);
  if(!cache[level]){
   let {g,mat,ao}=bodyMesh(level?face:-1),geo=new T.BufferGeometry();
   geo.setIndex(g.index);for(let a in g.attributes)geo.setAttribute(a,g.attributes[a]);
   let c=new Float32Array(mat.length*3);for(let i=0;i<mat.length;i++){let a=list[mat[i]];c[i*3]=a.r*ao[i];c[i*3+1]=a.g*ao[i];c[i*3+2]=a.b*ao[i]}
   geo.setAttribute('color',new T.BufferAttribute(c,3));mesh=new T.SkinnedMesh(geo,m);mesh.frustumCulled=false;mesh.castShadow=true;mesh.userData.level=level;cache[level]=mesh
  }else mesh=cache[level];
  if(!bones[0].parent){mesh.add(bones[0]);mesh.bind(skeleton)}
  else {mesh.add(bones[0]);mesh.bind(skeleton,new T.Matrix4())}
  root.add(mesh)
 }
 detail(hero?1:0);
 let size=(p.cm||((keep?190:181)+(look%10)-5))/181;
 root.scale.set(size*(p.build||(.965+(look%9)*.012)),size,size);
 root.userData={bones,detail,dispose(){for(let a in cache)cache[a].geometry.dispose();m.dispose();map.dispose();skeleton.dispose()}};
 return root
}
function pose(model,p,t){
 let b=model.userData.bones,ph=p.phase||0,speed=hypot(p.vx,p.vz),run=clamp(speed/6.8,0,1),move=clamp(speed/1.5,0,1),s=sin(ph),off=p.i*8.32;
 let turn=angle(atan2(p.vx,p.vz)-p.a),front=cos(turn),strafe=sin(turn),low=p.low?1:0;
 let dive=sin((p.dive||0)*PI),slide=sin((p.slide||0)*PI),cheer=p.cheer?1:0,f=p.fall||0,fall=f>.74?sin((1-f)/.26*PI/2):sin(min(1,f/.24)*PI/2),jump=p.jump||0;
 let kick=p.anim||0,foot=p.foot||1,swing=kick>0?(kick>.71?-sin((1-kick)/.29*PI):sin((.71-kick)/.71*PI)):0;
 let idle=sin(t*2.3+off),bob=abs(s)*(.022+.025*run)*move;
 // The body pivots at the feet. Keeper dive: lift him so he flies (he used to sink into the grass) and roll him
 // towards the side he dives to, whichever goal he faces. Slide tackle: lean back, feet first (it used to tip forward onto the face).
 // Knocked down (p.fall runs from 1 to 0): he goes down quickly, lies on his back with one knee up, and gets up again.
 // (The fall used to push him 70 cm under the grass, so the player who was fouled disappeared.)
 model.position.set(p.x,jump+.34*dive-.6*slide+.07*fall,p.z);
 // The athlete mesh faces -Z at rest and headings use (sin a, cos a), so the yaw is a+PI.
 // (It used to be PI-a, which mirrored the body: right only when running straight up or down the pitch.)
 model.rotation.order='YXZ';model.rotation.set(.35*slide+1.46*fall,PI+p.a,(p.diveDir||1)*(Math.sign(cos(p.a))||1)*dive*1.42);
 b[0].position.y=.945+bob-.036*move-.078*low+.003*idle;
 b[0].rotation.set(0,-.11*s*move,.032*cos(ph)*move+.032*(1-move));
 b[1].rotation.set(-.045-.21*run-.14*low+.12*swing+.01*idle,.21*s*move+.24*swing*foot+.05*idle,.035*cos(ph)*move+.11*foot*swing);
 b[2].rotation.set(.042+.16*run+.02*idle,.12*sin(t+off)*(1-run)-.14*s*move,.02);
 for(let k=0;k<2;k++){
  let j=3+6*k,side=k?1:-1,cycle=s*side,lift=max(0,cos(ph)*side),shoot=side===foot?swing:0;
  let bend=.13+.25*low+(.38+.8*run)*move*lift+.15*move;
  b[j].rotation.set(.075+.21*low+cycle*(.32+.51*run)*move*front+.49*bend-.068+shoot*1.07+slide*(1.35+side*.18)+jump*.6+fall*(side>0?.72:.16),side*.045,.052*side+strafe*cycle*move*.44+slide*.35*side);
  b[j+1].rotation.x=-bend-fall*(side>0?1.15:.2)+min(0,shoot)*.97-max(0,shoot)*.19;
  b[j+2].rotation.x=.07-lift*run*.63-.4*shoot;
  b[j+3].rotation.set(-.21-cycle*move*(.43+.55*run)*front-.31*run-.023*idle,side*.07,side*(.09+.045*run+.17*low+.48*abs(swing)+cheer*1.87+dive*1.52+fall*.92+.26*jump));
  b[j+4].rotation.set(.38+.8*run+.22*low+.13*move-.73*dive,-side*.13,-side*.055);
  b[j+5].rotation.z=.055*side
 }
 // Calling for the ball: the right arm goes straight up (p.call counts down from 1.6 s).
 let call=p.call>0?min(1,(1.6-p.call)*6,p.call*4):0;
 if(call>0){
  let r=b[12].rotation;r.set(mix(r.x,.16,call),mix(r.y,0,call),mix(r.z,2.86,call));b[13].rotation.x=mix(b[13].rotation.x,.12,call);b[13].rotation.y*=1-call
 }
 if(p.celeb)celebPose(model,p,t);
}
// Goal celebrations. Bones: 0 pelvis, 1 spine, 2 head, then per side thigh, calf, foot, arm, forearm, hand
// (3-8 left, 9-14 right). Positive x on the spine leans back; positive z on the right arm raises it sideways.
function celebPose(model,p,t){
 let b=model.userData.bones,k=p.celeb,c=p.ct||0,len=(celebs[k]||{len:1}).len;
 let e=clamp(c/.22,0,1)*clamp((len-c)/.3,0,1);
 const set=(i,x,y,z)=>{let r=b[i].rotation;r.set(mix(r.x,x,e),mix(r.y,y,e),mix(r.z,z,e))};
 const arms=(f)=>{for(let [j,s] of [[3,-1],[9,1]])f(j,s)};
 if(k===1){
  // Knee slide: on both knees, leaning back, arms out wide.
  b[0].position.y=mix(b[0].position.y,.53,e);b[0].rotation.x*=1-e;
  set(1,.38,0,0);set(2,.32,0,0);
  arms((j,s)=>{set(j,.04,s*.06,s*.12);set(j+1,-1.62,0,0);set(j+2,.55,0,0);set(j+3,-.25,s*.1,s*1.9);set(j+4,.2,0,0)})
 }else if(k===2){
  // Backflip: a short crouch, a tucked flip around the hips, then arms up.
  let f=clamp((c-.18)/.95,0,1),th=tau*(f<.5?2*f*f:1-2*(1-f)*(1-f)),up=sin(PI*f)*1.15,tuck=sin(PI*f);
  let crouch=c<.18?c/.18:max(0,1-(c-.18)/.15),hc=.95;
  b[0].position.y=mix(b[0].position.y,.945-.28*crouch-.2*tuck,e);
  arms((j,s)=>{set(j,.5*crouch+1.75*tuck,0,s*.08);set(j+1,-.9*crouch-2.05*tuck,0,0);set(j+3,f>0&&f<1?.35:0,0,s*(f<1?2.6-1.2*tuck:2.4));set(j+4,.3+.9*tuck,0,0)});
  if(e>0){
   let a=PI+p.a,dz=-hc*sin(th)+.45*f;
   model.rotation.x+=th*e;model.position.y+=(up+hc-hc*cos(th))*e;
   model.position.x+=sin(a)*dz*e;model.position.z+=cos(a)*dz*e
  }
 }else if(k===3){
  // Aeroplane: arms straight out, banking from side to side as he runs.
  model.rotation.z+=sin(t*2.4)*.3*e;
  arms((j,s)=>{set(j+3,0,0,s*1.52);set(j+4,.05,0,0);set(j+5,0,0,0)})
 }else if(k===4){
  // Point to the sky: both arms up, looking up.
  let bob=sin(t*3)*.03;set(1,.14,0,0);set(2,.5+bob,0,0);
  arms((j,s)=>{set(j+3,.45,0,s*2.62);set(j+4,.05,0,0)})
 }else if(k===5){
  // Shush: right finger to the lips, chest out.
  set(1,.1,0,0);set(2,-.08,0,0);
  set(12,1.3,0,.42);set(13,2.15,0,0);set(14,0,0,-.3);
  set(6,-.1,0,-.35);set(7,.3,0,0)
 }else if(k===6){
  // Dance: hips sway, knees bounce, arms pump in turn.
  let w=t*8.5,bounce=abs(sin(w));
  b[0].position.y=mix(b[0].position.y,.9-.06*bounce,e);set(0,0,sin(w/2)*.25,sin(w/2)*.12);set(1,-.05,-sin(w/2)*.3,0);
  arms((j,s)=>{let pump=max(0,sin(w/2+(s>0?PI:0)));set(j,.25*bounce,0,0);set(j+1,-.5*bounce,0,0);set(j+3,.3,0,s*(1.1+1.4*pump));set(j+4,1.2-.8*pump,0,0)})
 }
}

