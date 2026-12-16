// The ball always has its own position, velocity and spin. Possession grants the next touch.
// A player with p.ctl is controlled by a person (p.ctl holds their sticks, buttons and aim); everyone else is AI.
// Online, the server runs this same file for every match; p.remote marks people whose position comes from their own game.
const H=1/120,BR=.11;
function football(x=0,z=0){return {x,z,y:BR,vx:0,vz:0,vy:0,spin:0}}
function player(side,i,role,team,no=0){
 let st=profile(team,i,role),name=squadName(team,no);
 return {side,i,role,no,name,st,foot:st.foot,x:0,z:0,vx:0,vz:0,a:PI,phase:i,energy:1,timer:0,touch:0,anim:0,cool:0,dive:0,jump:0,slide:0,fall:0,card:0,out:false,dx:0,dz:0,run:0,goals:0,assists:0,skill:0,call:0,callUntil:0,celeb:0,ct:0,tp:0,ctl:null}
}
// Replays: which broadcast cameras to cut between, and which part of the action each one shows
// (seconds before / after the goal or foul, and the playback speed).
const replayPlans={
 goal:[{cam:'main',name:'Main camera',from:-4.6,to:.9,speed:1},{cam:'goal',name:'Behind the goal',from:-1.9,to:.6,speed:.5}],
 foul:[{cam:'main',name:'Main camera',from:-2.2,to:.3,speed:1},{cam:'close',name:'Close-up',from:-.95,to:.6,speed:.45}]
};
// room = how many seconds of play there are before the goal or foul. A replay never starts before the last restart.
const replayShots=(kind,room=99)=>replayPlans[kind].map(s=>({...s,from:max(s.from,-room)}));
const replayLength=shots=>shots.reduce((a,s)=>a+(s.to-s.from)/s.speed,0);
class Match{
 constructor(kind,drill='Free play',opt={}){
  this.kind=kind;this.online=!!opt.online;this.practice=kind==='Training';this.drill=drill;
  this.locked=this.online||kind==='Career'||this.practice||cfg.switching===2;
  this.size=opt.size??(kind==='Kick-Off'?cfg.pitch|0:0);this.P=pitchFor(this.size,cfg.venue);this.L=this.P.L;this.W=this.P.W;this.n=this.P.n;
  this.T=0;this.clock=0;this.half=1;this.seconds=(opt.minutes||cfg.minutes)*30;this.score=[0,0];this.stats=seq(2,()=>({passes:0,shots:0,saves:0,ball:0,fouls:0,corners:0,offsides:0,tackles:0}));this.subs=0;
  let big=this.n===11,list=formSets[this.n];
  this.forms=opt.forms||(big?[cfg.form,cfg.opp]:[min(cfg.sform|0,list.length-1),min(cfg.sopp|0,list.length-1)]);
  this.styles=opt.styles||[cfg.style,clubs[cfg.away].tactic];this.shape=[];
  for(let s of [0,1])this.setShape(s,this.forms[s]);
  this.teams=[cfg.home,cfg.away].map((id,s)=>{let nos=shirtNumbers(this.shape[s].map(a=>a[2]));return this.shape[s].map((a,i)=>player(s,i,a[2],id,nos[i]))});
  this.players=this.teams.flat();this.ref=player(2,6,'CM',0);this.all=[...this.players,this.ref];
  this.me=this.teams[0][clamp(big?cfg.position:cfg.spos??this.n-1,1,this.n-1)];
  if(!this.online&&typeof controls!=='undefined')this.me.ctl=controls;
  if(kind==='Career'){
   let p=this.me;Object.assign(p,{name:career.name,cm:career.cm,no:career.no,skin:career.skin,hair:career.hair,boot:career.boot,build:career.build,foot:career.foot});
   for(let key of ['pace','shot','control','pass','stamina','strength'])p.st[key]=clamp(p.st[key]-8+career.level*2+career.boost[key],42,98)
  }
  this.history=[];this.wait=0;this.tickNo=0;this.notice='';this.until=0;this.shotsTaken=0;this.course=0;this.pens=[[],[]];this.rating=6;this.resetAt=Infinity;this.goals=[];this.rep=null;this.next=null;this.scorer=null;this.playFrom=0;this.pro=this.me;
  if(!opt.noStart)this.newStart(0);
 }
 // Formation shape for one side, scaled to this pitch. [x, z, role, z on the full-size plan]
 setShape(s,f){
  let P=this.P;this.forms[s]=f;this.shape[s]=shapeSets[this.n][f].map(([x,z,r])=>[x*P.sx,z*P.sz,r,z]);
  if(this.teams)this.teams[s].forEach((p,i)=>p.role=this.shape[s][i][2])
 }
 dir(s){return (s?1:-1)*(this.half%2?1:-1)}
 say(str,sec=1.6){this.notice=str;this.until=this.T+sec}
 newStart(side){
  let P=this.P,n=this.n;
  for(let p of this.players){
   let d=this.dir(p.side),[x,z]=this.shape[p.side][p.i];
   p.x=-x*d;p.z=d*(p.i?min(-1.8,z*.78-16*P.sz):3-this.L);if(p.i&&abs(x)<1&&z>0&&p.i!==n-1)p.x=-d*(p.side===side?P.circle-1.75:P.circle+1.65);
   if(p.i&&hypot(p.x,p.z)<P.circle+.85)p.z=-d*(P.circle+1.45);
   p.a=d<0?PI:0;p.vx=p.vz=0;p.cheer=false;p.air=p.anim=p.slide=p.fall=p.jump=p.dive=p.cool=p.touch=p.timer=p.call=p.celeb=p.ct=0;p.wind=null;p.tp++
  }
  this.ref.x=-8*P.sx;this.ref.z=5*P.sz;this.scorer=null;
  if(this.practice){this.training();return}
  let kick=this.teams[side][n-1];
  // Online, a person on the kicking side takes the kick-off (the most forward one); offline, you do if you are the striker.
  if(this.online){let h=this.teams[side].filter(p=>p.ctl&&p.i&&!p.out).sort((a,b)=>this.shape[side][b.i][3]-this.shape[side][a.i][3])[0];if(h)kick=h}
  else if(!side&&this.me.role==='ST')kick=this.me;
  if(kick.out)kick=this.teams[side].find(p=>p.i&&!p.out);
  this.restart('Kick-off',side,0,0,kick);this.wait=.42;
 }
 training(){
  let drill=this.drill,d=this.dir(0),f=this.L,p=this.me;
  for(let q of this.all)q.out=q!==p&&!(q.role==='GK'&&q.side===1&&drill!=='Dribbling')&&!(drill==='Passing'&&!q.side&&[6,7,8,9].includes(q.i));
  p.a=PI;p.out=false;
  if(drill==='Passing'){this.teams[0].filter(q=>q!==p&&!q.out).forEach((q,i)=>{q.x=[-10,10,-6,5][i%4];q.z=-28-4*i})}
  let z=d*(f-(drill==='Penalties'?11:drill==='Free kicks'?23:drill==='Finishing'?17:drill==='Dribbling'?43:30));
  this.restart(drill,0,drill==='Finishing'?random()*21-10.5:0,z,p);
  this.resetAt=Infinity;this.course=0;this.wait=.1;this.say(drill+'   /   G to reset',2)
 }
 restart(reason,side,x,z,taker){
  let P=this.P;
  this.penShot=false;this.state='set';this.label=reason;this.ball=football(x,z);this.last=null;this.passBy=null;this.owner=null;this.target=null;this.offside=[];this.hand=null;this.wait=1.12;this.setAge=0;this.playFrom=this.T+.05;this.rep=null;this.next=null;this.skip=false;
  this.kicker=taker||this.nearest(side,{x,z});let p=this.kicker,d=this.dir(side);
  if(reason==='Kick-off')this.assist=null;let a=reason==='Throw-in'?-Math.sign(x)*PI/2:reason==='Corner'?atan2(-x,-d*6*P.sz):atan2(-x*.56,d*max(7,this.L-z*d));
  p.x=x-sin(a)*.73+cos(a)*.19;p.z=z-cos(a)*.73-sin(a)*.19;p.a=a;p.cool=p.touch=p.anim=p.fall=p.slide=p.dive=0;p.wind=null;p.tp++;
  if(['Penalty','Shootout','Penalties'].includes(reason)){
   let g=this.teams[1-side][0];g.x=0;g.z=d*(this.L-.16);g.dive=0;g.tp++
  }
  let fwd=this.n-4;
  for(let q of this.all){
   q.vx=q.vz=0;q.wind=null;q.run=0;q.cheer=false;q.celeb=0;q.ct=0;if(q===p||q.out||q===this.ref)continue;
   let ox=q.x,oz=q.z;
   if(q.i&&(reason==='Penalty'||reason==='Shootout')){q.z=d*min(q.z*d,this.L-P.bd-2.5);if(reason==='Shootout')q.z=-d*3}
   if(reason==='Corner'&&q.i&&q.i>=fwd){q.z=d*(this.L-P.sd*1.1-(q.i%3)*P.sd*.36);q.x=(q.i-this.n+2.5)*P.sw*.33+(q.side?1:-1)}
   let dist=d2(q,this.ball),required=q.side!==side&&q.i?(reason==='Throw-in'?2:P.circle+.01):1.5;
   if(dist<required){let t=bearing(this.ball,q);q.x=clamp(x+sin(t)*required,-this.W+.7,this.W-.7);q.z=clamp(z+cos(t)*required,-this.L+.3,this.L-.3)}
   if(ox!==q.x||oz!==q.z)q.tp++
  }
  if(side===0&&cfg.switching===1&&!this.locked&&p.i)this.select(p);
  if(this.me===p&&game===this){aimYaw=a;tilt=0;focusReady=false}
  if(reason!=='Kick-off'&&!this.practice)this.say(reason+'  ·  '+clubs[side?cfg.away:cfg.home].code,2);
 }
 nearest(side,b,ignore,incGK=false){
  let best,dist=Infinity;for(let p of this.teams[side]){
   if(p.out||p===ignore||(!incGK&&!p.i))continue;let v=d2(p,b);
   if(v<dist){best=p;dist=v}
  }return best||this.teams[side][0]
 }
 // Offline only: hand your controls to another player on your team.
 select(p){if(!p||p.out||p===this.me||this.locked)return;p.ctl=this.me.ctl;this.me.ctl=null;this.me=p;this.say(p.name+'   /   '+p.role,.76);if(game===this&&d2(p,this.ball)>6)aimYaw=bearing(p,this.ball)}
 switch(){
  if(this.locked){this.say('Player locked',1);return}
  if(this.kicker&&!this.kicker.side&&this.state==='set'&&this.kicker!==this.me)this.select(this.kicker);
  else this.select(this.owner?.side===0&&this.owner!==this.me?this.owner:this.nearest(0,this.ball,this.me))
 }
 // A person pressed something. p.ctl holds their stick, buttons and aim at that moment.
 action(kind,power=.35,p=this.me){
  let b=this.ball,c=p.ctl||{},aim=c.aim??p.a;if(this.rep||this.replaying)return;
  if(kind==='switch'){this.switch();return}
  if(kind==='request'){
   // Calling for the ball puts your hand up; an AI team-mate on the ball passes to you.
   p.callUntil=this.T+3;p.call=1.6;if(p===this.me&&!this.online)this.say('Calling for a pass',1);return
  }
  if(kind==='reset'&&this.practice){this.training();alignView(p);return}
  if(this.state!=='live'&&this.state!=='set')return;
  let set=this.state==='set';
  if(set&&this.kicker!==p)return;
  // Kick-off: the ball has to be passed to a team-mate (no running with it, no shot).
  if(set&&this.label==='Kick-off'&&!['pass','through','cross'].includes(kind)){if(kind==='shoot'&&p===this.me)this.say('Pass to a team-mate to kick off',1.4);return}
  if(kind==='skill'&&this.owner===p&&p.skill<=0){
   let side=c.x||1,back=c.y<-.3,a=aim+(back?PI:side*1.24);
   p.skill=.49;p.vx=sin(a)*3.7;p.vz=cos(a)*3.7;b.vx=sin(a)*3.5;b.vz=cos(a)*3.5;p.touch=.27;
   if(c.sprint)b.vy=2.1;if(p===this.me)this.say(back?'Drag back':c.sprint?'Flick':'Ball roll',.65);return
  }
  if(kind==='slide'){this.challenge(p,true);return}
  if(!['shoot','pass','through','cross'].includes(kind))return;
  if(!set&&b.y>.96&&d2(p,b)<2.7){p.air=.61;kind='header'}
  else if(!set&&this.owner!==p&&d2(p,b)>(p.remote?1.6:1.28)){
   if(kind==='through'){p.air=.61;return}
   if(kind==='shoot')this.challenge(p,false);else if(kind==='pass')this.action('request',0,p);return
  }else if(!set&&this.owner!==p&&kind==='shoot'&&this.owner&&this.owner.side!==p.side){this.challenge(p,false);return}
  if(this.label==='Throw-in'&&set)kind='cross';
  if(kind==='shoot'&&c.close)kind='curve';if(kind==='shoot'&&c.skill)kind='chip';
  this.windup(p,kind,power,aim,null)
 }
 windup(p,kind,power,a,target){
  if(p.wind||p.anim>.38||p.fall||p.slide)return;
  if(this.state==='set'&&p!==this.kicker)return;
  p.wind={kind,power:clamp(power,.04,1),a,target,delay:kind==='header'?.065:.115};p.anim=1;p.a=a
 }
 send(p,w){
  let {kind,power,a,target}=w,b=this.ball,dir=this.dir(p.side),st=p.st,shot=['shoot','curve','chip','header'].includes(kind),user=!!p.ctl,set=this.state==='set',P=this.P;
  if((!set&&(d2(p,b)>(p.remote?2.3:1.79)||b.y>2.53))||set&&this.kicker!==p)return;
  let throwIn=set&&this.label==='Throw-in',kickoff=set&&this.label==='Kick-off',length=this.L,goal={x:0,z:length*dir};
  let dist=d2(b,goal),gap=angle(bearing(b,goal)-a),lob=kind==='cross',thru=kind==='through',aide=user?(p.ctl.assist??cfg.aim):cfg.aim;
  let spot=set&&['Shootout','Penalty','Penalties'].includes(this.label);
  if(user&&shot&&aide&&abs(gap)<.52){
   let edge=P.gw-.51,toward=bearing(b,goal),left=bearing(b,{x:-edge,z:goal.z}),right=bearing(b,{x:edge,z:goal.z});
   let edgeA=angle(left-toward),edgeB=angle(right-toward);
   let desired=clamp(-gap,min(edgeA,edgeB),max(edgeA,edgeB));
   a+=(gap+desired)*(aide===2?.98:.76)
  }
  if(spot){
   let keeper=this.teams[1-p.side][0],guess=random();
   this.penShot=true;keeper.diveDir=keeper.ctl?Math.sign(keeper.ctl.x)*dir:guess<.11?0:guess<.555?-1:1;
   keeper.penReact=this.T+.065+random()*.145;keeper.penCommitted=false;keeper.vx=keeper.vz=0
  }
  if(!shot&&user&&(aide||kickoff)){
   // Pass assist picks the team-mate nearest your aim. At kick-off there is always a team-mate to find.
   let best=kickoff?9:aide===1?.58:1.35;
   for(let q of this.teams[p.side]){
    if(q===p||q.out)continue;let d=d2(b,q);if(d>54||d<(kickoff?.5:1.8))continue;
    let score=abs(angle(bearing(b,q)-a))+.008*abs(d-(5+power*22));
    if(score<best){target=q;best=score}
   }
  }
  let v,vy,spin=0;
  if(shot){
   this.stats[p.side].shots++;this.shotsTaken++;
   v=(14+power*15.8)*(1+(st.power-76)*.004);vy=clamp(dist*.14,1.55,5.6)+power**3*3.3;
   if(kind==='chip'){v*=.68;vy=7.4+power*2}
   if(kind==='curve'){spin=24*p.foot*(st.curve/80);a-=spin*.0048;v*=.9}
   if(kind==='header'){v=12+power*6;vy=-.5+b.y*.51}
   if(b.y>.55&&kind!=='header')vy-=1.7;
   if(spot)vy=1.2+power*3.24;
   if(P.gh<2.4&&!spot&&kind!=='chip')vy*=.82;
  }else{
   v=6.8+power*(lob?21:16)+(thru?2.4:0);
   if(target){
    let d=d2(b,target),t=min(d/v,1.45);
    let dest={x:target.x+target.vx*t*.75,z:target.z+target.vz*t*.75+(thru?dir*5*P.sz:0)},diff=angle(bearing(b,dest)-a);
    a+=diff*(user&&aide===1&&!kickoff?.88:1);v=mix(v,clamp(5+d*(lob?.54:.52)+(thru?3:0),7,26),user&&!kickoff?.61:.86)
   }
   vy=lob?4.7+power*4.8:thru?1:.41;spin=lob?p.foot*6.4:0;
   this.stats[p.side].passes++;
  }
  let accuracy=shot?st.shot:st.pass,penalty=abs(angle(a-p.a))*.025+(p.foot*angle(a-bearing(b,goal))<-.32?.009:0);
  a+=(random()-.5)*((102-accuracy)*.0013+penalty)*(user?1:1.7-cfg.difficulty*.34);
  if(throwIn){b.y=1.91;vy=4.3;v=min(v,14)}
  if(set&&this.label==='Corner'&&!user){let k=clamp(P.s*1.2,.62,1);a=atan2(-b.x,-dir*6*P.sz);v=20*k;vy=8.9*sqrt(k)}
  b.vx=sin(a)*v;b.vz=cos(a)*v;b.vy=vy;b.spin=spin;
  this.offside=[];if(!this.practice&&P.offside&&!(set&&['Throw-in','Goal kick','Corner','Shootout'].includes(this.label))){
   let def=this.teams[1-p.side].filter(q=>!q.out).map(q=>dir*q.z).sort((a,b)=>b-a);
   this.offside=this.teams[p.side].filter(q=>q!==p&&q.z*dir>max(0,b.z*dir,def[1]||0)+.12)
  }
  this.passBy=shot?null:p;this.owner=null;this.last=p;this.target=target;this.hand=null;this.state='live';this.liveSince=this.T;this.lastKick=this.T;this.kickType=kind;p.cool=.33;p.touch=.32;p.a=a;
  this.kicker=null;if(this.practice&&shot)this.resetAt=this.T+3.8;
  if(target&&!p.side&&cfg.switching===1&&!this.locked)this.select(target);
  if(this.shootout)this.penDeadline=this.T+2.65;
  audio.kick(shot?1:.7)
 }
 challenge(p,sliding){
  if(p.cool>0||p.slide||p.fall||this.state!=='live')return;
  let b=this.ball,other=this.owner;if(other===p)return;
  let a=p.ctl?(p.ctl.aim??p.a):bearing(p,b),extra=p.remote?.3:0;p.a=a;p.cool=sliding?1.24:.75;
  if(sliding){p.slide=1;p.vx=sin(a)*7;p.vz=cos(a)*7}else p.anim=.77;
  if(d2(p,b)<(sliding?2.3:1.5)+extra&&b.y<1.12&&abs(angle(bearing(p,b)-a))<1.75){
   if(other&&other.side!==p.side&&d2(p,other)<1.18+extra&&(sliding&&cos(other.a-a)>.23||random()<.055)){
    this.foul(p,other,sliding);return
   }
   if(other&&random()>.59+(p.st.defence-other.st.control)*.004+(sliding?.16:0))return;
   this.stats[p.side].tackles++;if(p===this.me)this.rating+=.19;
   if(other)other.cool=.39;
   this.owner=null;this.target=null;this.offside=[];this.last=p;this.passBy=null;b.vx=sin(a)*(sliding?8:3.1);b.vz=cos(a)*(sliding?8:3.1);b.vy=sliding?1.8:.58;p.cool=.2;audio.kick(.43)
  }else if(sliding&&other&&other.side!==p.side&&d2(p,other)<1.36+extra)this.foul(p,other,true)
 }
 foul(p,q,hard){
  this.stats[p.side].fouls++;audio.whistle();
  if(this.practice){this.say('Foul',1);this.resetAt=this.T+1;return}
  let booked=hard||random()<.24;if(booked)p.card++;
  if(this.online&&p.ctl&&p.card>1)p.card=1; // online, people are never sent off
  let off=p.card>1,d=this.dir(q.side),P=this.P,pen=q.z*d>this.L-P.bd&&abs(q.x)<P.bw;
  let label=pen?'Penalty':'Free kick',fx=pen?0:clamp(q.x,.5-this.W,this.W-.5),fz=pen?d*(this.L-P.spot):clamp(q.z,.5-this.L,this.L-.5);
  this.say((off?'Red card':booked?'Yellow card':'Foul')+'  ·  '+p.name+'  ·  '+label,1+replayLength(replayPlans.foul));
  // The fouled player goes down and play stops; after a replay of the foul the free kick is set up.
  q.fall=1;q.wind=null;p.wind=null;this.owner=null;this.state='stop';this.wait=.85;this.eventT=this.T;this.eventAt={x:q.x,z:q.z};
  this.next=()=>{
   // A red card: he leaves after the replay (so he is still in it). If it was you, you take over the nearest team-mate.
   if(off){p.out=true;if(p===this.me){this.locked=false;this.select(this.nearest(p.side,q,p))}}
   this.restart(label,q.side,fx,fz,q)
  }
 }
 goal(side){
  if(this.shootout){this.penResult(true);return}
  let p=this.last,own=!(p&&p.side===side);this.score[side]++;this.resetAt=Infinity;this.state='goal';this.wait=this.practice?1.6:1.5;this.scored=side;this.owner=null;
  this.eventT=this.T;this.eventEnd=Math.sign(this.ball.z)||1;
  if(!own){p.goals++;p.cheer=true;if(p===this.me)this.rating+=.95;
   if(this.assist&&this.assist.side===side&&this.assist!==p&&this.T-this.assistAt<10){this.assist.assists++;if(this.assist===this.me)this.rating+=.68}
  }
  this.scorer=own||this.practice?null:p;this.next=()=>this.newStart(1-side);
  this.goals.push([side,own?'Own goal':p.name,this.minute()]);this.assist=null;
  this.say('GOAL   /   '+(own?'Own goal':p.name),3);audio.tone(280,88,1.24,.32,'noise')
 }
 // The scorer picked a celebration (number keys 1-6, or chosen by the AI).
 celebrate(p,k){
  if(!['goal','celebrate'].includes(this.state)||p!==this.scorer||p.celeb||!celebs[k])return false;
  p.celeb=k;p.ct=0;p.cheer=false;p.wind=null;
  if(k===1){p.vx=sin(p.a)*7.2;p.vz=cos(p.a)*7.2}
  if(this.state==='celebrate')this.wait=max(this.wait,celebs[k].len+1.1);
  return true
 }
 penResult(success){
  if(this.state==='penwait')return;
  this.pens[this.penSide].push(success);this.state='penwait';this.wait=1.55;this.say(success?'Scored':'Missed',1.5)
 }
 penaltyTurn(){
  let [a,b]=this.pens,x=a.filter(Boolean).length,y=b.filter(Boolean).length;
  if(x>y+max(0,5-b.length)&&a.length<=5&&b.length<=5||y>x+max(0,5-a.length)&&a.length<=5&&b.length<=5||a.length>=5&&a.length===b.length&&x!==y){
   this.winner=x>y?0:1;this.finish();return
  }
  this.penSide=a.length===b.length?0:1;let s=this.penSide,t=this.teams[s].filter(p=>!p.out&&p.i).reverse();
  let taker=t[this.pens[s].length%t.length];this.locked=false;this.select(s?this.teams[0][0]:taker);
  this.restart('Shootout',s,0,this.dir(s)*(this.L-this.P.spot),taker);alignView(this.me);this.penDeadline=Infinity
 }
 minute(){return this.half<=2?(this.half-1)*45+this.clock/this.seconds*45:90+15*(this.half-3)+this.clock/this.seconds*45}
 finish(){if(this.state==='done')return;this.state='done';audio.whistle();if(this.winner===undefined)this.winner=this.score[0]===this.score[1]?-1:this.score[0]>this.score[1]?0:1;endMatch(this)}
 period(){
  if(this.half===1||this.half===3||this.half===2&&this.kind==='Cup'&&this.score[0]===this.score[1]){
   this.state='half';this.wait=3;this.say(this.half===2?'Extra time':'Half-time',2.8);audio.whistle()
  }else if(this.half===4&&this.score[0]===this.score[1]){this.shootout=true;this.penaltyTurn()}else this.finish()
 }
 // History for replays: everything needed to draw the players and the ball, 30 times a second.
 capture(){
  let all=this.all.map(p=>({x:p.x,z:p.z,a:p.a,i:p.i,phase:p.phase,vx:p.vx,vz:p.vz,low:p.low,anim:p.anim,foot:p.foot,cheer:p.cheer,fall:p.fall,dive:p.dive,diveDir:p.diveDir,jump:p.jump,slide:p.slide,out:p.out,call:p.call}));
  // f is the film time: like T, but without the gaps (celebrations, replays). The pause menu replay uses it.
  let last=this.history.at(-1),f=last?last.f+min(this.T-last.T,.04):0;
  this.history.push({T:this.T,f,all,ball:{...this.ball}});if(this.history.length>420)this.history.shift()
 }
 startReplay(kind){
  let h=this.history;
  if(!h.length||h.at(-1).T<this.eventT-1){let f=this.next;this.next=null;f?.();return}
  let room=max(0,this.eventT-this.playFrom),segs=replayShots(kind,room);
  this.rep={kind,at:this.eventT,end:this.eventEnd||1,spot:this.eventAt,room,segs,t:0,len:replayLength(segs)};this.state='replay';this.skip=false
 }
 // The ball after a goal or a foul: it settles (in the net, or rolling to a stop).
 settle(dt){
  let b=this.ball,P=this.P;
  if(this.state==='stop'){b.vx*=1-dt*1.6;b.vz*=1-dt*1.6;b.vy-=dt*9.81;b.y=max(BR,b.y+b.vy*dt);if(b.y<=BR)b.vy=0;b.x=clamp(b.x+b.vx*dt,-this.W,this.W);b.z=clamp(b.z+b.vz*dt,-this.L,this.L);return}
  b.vx*=.96;b.vz*=.935;b.vy-=dt*9.81;b.y=max(BR,b.y+b.vy*dt);b.z=clamp(b.z+b.vz*dt,-this.L-P.nd+.29,this.L+P.nd-.29);b.x=clamp(b.x+b.vx*dt,-P.gw+.17,P.gw-.17)
 }
 step(dt){
  this.T+=dt;this.tickNo++;this.wait-=dt;
  if(this.state==='done')return;
  if(this.state==='half'){
   if(this.wait<=0){this.half++;this.clock=0;this.newStart((this.half-1)%2);alignView(this.me);for(let p of this.players)p.energy=1}
   return
  }
  if(this.state==='penwait'){if(this.wait<=0)this.penaltyTurn();return}
  if(this.state==='replay'){
   this.rep.t+=dt;
   if(this.rep.t>=this.rep.len||this.skip){this.skip=false;this.rep=null;let f=this.next;this.next=null;f?.()}
   return
  }
  let pause=this.state==='goal'||this.state==='celebrate'||this.state==='stop';
  if(pause){
   this.settle(dt);
   if(this.state==='goal'&&this.wait<=0){
    if(this.practice){this.training();return}
    // Celebration time: longer when somebody scored (not an own goal).
    this.state='celebrate';this.wait=this.scorer?(this.scorer.ctl?7.5:6.2):2.4;this.celebAt=this.T;
    if(this.scorer&&!this.scorer.ctl)this.scorer.celebPick=this.T+.7+random()*.7
   }
   let s=this.scorer;
   if(this.state==='celebrate'){
    if(s&&!s.ctl&&s.celebPick&&this.T>s.celebPick){s.celebPick=0;this.celebrate(s,1+Math.floor(random()*6))}
    if(this.skip||this.wait<=0&&!(s&&s.celeb)){this.skip=false;this.startReplay('goal');return}
   }
   if(this.state==='stop'&&this.wait<=0){this.startReplay('foul');return}
  }
  if(this.state==='live'&&!this.practice&&!this.shootout){
   this.clock+=dt;
   if(this.clock>=this.seconds*(this.half>2?1/3:1)+min(1.8,this.seconds*.013)){this.period();return}
   if(this.last)this.stats[this.last.side].ball+=dt
  }
  if(this.practice&&this.resetAt<this.T){this.resetAt=Infinity;this.training();return}
  if(this.shootout&&this.penDeadline<this.T){this.penResult(false);return}
  if(this.tickNo%12===1)this.think();
  if(this.state==='set'){
   this.setAge+=dt;let p=this.kicker;
   // A person takes their own set pieces. (Online, the AI takes over if they wait more than 10 seconds.)
   if(p.ctl&&!(this.online&&this.setAge>10)){
    if(p.ctl.moving&&!p.wind&&this.wait<.08&&!['Kick-off','Penalty','Shootout','Throw-in','Corner','Free kick','Penalties','Free kicks'].includes(this.label)){this.state='live';this.last=this.owner=p;this.kicker=null;this.lastKick=this.T-.5;this.liveSince=this.T}
   }else if(this.wait<=0&&!p.wind){
    // Shoot from a penalty, or a free kick in range of the goal they attack. (It used to count their own goal too, and shoot sideways.)
    let far=this.L-p.z*this.dir(p.side);
    if(this.label==='Penalty'||this.label==='Shootout'||this.label==='Free kick'&&p.i&&far<24*this.P.sz&&abs(p.x)<far)this.windup(p,'shoot',.55,atan2((random()-.5)*(this.P.gw*1.58)-p.x,this.dir(p.side)*far));
    else if(this.label==='Corner')this.windup(p,'cross',.5,p.a);
    else {let q=this.nearest(p.side,p,p);this.windup(p,this.label==='Throw-in'?'cross':'pass',.48,bearing(p,q),q)}
   }
  }
  for(let p of this.all){
   if(p.out)continue;
   p.cool=max(0,p.cool-dt);p.touch=max(0,p.touch-dt);p.timer-=dt;p.anim=max(0,p.anim-dt*2.52);p.slide=max(0,p.slide-1.34*dt);p.fall=max(0,p.fall-1.01*dt);p.dive=max(0,p.dive-1.12*dt);p.skill=max(0,p.skill-dt);p.air=max(0,(p.air||0)-dt);p.jump=sin(PI*p.air/.61)*(.32+.003*p.st.jump);p.call=max(0,p.call-dt);
   if(p.celeb){p.ct+=dt;if(p.ct>celebs[p.celeb].len){p.celeb=0;p.ct=0;p.cheer=true;if(p===this.scorer&&this.state==='celebrate')this.wait=min(this.wait,1.1)}}
   if(p.wind&&(p.wind.delay-=dt)<=0){let w=p.wind;p.wind=null;this.send(p,w)}
   if(this.state!=='live'&&!pause||p.remote)continue;
   this.move(p,dt)
  }
  if(this.state==='live'){
   this.contacts();this.physics(dt);
   if(this.practice&&this.drill==='Dribbling'&&this.course<6&&d2(this.ball,{x:(this.course%2?3:-3),z:-12-this.course*5})<2.1){this.course++;this.say(this.course===6?'Course complete':this.course+' / 6',1.2)}
  }else if(pause)this.contacts();
  // (Not during the celebration, so the build-up to the goal is still in the history for its replay.)
  if((this.state==='live'||this.state==='set'||this.state==='goal'||this.state==='stop')&&this.tickNo%4===0)this.capture()
 }
}
