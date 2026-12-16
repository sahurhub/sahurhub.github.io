// controls is one object for the whole session: your player keeps a reference to it (p.ctl), so it is changed in place.
let down={},held=null,controls={x:0,y:0,moving:false,strength:0,aim:PI},wasLocked=false,padState=[],activePad=null,prevTick=performance.now(),accumulator=0,elapsed=0,frameTimes=[],everLocked=false;
function resetInput(){down={};held=null;Object.assign(controls,{x:0,y:0,moving:false,strength:0,sprint:false,close:false,skill:false});wasLocked=false}
function pointer(){
 let r=renderer.domElement.requestPointerLock?.();r?.catch(()=>{})
}
function resume(){
 if(!game)return;mode='play';game.manual=null;ui.innerHTML='';unfit();hud.hidden=false;resetInput();pointer();prevTick=performance.now();audio.start()
}
function startGame(){
 save('cfg',cfg);audio.start();game=new Match(kind,drills[drill]);alignView(game.me);resize();castGame();
 if(game.practice&&game.drill==='Dribbling'){
  game.cones=seq(6,i=>{let x=i%2?3:-3,z=-12-5*i;return [-1,1].map(d=>addMesh(actors,new T.ConeGeometry(.19,.43,12),new T.MeshStandardMaterial({color:0xff6d16}),x+d*2.08,.215,z))})
 }
 resume();audio.whistle()
}
// The match you are playing: offline it is game itself, online it is the online client (src/online.js), which sends to the server.
const target=()=>game.net||game;
function press(k,yes){
 if(!k||mode!=='play'||!!down[k]===yes)return;down[k]=yes;
 controls.aim=aimYaw;controls.assist=cfg.aim;
 if(['shoot','pass','cross','through'].includes(k)){
  if(yes){held={k,at:performance.now()};if(k==='shoot'&&game.owner&&game.owner.side!==game.me.side&&game.state==='live'){target().action('shoot');held=null}}
  else if(held?.k===k){target().action(k,clamp((performance.now()-held.at)/810,.12,1));held=null}
 }else if(yes){
  if(k==='shoulder')cfg.shoulder*=-1;
  else if(k==='centre'){if(d2(game.me,game.ball)>2.4)aimYaw=bearing(game.me,game.ball);else alignView(game.me);tilt=0;still=0}
  else if(['slide','switch','skill','request','reset'].includes(k))target().action(k)
 }
}
// After a goal: number keys pick a celebration; Space or Enter skips the celebration and replays.
function matchKeys(e){
 let g=game,s=g.state;
 if(e.code==='KeyH'){cfg.keysHidden=!cfg.keysHidden;save('cfg',cfg);return true}
 let n=+(e.code.match(/^(?:Digit|Numpad)([1-6])$/)||[])[1];
 if(n&&(s==='goal'||s==='celebrate')&&g.scorer===g.me){target().celebrateMe(n);return true}
 if((e.code==='Space'||e.code==='Enter')&&(s==='celebrate'||s==='replay')){target().skipAsk();return true}
 return false
}
Match.prototype.skipAsk=function(){this.skip=true};
Match.prototype.celebrateMe=function(n){return this.celebrate(this.me,n)};
function bindKey(code){
 if(code==='Escape'){rebind='';settings(3);return}
 let old=Object.keys(cfg.keys).find(k=>cfg.keys[k]===code);if(old)cfg.keys[old]=cfg.keys[rebind];cfg.keys[rebind]=code;rebind='';settings(3)
}
function keyEvent(code,v){
 let k=Object.keys(cfg.keys).find(t=>cfg.keys[t]===code);
 if(code==='KeyG'&&!k)k='reset';if(k)press(k,v)
}
addEventListener('keydown',e=>{
 if(e.repeat)return;
 if(rebind){e.preventDefault();bindKey(e.code);return}
 if(e.code==='Escape'){
  e.preventDefault();if(mode==='play'||mode==='replay')pause();else if(back)act(back);return
 }
 if(mode==='play'){
  if(chatTyping())return;
  // Only swallow keys the game uses, so browser keys such as F5 and F11 still work during a match.
  if(Object.values(cfg.keys).includes(e.code)||['KeyG','Tab','Space'].includes(e.code)||e.code.startsWith('Arrow'))e.preventDefault();
  if(matchKeys(e)){e.preventDefault();return}
  keyEvent(e.code,true)
 }
 else if(current==='menu'&&mode==='menu'){
  if(['ArrowUp','ArrowDown'].includes(e.code)){e.preventDefault();highlight(selection+(e.code==='ArrowDown'?1:-1))}
  if(e.code==='Enter'&&document.activeElement.tagName!=='BUTTON'){e.preventDefault();act(menuItems[selection][1])}
 }
});
addEventListener('keyup',e=>keyEvent(e.code,false));
addEventListener('mousedown',e=>{
 if(rebind){e.preventDefault();bindKey('Mouse'+e.button);return}
 if(mode==='play'){if(!document.pointerLockElement)pointer();keyEvent('Mouse'+e.button,true)}
});
addEventListener('mouseup',e=>keyEvent('Mouse'+e.button,false));
addEventListener('contextmenu',e=>e.preventDefault());
addEventListener('mousemove',e=>{
 if(mode!=='play')return;
 // noLock: the page could not capture the mouse (for example inside a frame that blocks it), so plain movement looks around.
 if(document.pointerLockElement||e.buttons&4||noLock){
  aimYaw-=clamp(e.movementX,-280,280)*.00275*cfg.sens;tilt=lookTilt(tilt+clamp(e.movementY,-280,280)*.0024*cfg.sens*(cfg.invert?-1:1));still=0
 }
});
let noLock=false;
document.addEventListener('pointerlockchange',()=>{
 if(document.pointerLockElement){wasLocked=true;everLocked=true;noLock=false}
 else if(mode==='play'&&wasLocked)pause()
});
document.addEventListener('pointerlockerror',()=>{if(!everLocked)noLock=true});
addEventListener('blur',()=>{if(mode==='play')pause()});
function readControls(dt){
 let x=+!!down.right-!!down.left,y=+!!down.forward-!!down.back;
 let pad=navigator.getGamepads?.()?.find(p=>p&&p.connected);
 if(pad){
  activePad=pad;
  let axis=i=>abs(pad.axes[i])>cfg.dead?pad.axes[i]:0;
  if(mode==='play'){
   x+=axis(0);y-=axis(1);aimYaw-=axis(2)*dt*3.3*cfg.sens;tilt=lookTilt(tilt+axis(3)*dt*1.6*cfg.sens*(cfg.invert?-1:1));if(axis(2)||axis(3))still=0
  }
  let names=['pass','shoot','cross','through','switch','skill','close','sprint','','pause','shoulder','centre','request','slide'];
  pad.buttons.forEach((b,i)=>{
   if(b.pressed===!!padState[i])return;padState[i]=b.pressed;
   if(i===9&&b.pressed){if(mode==='play')pause();else if(mode==='pause')resume();return}
   if(mode==='play'&&i===0&&b.pressed&&game&&['celebrate','replay'].includes(game.state)){target().skipAsk();return} // A skips a replay
   if(mode==='play')press(names[i],b.pressed);
   else if(b.pressed&&mode==='menu'&&current==='menu'){if(i===0)act(menuItems[selection][1]);else if(i===12||i===13)highlight(selection+(i===12?-1:1))}
   else if(b.pressed&&i===1&&back)act(back)
   else if(b.pressed&&i===0)ui.querySelector('.actions .primary')?.click()
  })
 }
 if(chatTyping())x=y=0;
 let strength=clamp(hypot(x,y),0,1);Object.assign(controls,{x,y,strength,moving:strength>.08,sprint:!!down.sprint,close:!!down.close,skill:!!down.skill,aim:aimYaw,assist:cfg.aim})
}
const pad2=n=>('0'+n).slice(-2);
// The mini map, in the middle at the bottom. It is drawn to fit whichever pitch size is in use.
function radar(){
 let map=$('map'),c=map.getContext('2d'),g=game,P=g.P,L=g.L,W=g.W,k=min(400/(2*L),260/(2*W));
 c.clearRect(0,0,430,282);c.save();c.translate(215,141);c.scale(k,k);let u=3.86/k;
 c.fillStyle='rgba(10,26,32,.56)';c.fillRect(-L,-W,2*L,2*W);c.lineWidth=.42*u;c.strokeStyle='#f5fbf4a1';c.strokeRect(-L,-W,L*2,2*W);c.strokeRect(0,-W,.11*u,2*W);
 c.beginPath();c.arc(0,0,P.circle,0,tau);c.stroke();
 for(let d of [-1,1]){c.strokeRect(d*L,-P.bw,-d*P.bd,2*P.bw);c.strokeRect(d*L,-P.sw,-d*P.sd,2*P.sw)}
 let r=g.dir(g.me.side);
 for(let q of [...g.players,g.ball])if(!q.out){
  let own=q===g.me,b=q===g.ball,friend=q.side===g.me.side;
  c.fillStyle=b?'#fff':own?'#d4ff59':q.ctl||q.human?(friend?'#ffb3b6':'#b3d6ff'):friend?'#ff686e':'#63acff';
  c.strokeStyle=own?'#ffffff':'#122437';c.lineWidth=.42*u;c.beginPath();c.arc(r*q.z,-r*q.x,(b?1.05:own?1.72:1.23)*u,0,tau);c.fill();c.stroke()
 }c.restore()
}
// Bottom left: the keys for what you can do right now (it changes with the situation). H hides it.
function controlsHTML(g,p){
 let k=n=>'<kbd>'+keyname(cfg.keys[n])+'</kbd>',row=(a,b)=>`<div class="ctl"><span>${b}</span><span>${a}</span></div>`,rows=[];
 let st=g.state,own=g.owner,set=st==='set'&&g.kicker===p;
 if(st==='goal'||st==='celebrate'||st==='replay')rows=[row('<kbd>Space</kbd>','Skip')];
 else if(set){
  if(g.label==='Kick-off')rows=[row(k('pass'),'Pass to start'),row(k('through'),'Through ball'),row(k('cross'),'Lob pass')];
  else if(g.label==='Throw-in')rows=[row(k('pass'),'Throw (hold for power)')];
  else rows=[row(k('shoot'),'Shoot (hold for power)'),row(k('pass'),'Pass'),row(k('cross'),'Cross / lob'),row(k('shoot')+k('close'),'Curl it')];
 }else if(own===p){
  rows=[row(k('shoot'),'Shoot (hold for power)'),row(k('pass'),'Pass'),row(k('through'),'Through ball'),row(k('cross'),'Lob / cross'),row(k('skill'),'Skill move'),row(k('sprint'),'Sprint')];
 }else if(own&&own.side!==p.side){
  rows=[row(k('shoot'),'Tackle'),row(k('slide'),'Slide tackle'),row(k('close'),'Jockey'),row(k('sprint'),'Sprint')];
  if(!g.locked)rows.push(row(k('switch'),'Switch player'));
 }else{
  rows=[row(k('request'),'Call for the ball'),row(k('shoot'),'Shoot'),row(k('pass'),'Pass'),row(k('sprint'),'Sprint')];
  if(!g.locked)rows.push(row(k('switch'),'Switch player'));
 }
 if(st!=='replay')rows.unshift(row(`<kbd>${['forward','left','back','right'].map(n=>keyname(cfg.keys[n])).join(' ')}</kbd>`,'Move'));
 if(st==='live'||st==='set')rows.push(row(k('centre'),'Find the ball'));
 return rows.join('')
}
let hudCache={};
const setHTML=(id,html)=>{if(hudCache[id]!==html){hudCache[id]=html;$(id).innerHTML=html}};
const point=new T.Vector3();
function info(){
 let g=game,p=g.me,rep=g.replaying,clock=g.practice?g.T:g.minute()*60,t=pad2(Math.floor(clock/60))+':'+pad2(Math.floor(clock%60));
 let team=s=>`<b style="box-shadow:inset 0 -4px ${kits(s)[0]}">${htmlSafe(g.teamName?.[s]||clubs[s?cfg.away:cfg.home].code)}</b>`;
 setHTML('score',g.practice?`<b>${g.drill}</b><strong>${g.drill==='Dribbling'?g.course+' / 6':g.score[0]+' / '+g.shotsTaken}</strong><span>${t}</span>`:`${team(0)}<strong>${g.score.join(' – ')} </strong>${team(1)}<span>${g.shootout?'PEN '+g.pens[0].filter(Boolean).length+'–'+g.pens[1].filter(Boolean).length:t}</span>`);
 setHTML('status',g.kind==='Career'?'RATING &nbsp; <em>'+clamp(g.rating,1,10).toFixed(1)+'</em>':g.net?'ESC &nbsp; MENU':'ESC &nbsp; PAUSE');
 let rv=rep?replayView(g):null;
 setHTML('replay',rv?`<b>REPLAY</b><span>${rv.name}</span><small>${g.manual?'½ speed &nbsp; · &nbsp; Esc to exit':g.net?g.net.skipText():'Space to skip'}</small>`:'');
 setHTML('controls',rep&&g.manual?'':`<div class="playerline"><b>${p.no}</b>${htmlSafe(p.name)}<small>${p.role}</small></div>`+(cfg.keysHidden?'<div class="ctl dim"><span>Show controls</span><span><kbd>H</kbd></span></div>':controlsHTML(g,p)+'<div class="ctl dim"><span>Hide controls</span><span><kbd>H</kbd></span></div>'));
 // (The card and the decision stay up during the replay of a foul.)
 $('notice').textContent=(!rep||g.rep&&g.rep.kind==='foul')&&g.T<g.until?g.notice:'';
 // After a goal you scored: pick a celebration with the number keys.
 let s=g.scorer,party=(g.state==='goal'||g.state==='celebrate')&&s;
 setHTML('celeb',party&&s===p?(p.celeb?`<b>${celebs[p.celeb].name}!</b>`:'<b>Celebrate!</b>'+celebs.slice(1).map((c,i)=>`<span><kbd>${i+1}</kbd>${c.name}</span>`).join('')):party&&g.state==='celebrate'?`<small>${htmlSafe(s.name)} celebrates &nbsp; · &nbsp; <kbd>Space</kbd> skip</small>`:'');
 let set=g.state==='set'&&g.kicker===p;
 setHTML('prompt',g.shootout&&p.i===0&&g.state==='set'?'Hold left or right to dive':!rep&&set?(g.label==='Kick-off'?'Kick-off &nbsp; · &nbsp; pass to a team-mate &nbsp; <kbd>'+keyname(cfg.keys.pass)+'</kbd>':g.label==='Throw-in'?'Aim and hold pass to throw':g.label+' &nbsp; · &nbsp; Aim and release to kick'):'');
 $('aim').hidden=rep||g.state==='celebrate';$('map').hidden=rep;$('controls').hidden=rep&&!!g.manual;$('charge').hidden=!held||rep;
 if(held){let v=clamp((performance.now()-held.at)/810,0,1);$('charge').firstElementChild.style.cssText='width:'+v*100+'%;background:'+(v>.87?'#ff9e5d':'#cefb64')}
 let b=g.ball;point.set(b.x,b.y,b.z).project(camera);
 let off=point.z>1||abs(point.x)>.96||abs(point.y)>.95;
 $('arrow').hidden=!off||rep||g.state==='celebrate';
 if(off&&!rep){
  // Point at the ball's real place on screen (so looking up shows it below you); use the compass bearing only when it is behind the camera.
  let x,y;if(point.z<1){x=point.x;y=-point.y}else{let a=angle(aimYaw-bearing(p,b));x=sin(a);y=-cos(a)}
  let d=max(abs(x),abs(y),.01),a=atan2(x,-y);
  // (it stops above the mini map at the bottom middle)
  $('arrow').style.left=50+x/d*43+'%';$('arrow').style.top=50+y/d*(y>0?24:41)+'%';$('arrow').innerHTML='<i style="transform:rotate('+a+'rad)">▲</i>BALL '+round(d2(p,b))+'m'
 }
 if(!rep)radar()
}
function loop(t){
 requestAnimationFrame(loop);let dt=clamp((t-prevTick)/1000,0,.125);prevTick=t;elapsed+=dt;still+=dt;readControls(dt);
 if(game&&game.net)game.net.frame(dt); // online: the server runs the match, so it carries on in the menu too
 else if(mode==='play'){
  frameTimes.push(dt);if(frameTimes.length>300)frameTimes.shift();accumulator+=dt;
  while(accumulator>=H&&mode==='play'){game.step(H);accumulator-=H}
  if(game.cones)game.cones.forEach((a,i)=>a.forEach(q=>q.material.color.setHex(i<game.course?0x9cfa36:0xff6826)))
 }else if(mode==='replay'){
  let m=game.manual;m.t+=dt;if(m.from+m.t*.5>=m.to)pause()
 }
 if(game)game.replaying=mode==='replay'||game.state==='replay';
 let online=game&&game.net&&mode!=='menu';
 if(mode==='play'||mode==='replay'||online||mode==='menu'&&current==='menu'){
  render(elapsed,dt);if(mode==='play'||mode==='replay'||online&&mode!=='results')info()
 }
 chatTick?.();
 audio.tick(elapsed)
}
try{resetRenderer();titleScene();mainMenu();requestAnimationFrame(loop)}
catch(e){ui.innerHTML='<div class="load"><b>Touchline 26</b><p>Enable hardware acceleration and WebGL in Edge or Chrome, then reload.</p><p>'+htmlSafe(e.message)+'</p></div>';console.error(e);throw e}

