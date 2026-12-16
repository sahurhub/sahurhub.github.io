const scene=new T.Scene(),camera=new T.PerspectiveCamera(55,1,.045,245);
let renderer,stadium,stadiumKey='',arena,actors,hero,visualBall,shadow,view,film=false;
// tilt is how far the camera is pitched from its default view, in radians: + looks down, - looks up.
let aimYaw=PI,tilt=0,focus=new T.Vector3(),follow=new T.Vector3(),focusReady=false,still=0;
const TILT_UP=-.62,TILT_DOWN=.78,lookTilt=v=>clamp(v,TILT_UP,TILT_DOWN);
let playFov=55;
// Vertical field of view that gives the same horizontal view whatever the window shape (h = horizontal degrees).
const vfov=hdeg=>2*Math.atan(Math.tan(hdeg*PI/360)/clamp(camera.aspect,1.32,2.08))*180/PI;
function resize(){
 if(!renderer)return;
 const w=innerWidth,h=innerHeight;
 camera.aspect=w/h;camera.fov=playFov=vfov(cfg.fov);camera.updateProjectionMatrix();
 renderer.setPixelRatio(min(devicePixelRatio,1.3)*cfg.scale);renderer.setSize(w,h,false)
}
function resetRenderer(){
 // Release the old WebGL context too: browsers only allow a handful at once, and Apply used to leak one each time.
 if(renderer){renderer.dispose();renderer.forceContextLoss();renderer.domElement.remove()}
 renderer=new T.WebGLRenderer({antialias:cfg.aa,alpha:false,powerPreference:'high-performance',preserveDrawingBuffer:true});
 renderer.domElement.id='world';document.body.prepend(renderer.domElement);
 renderer.shadowMap.enabled=!!cfg.shadows;renderer.shadowMap.type=T.PCFSoftShadowMap;
 renderer.outputColorSpace=T.SRGBColorSpace;resize()
}
addEventListener('resize',resize);
function disposeScene(g){
 if(!g)return;
 let dupe=new Set();function drop(o){if(o&&!dupe.has(o)){o.dispose?.();dupe.add(o)}}
 g.traverse(o=>{drop(o.geometry);drop(o.material?.map);drop(o.material);drop(o.shadow);o.userData.dispose?.()});scene.remove(g)
}
function field(){
 const size=game?game.size:0,key=[cfg.venue,cfg.weather,cfg.time,cfg.crowd,cfg.grass,cfg.shadows,cfg.away,cfg.ak,size].join();
 if(key===stadiumKey)return;stadiumKey=key;disposeScene(arena);arena=new T.Group();scene.add(arena);stadium=buildStadium(arena,size);
}
function matchBall(){
 let g=new T.IcosahedronGeometry(.111,3),uv=g.attributes.position,norm=new T.Vector3(),centres=[];
 let ico=new T.IcosahedronGeometry(1),pts=ico.attributes.position;
 for(let i=0;i<pts.count;i++)centres.push(new T.Vector3().fromBufferAttribute(pts,i));
 let a=[];for(let i=0;i<uv.count;i+=3){
  norm.fromBufferAttribute(uv,i).add(new T.Vector3().fromBufferAttribute(uv,i+1)).add(new T.Vector3().fromBufferAttribute(uv,i+2)).normalize();
  let d=max(...centres.map(x=>x.dot(norm))),col=new T.Color(d>.968?0x172039:d>.953?0xe05a35:d>.938?0x647bbf:0xfffdf2);for(let j=0;j<3;j++)a.push(col.r,col.g,col.b)
 }g.setAttribute('color',new T.Float32BufferAttribute(a,3));ico.dispose();
 let ball=addMesh(actors,g,new T.MeshStandardMaterial({vertexColors:true,roughness:.62}));ball.castShadow=true;return ball
}
function resetCast(){
 disposeScene(actors);actors=new T.Group();scene.add(actors);
 let tx=canvasTex(64,64,c=>{let g=c.createRadialGradient(32,32,1,32,32,32);g.addColorStop(0,'#000b');g.addColorStop(.5,'#0005');g.addColorStop(1,'#0000');c.fillStyle=g;c.fillRect(0,0,64,64)});
 shadow=new T.MeshBasicMaterial({map:tx,transparent:true,opacity:.86,depthWrite:false});visualBall=matchBall();visualBall.userData.sh=shade(.54,.52)
}
function shade(w,h){let m=addMesh(actors,new T.PlaneGeometry(w,h),shadow);m.rotation.x=-PI/2;return m}
function titleScene(){
 field();resetCast();let p={x:0,z:0,i:10,side:0,a:-PI-.13,vx:0,vz:0,name:'MERCER',role:'ST',no:9,skin:0,look:8,hair:2,boot:0};
 hero=footballer(p,true);hero.userData.man=p;actors.add(hero);shade(1.42,.83).position.set(0,.011,0);visualBall.position.set(.39,.112,-.34);visualBall.userData.sh.position.set(.39,.012,-.34);film=true;
}
function castGame(){
 field();resetCast();film=false;focusReady=false;
 for(let p of game.all){p.body=footballer(p,p===game.me);p.shadow=shade(1.17,.72);actors.add(p.body)}
}
function remake(p){
 actors.remove(p.body);p.body.userData.dispose();p.body=footballer(p,p===game.me);actors.add(p.body)
}
function alignView(p){
 aimYaw=game.dir(p?.side??0)===-1?PI:0;tilt=0;still=0
}
// ---- Replays: the history (30 frames a second) is blended between frames, and filmed by broadcast cameras.
const celebCam={on:false,a:0},repLook=new T.Vector3(),repTarget=new T.Vector3(),repPos=new T.Vector3();let repSeg='';
function lerpMan(a,b,k){
 let o={...(k<.5?a:b)};
 for(let key of ['x','z','vx','vz','phase','anim','slide','dive','fall','jump','call'])if(typeof a[key]==='number'&&typeof b[key]==='number')o[key]=mix(a[key],b[key],k);
 o.a=a.a+angle(b.a-a.a)*k;return o
}
function historyAt(h,T,key='T'){
 let hi=h.length-1;if(hi<0)return null;if(T<=h[0][key])return h[0];if(T>=h[hi][key])return h[hi];
 let lo=0;while(hi-lo>1){let m=(lo+hi)>>1;if(h[m][key]<=T)lo=m;else hi=m}
 let A=h[lo],B=h[hi],k=(T-A[key])/(B[key]-A[key]||1),ball={...A.ball};
 for(let key of ['x','y','z','vx','vz','vy'])ball[key]=mix(A.ball[key],B.ball[key],k);
 return {T,ball,all:A.all.map((a,i)=>lerpMan(a,B.all[i]||a,k))}
}
// Which frame to draw and which camera to use, for the automatic replays (g.rep) or the one from the pause menu (g.manual).
function replayView(g){
 if(g.manual){let m=g.manual;return {frame:historyAt(g.history,m.from+m.t*.5,'f'),cam:'main',seg:'m',name:'Replay'}}
 let r=g.rep;if(!r)return null;let t=r.t,i=0;
 for(;i<r.segs.length-1;i++){let d=(r.segs[i].to-r.segs[i].from)/r.segs[i].speed;if(t<d)break;t-=d}
 let s=r.segs[i],T=min(r.at+s.from+t*s.speed,r.at+s.to);
 return {frame:historyAt(g.history,T),cam:s.cam,seg:r.at+':'+i,name:s.name,end:r.end,spot:r.spot,at:r.at,close:clamp((T-r.at+.8)/.8,0,1)}
}
// Where to film a foul from: 8 m away, side-on to the player who was fouled, with as few players as possible in between.
function closeSpot(g,spot,at){
 let P=g.P,shots=g.history.filter(h=>h.T>at-1&&h.T<at+.6).filter((h,i)=>i%3===0),best=null,low=Infinity,R=8;
 let now=shots.find(h=>h.T>=at-.05)||g.history.at(-1),man=now.all.filter(p=>!p.out).reduce((a,p)=>d2(p,spot)<d2(a,spot)?p:a);
 for(let i=0;i<24;i++){
  let a=i/24*tau,x=spot.x+sin(a)*R,z=spot.z+cos(a)*R,cost=abs(cos(a-man.a))*3;
  if(abs(x)>P.W+2.2||abs(z)>P.L-.5)continue; // not in the stands or behind a goal
  for(let h of shots)for(let p of h.all){
   if(p.out||d2(p,spot)<1.7)continue;
   let t=((p.x-x)*(spot.x-x)+(p.z-z)*(spot.z-z))/(R*R);if(t<-.1||t>1)continue;
   if(hypot(x+(spot.x-x)*t-p.x,z+(spot.z-z)*t-p.z)<.9)cost+=t<.35?3:1
  }
  if(cost<low){low=cost;best=[x,2.1,z]}
 }
 return best||[clamp(spot.x,3-P.W,P.W-3),2.1,spot.z-(spot.z>0?R:-R)]
}
function broadcastCam(v,ball,dt,g){
 let P=g.P,k=max(.55,P.s),near=v.cam==='close'?v.close:0,s=v.spot||ball;
 // Look at the ball; the close-up of a foul moves on to the player who went down.
 repTarget.set(mix(ball.x,s.x,near),mix(max(.45,ball.y*.65+.35),.75,near),mix(ball.z,s.z,near));
 if(v.seg!==repSeg){repSeg=v.seg;repLook.copy(repTarget);if(v.cam==='close')repPos.set(...closeSpot(g,s,v.at))} // a new camera: start on the ball
 repLook.lerp(repTarget,1-exp(-dt*(v.cam==='main'?3:4.6)));
 if(v.cam==='goal'){
  // Behind the goal that was scored in, high up.
  // Behind the goal, just above the net (in front of the stand).
  let e=v.end||1;camera.position.set(repLook.x*.25+1.2,P.gh+2.4,e*(P.L+P.nd+1.9));camera.fov=vfov(58)
 }else if(v.cam==='close'){
  // Close to the foul, from the side where nobody is in the way (closeSpot), zooming in a little as it happens.
  camera.position.copy(repPos);camera.fov=vfov(mix(54,40,v.close))
 }else{
  // The main TV camera: high in the stand at halfway, panning and zoomed in on play.
  camera.position.set(-(P.W+17*k),2+13*k,clamp(repLook.z*.25,-P.L*.3,P.L*.3));camera.fov=vfov(23+12*(1-P.s))
 }
 camera.lookAt(repLook)
}
function render(t,dt){
 if(film){
  let p=hero.userData.man;p.a=-PI-.23-sin(t*.27)*.11;pose(hero,p,t);
  camera.fov=48;camera.updateProjectionMatrix();camera.position.set(-.82+sin(t*.26)*.045,1.05,1.71);camera.lookAt(-.11-camera.aspect*.278,1.445,-.28);stadium.update(p,t);
 }else if(game){
  let g=game,me=g.me,ball=g.ball,tracking=cfg.tracking,rv=g.replaying?replayView(g):null,frame=rv?.frame;
  let p=frame?frame.all[g.all.indexOf(me)]:me;if(frame)ball=frame.ball;
  camera.fov=playFov;
  if(rv)broadcastCam(rv,ball,dt,g);
  else{
   if(!g.freeCam&&tracking&&still>.65&&d2(p,ball)>3.6)aimYaw+=angle(bearing(p,ball)-aimYaw)*(1-exp(-dt*3.8));
   let sy=sin(aimYaw),cy=cos(aimYaw),ch=cfg.shoulder*.88;
   follow.set(p.x,0,p.z);if(!focusReady||focus.distanceTo(follow)>25){focus.copy(follow);focusReady=true}
   let f=1-exp(-dt*(focus.distanceTo(follow)>1.8?8:22));focus.lerp(follow,f);
   let speed=hypot(p.vx,p.vz),dist=cfg.dist+min(.55,speed*.068);
   // Orbit camera. Yaw comes from aimYaw and pitch from tilt (mouse Y / right stick Y).
   // At tilt 0 it frames the player exactly as the old fixed camera did.
   let base=atan2(cfg.height-.49,cfg.dist+3.75),pitch=base+lookTilt(tilt),R=dist/cos(base),pivot=cfg.height-cfg.dist*Math.tan(base);
   let back=R*cos(pitch),camH=pivot+R*sin(pitch)+sin((p.phase||0)*2)*min(.018,.002*speed);
   let cx=focus.x-sy*back-cy*ch,cz=focus.z-cy*back+sy*ch,limit=stadium.L,wide=g.W+2.48;
   if(abs(cx)<g.P.gw+.23&&abs(cz)>limit-.19&&abs(p.z)<limit+.15)camH=max(camH,g.P.gh+.48);
   camH=max(camH,.32);
   camera.position.set(clamp(cx,-wide,wide),camH,clamp(cz,-limit-3,limit+3));
   camera.lookAt(focus.x+sy*3.75-cy*ch*.56,camH-Math.tan(pitch)*(back+3.75),focus.z+cy*3.75+sy*ch*.56);
   // Celebration camera: circles the scorer (when it is not you running about, or once your celebration starts).
   let s=g.scorer;
   if(g.state==='celebrate'&&s&&!s.out&&(s!==me||s.celeb&&s.celeb!==3)){
    if(!celebCam.on){celebCam.on=true;celebCam.a=s.a+.6}celebCam.a+=dt*.32;
    camera.position.set(s.x+sin(celebCam.a)*6.2,2.9,s.z+cos(celebCam.a)*6.2);camera.lookAt(s.x,1.15,s.z);camera.fov=vfov(50)
   }else celebCam.on=false
  }
  camera.updateProjectionMatrix();
  if(g.freeCam){camera.position.set(...g.freeCam.pos);camera.lookAt(...g.freeCam.at)}
  for(let i=0;i<g.all.length;i++){
   let own=g.all[i],p=frame?frame.all[i]:own,model=own.body;
   model.visible=own.shadow.visible=!p.out; if(p.out)continue;
   let dist=hypot(p.x-camera.position.x,p.z-camera.position.z);
   model.userData.detail(dist<(cfg.quality===0?4.5:cfg.quality>1?15:8)||own===me?1:0);pose(model,p,t);
   own.shadow.position.set(p.x,.012,p.z);own.shadow.scale.setScalar(1-(p.jump||0)*.39)
  }
  visualBall.position.set(ball.x,ball.y,ball.z);visualBall.rotation.x+=ball.vz*dt/.11;visualBall.rotation.z-=ball.vx*dt/.11;visualBall.rotation.y+=ball.spin*dt;
  visualBall.userData.sh.position.set(ball.x,.011,ball.z);visualBall.userData.sh.scale.setScalar(1+min(.8,ball.y*.15));stadium.update(p,t,game)
 }
 renderer.render(scene,camera)
}

