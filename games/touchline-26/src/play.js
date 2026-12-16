// Tactical targets at 10 Hz, locomotion and ball integration at 120 Hz.
// Distances were tuned on the full pitch; P.sx / P.sz / P.s scale them to smaller pitches.
Object.assign(Match.prototype,{
 // Keeps the same player in a job (pressing, covering, chasing) until another is clearly closer.
 // Picking "the nearest two" fresh every tick made players swap in and out, which pulled 4 or 5 onto the ball.
 sticky(slot,list,spot,keep=3){
  let best=null,bd=Infinity;for(let p of list){let v=d2(p,spot);if(v<bd){bd=v;best=p}}
  let cur=this[slot];if(cur&&list.includes(cur)&&d2(cur,spot)<bd+keep)best=cur;
  return this[slot]=best
 },
 think(){
  if(this.state==='goal'||this.state==='celebrate'||this.state==='stop'){this.thinkPause();return}
  let b=this.ball,owner=this.owner,possession=owner?.side??this.last?.side??0,P=this.P,W=this.W,sz=P.sz,sx=P.sx,s=P.s;
  let shootRange=19*clamp(sz*1.25,.55,1);
  for(let side of [0,1]){
   let team=this.teams[side],d=this.dir(side),opp=this.teams[1-side],style=this.styles[side],attack=possession===side,press=style===0,low=style===3,skill=side?cfg.difficulty:1;
   let line=opp.filter(p=>!p.out).map(p=>d*p.z).sort((a,b)=>b-a)[1]||this.L;
   let live=this.state==='live'&&!this.shootout,field=team.filter(p=>!p.out&&p.i),ai=field.filter(p=>!p.ctl),hum=field.filter(p=>p.ctl);
   let goalSide={x:0,z:-d*this.L};
   // Jobs: one presser on the ball carrier, one cover player a few metres behind, or one chaser for a loose ball.
   let presser=null,cover=null,chaser=null;
   if(live&&owner&&owner.side!==side){
    presser=this.sticky('press'+side,ai,owner);
    // If a person on this team is about as close as the best AI team-mate, they are the presser and the AI holds off.
    if(presser&&hum.some(h=>d2(h,owner)<d2(presser,owner)+1.2))presser=null;
    let deep=d*b.z<6*sz||press;
    if(deep)cover=this.sticky('cover'+side,ai.filter(p=>p!==presser),owner,4);
   }else{this['press'+side]=null;this['cover'+side]=null}
   if(live&&!owner){
    // A pass to a team-mate is left to the receiver. Otherwise one chaser, but not the player who just kicked it.
    let spot={x:b.x+b.vx*.35,z:b.z+b.vz*.35},prev=this['chase'+side];
    let pool=this.target&&this.target.side===side&&!this.target.out?[]:ai.filter(p=>p.cool<.27||p===prev);
    chaser=this.sticky('chase'+side,pool,spot,2.5);
    if(chaser&&hum.some(h=>d2(h,spot)<d2(chaser,spot)+1.5)&&this.target!==chaser)chaser=null
   }else this['chase'+side]=null;
   let free=[],marked=new Set();
   for(let p of team){
    if(p.ctl||p.out)continue;
    let [x,z,,rawZ]=this.shape[side][p.i],db=d2(p,b),dist=this.L-p.z*d,holding=p===owner;
    p.low=false;p.run=0;p.dx=p.x;p.dz=p.z;
    if(this.state!=='live'||this.shootout&&p.i)continue;
    if(holding){
     let q=opp.filter(q=>!q.out).sort((a,c)=>d2(p,a)-d2(p,c))[0],pressure=q?d2(p,q):30;
     let goal={x:0,z:this.L*d},range=d2(p,goal);
     // A person calling for the ball (hand up) gets it if they are in range.
     let caller=team.find(m=>m.ctl&&m!==p&&!m.out&&m.callUntil>this.T&&d2(m,p)<46*max(.6,s));
     // Dodge away from the nearest opponent, but only change sides when he is clearly on the other side (no zig-zag).
     let dodge=5*clamp(sx*1.4,.6,1);
     if(pressure<5){if(!p.dodge||abs(p.x-q.x)>1.2)p.dodge=p.x>q.x?dodge:-dodge}else p.dodge=0;
     p.dx=clamp(p.x*.53+p.dodge,-W+5*sx,W-5*sx);p.dz=d*(this.L-.9);p.run=1;
     if(p.timer<=0&&!p.wind&&p.anim<.2){
      let chosen,best=-10,far=38*max(.5,s),ideal=14*max(.55,s);
      for(let m of team){
       if(m.out||m===p||!m.i||m.z*d>max(line,b.z*d,0)+.15)continue;
       let dx=m.x-p.x,dz=m.z-p.z,r=hypot(dx,dz);if(r>far||r<3)continue;
       let free=12,lane=8;
       for(let o of opp)if(!o.out){
        free=min(free,d2(o,m));let t=((o.x-p.x)*dx+(o.z-p.z)*dz)/(r*r);
        if(t>.06&&t<.94)lane=min(lane,hypot(p.x+t*dx-o.x,p.z+t*dz-o.z))
       }
       let score=dz*d*.64+free*.8+min(3,lane)*2.9-abs(r-ideal)*.32-abs(m.x)*.17/sx+(lane<1.3?-16:0)+random()*(7-2*skill);
       if(score>best){best=score;chosen=m}
      }
      if(caller){chosen=caller;best=100;caller.callUntil=0}
      if(range<shootRange&&abs(p.x)<P.bw*.7&&!caller&&p.i&&(range<shootRange*.63||random()<.63)){
       let corner=opp[0].x>0?-1:1;let a=atan2((P.gw*.72+random()*P.gw*.18)*corner-p.x,d*this.L-p.z);
       this.windup(p,'shoot',.41+random()*.32,a);
      }else if(chosen&&(caller||!p.i||pressure<3.8||best>8&&random()<(style===1?.88:.46)||abs(p.x)>W*.7&&dist<shootRange)){
       let cross=abs(p.x)>P.bw&&dist<shootRange||this.hand===p;
       this.windup(p,cross?'cross':best>19&&!caller&&dist>24*sz?'through':'pass',clamp(d2(p,chosen)/35,.24,.83),bearing(p,chosen),chosen)
      }else if(!p.i){this.windup(p,'cross',.77*clamp(sz*1.3,.55,1),d<0?PI:0)}
      p.timer=.36+random()*.42+(2-skill)*.12
     }
    }else if(!p.i){
     let from=this.L+d*b.z,intercept=clamp(from*.093,.52,4.9*sz);
     let close=from<P.bd*.85&&abs(b.x)<P.bw*.5&&!attack&&!this.shootout;
     p.dx=clamp(b.x*min(.76,4/max(from,.3)),-P.gw+.38,P.gw-.38);p.dz=d*(-this.L+(close?min(P.sd*1.1,max(.4,from*.45)):intercept));
     p.run=1;p.low=from<22*sz;
     if(p.dive){p.dx=p.x+p.diveDir*1.7;p.dz=p.z}
    }else if(this.practice&&this.drill==='Passing'&&this.target!==p){p.run=0}
    else if(!owner&&(p===chaser||this.target===p)){
     let t=min(.88,db/10);p.dx=clamp(b.x+b.vx*t,-W+.1,W-.1);p.dz=clamp(b.z+b.vz*t,-this.L+.2,this.L-.2);p.run=1
    }else if(p===presser){
     // Close down from the goal side, then jockey (slow, low stance) instead of running through the carrier.
     let gx=goalSide.x-owner.x,gz=goalSide.z-owner.z,gl=hypot(gx,gz)||1,dOwn=d2(p,owner);
     p.dx=owner.x+owner.vx*.25+gx/gl*.85;p.dz=owner.z+owner.vz*.25+gz/gl*.85;
     p.run=dOwn>6?1:.82;p.low=dOwn<2.2;
     if(db<1.39&&this.T-this.lastKick>.42&&p.timer<0){
      this.challenge(p,random()<.066&&db>1);p.timer=.75+(2-skill)*.2
     }
    }else if(p===cover){
     // Second defender: stays 5-6 m behind the ball, between it and goal, ready if the presser is beaten. Never tackles.
     let gx=goalSide.x-b.x,gz=goalSide.z-b.z,gl=hypot(gx,gz)||1,back=5.6*max(.6,s);
     p.dx=clamp(b.x+gx/gl*back-b.x*.08,-W+3,W-3);p.dz=b.z+gz/gl*back;p.run=.86;p.low=d2(p,b)<7;free.push(p)
    }else{
     let depth=d*b.z,def=rawZ<-20,forward=rawZ>8;
     let zp=z*.88+depth*(def?.73:.68)+((attack?7.5:-4)+(press?3:low?-5:0))*sz;
     if(attack&&forward)zp=max(zp,depth+10*sz);
     if(attack&&def&&abs(x)>15*sx&&style!==3)zp+=13*sz;
     if(attack)zp=min(zp,max(depth,line)-1.08);
     if(!attack&&def)zp=min(zp,depth-3.4*max(.6,sz));
     if(!attack&&def&&depth>13*sz)zp=max(zp,-12*sz);
     let xp=-d*x*(attack?1.02:.8)+b.x*.25;
     if(!attack){
      // Mark the nearest free attacker. Each attacker gets one marker at most, and nobody marks the ball carrier.
      let threat=null,dist=13*max(.6,s);for(let o of opp)if(o.i&&!o.out&&o!==owner&&!marked.has(o)){
       let r=hypot(o.x-xp,o.z-zp*d);if(r<dist){dist=r;threat=o}
      }
      if(threat){marked.add(threat);xp=mix(xp,threat.x,.62);zp=mix(zp,threat.z*d-1.5,.55)}
     }else if(this.practice){xp=p.x;zp=p.z*d}
     p.dx=clamp(xp+sin(this.T*.84+p.i*3)*1.44*sx,-W+3,W-3);p.dz=d*clamp(zp,-this.L+4*sz,this.L-3.4*sz);p.run=.74;free.push(p)
    }
   }
   if(this.state==='live'&&!this.practice)this.spread(free,owner||b,side);
  }
  this.ref.dx=clamp(b.x-8*sx,-W+7*sx,W-6*sx);this.ref.dz=b.z+7*sz;this.ref.run=.85
 },
 // After a goal or a foul. The scorer runs off and celebrates, team-mates run over to him,
 // the other team walks back. After a foul everybody slows down.
 thinkPause(){
  let s=this.scorer;
  for(let p of this.all){
   if(p.out||p.ctl)continue;p.low=false;p.dx=p.x;p.dz=p.z;p.run=0;
   if(this.state==='stop'||!s||p===this.ref)continue;
   let d=this.dir(p.side);
   if(p===s){
    if(p.celeb===3){p.dx=p.x+sin(p.a+.8)*5;p.dz=p.z+cos(p.a+.8)*5;p.run=.8}
    else if(!p.celeb&&this.T-this.eventT<2.6){p.dx=Math.sign(p.x||1)*(this.W-3);p.dz=Math.sign(p.z||1)*(this.L-4);p.run=1}
   }else if(p.side===s.side&&p.i){
    if(d2(p,s)>40*this.P.s)continue;
    let a=p.i*2.1+p.side,r=2.4+(p.i%3)*.6;p.dx=s.x+sin(a)*r;p.dz=s.z+cos(a)*r;p.run=d2(p,s)>6?1:.55
   }else if(p.i){p.dx=p.x*.9;p.dz=-d*this.L*.2;p.run=.28}
  }
 },
 // Keeps players who are not on the ball out of a ring around it, and apart from each other, so they don't bunch or bump.
 spread(list,ball,side){
  let k=max(.6,this.P.s),ring=(this.owner&&this.owner.side!==side?5:6)*k,gap=4*k;
  for(let p of list){
   if(p===this.cover0||p===this.cover1)continue;
   let x=p.dx-ball.x,z=p.dz-ball.z,r=hypot(x,z);
   if(r<ring){if(r<.01){x=0;z=-this.dir(side);r=1}p.dx=ball.x+x/r*ring;p.dz=ball.z+z/r*ring}
  }
  for(let pass=0;pass<2;pass++)for(let i=0;i<list.length;i++)for(let j=i+1;j<list.length;j++){
   let a=list[i],c=list[j],x=a.dx-c.dx,z=a.dz-c.dz,r=hypot(x,z);if(r>=gap)continue;
   if(r<.01){x=1;z=0;r=1}let f=(gap-r)/2/r;a.dx+=x*f;a.dz+=z*f;c.dx-=x*f;c.dz-=z*f
  }
  for(let p of list){p.dx=clamp(p.dx,-this.W+1,this.W-1);p.dz=clamp(p.dz,-this.L+.6,this.L-.6)}
 },
 move(p,h){
  let c=p.ctl,user=!!c,speed=hypot(p.vx,p.vz),dx=p.dx-p.x,dz=p.dz-p.z,len=hypot(dx,dz),a=atan2(dx,dz),run=p.run*clamp((len-.23)*.42,0,1);
  let celebrating=this.state==='goal'||this.state==='celebrate';
  if(user){
   let free=this.state==='live'||celebrating;
   run=free?c.strength*(c.sprint?1:c.close?.34:.69):0;a=(c.aim??p.a)-atan2(c.x||0,c.y||0);p.low=!!c.close&&this.state==='live';
   if(this.shootout&&!p.i)run=0
  }
  if(p.fall||p.wind||p.anim>.45||this.hand===p)run=0;
  if(p.celeb&&p.celeb!==3)run=0; // most celebrations happen on the spot (the knee slide glides)
  if(this.penShot&&!p.i){run=0;if(!p.penCommitted&&p.penReact<this.T&&p.diveDir){p.dive=1;p.penCommitted=true}}
  // Stamina is unlimited: players always run at full speed.
  let maxspeed=(5.65+.033*p.st.pace)*(this.owner===p?.925:1);
  if(p.dive>0){p.vx=p.diveDir*5.2*p.dive;p.vz=0;run=0}
  else if(p.slide>0||p.skill>.28||p.celeb===1&&p.ct<1.7){let f=p.celeb===1?1.25:2.3;p.vx*=1-h*f;p.vz*=1-h*f}
  else{
   let tx=sin(a)*run*maxspeed,tz=cos(a)*run*maxspeed,l=hypot(tx-p.vx,tz-p.vz);
   let accel=(run<.1?24:12+.061*p.st.pace)*(cfg.weather===1?.85:1);
   let k=min(1,h*accel/max(.001,l));p.vx=mix(p.vx,tx,k);p.vz=mix(p.vz,tz,k)
  }
  if(!p.wind&&p.anim<.4&&!p.dive&&!(p.celeb&&p.celeb!==3)){
   // Your player turns to where the camera points when standing still, so he always faces "forward".
   // AI players face the ball, but not when it is right at their feet (that made them spin on the spot).
   // While celebrating, team-mates face the scorer.
   let ballFace=celebrating?(this.scorer&&p!==this.scorer?bearing(p,this.scorer):p.a):d2(p,this.ball)>.6?bearing(p,this.ball):p.a;
   let face=user?(run>.04&&!p.low?a:(c.aim??p.a)):(!p.i||run<.1||p.low)?ballFace:a;
   p.a+=clamp(angle(face-p.a),-h*(user&&run<=.04?7:10),h*(user&&run<=.04?7:10))
  }
  p.x=clamp(p.x+p.vx*h,-this.W-.23,this.W+.23);p.z=clamp(p.z+p.vz*h,-this.L-.14,this.L+.14);
  p.phase+=h*min(speed*3.32,7.8+speed*.87);p.energy=1
 },
 contacts(){
  let ps=this.players,n=ps.length;
  for(let i=0;i<n;i++){
   let a=ps[i];if(a.out)continue;
   for(let j=i+1;j<n;j++){
    let b=ps[j];if(b.out||abs(a.x-b.x)>.56||abs(a.z-b.z)>.56)continue;
    let x=a.x-b.x,z=a.z-b.z,d=hypot(x,z)||.001;if(d>=.535)continue;
    // Online, people move their own player, so only the AI player is pushed.
    if(a.remote&&b.remote)continue;
    let f=(.535-d)/d,k=a.remote?0:b.remote?1:b.st.strength/(a.st.strength+b.st.strength);
    a.x+=x*f*k;a.z+=z*f*k;b.x-=x*f*(1-k);b.z-=z*f*(1-k)
   }
  }
 },
 take(p,hand=false){
  let b=this.ball;
  if(this.offside.includes(p)){this.stats[p.side].offsides++;audio.whistle();this.restart('Offside',1-p.side,p.x,p.z);return}
  if(this.passBy&&this.passBy!==p&&this.passBy.side===p.side){this.assist=this.passBy;this.assistAt=this.T;if(this.assist===this.me)this.rating+=.055}
  if(this.last?.side!==p.side)this.assist=null;
  this.last=this.owner=p;this.offside=[];this.passBy=null;this.target=null;this.hand=hand?p:null;p.touch=0;p.timer=hand?.81:.22+random()*.41;
  b.vx*=.15;b.vz*=.15;b.vy=0;b.spin=0;b.y=hand?1.16:BR;
  if(hand){b.x=p.x;b.z=p.z+this.dir(p.side)*.29}
  if(!p.side&&cfg.switching===1&&p.i&&!this.locked)this.select(p)
 },
 physics(h){
  let b=this.ball,L=this.L,P=this.P,p=this.owner,wet=cfg.weather===1;
  if(this.hand)return;
  if(this.penShot&&this.T-this.lastKick>1.19)this.penShot=false;
  if(p){
   let dist=d2(p,b),v=hypot(p.vx,p.vz),sprint=v>6.22;
   if(dist>(p.remote?2.2:1.62)||b.y>.86||p.fall||p.slide){this.owner=null;p.cool=.12}
   else if(p.touch<=0&&!p.wind){
    let a=p.a,extra=sprint?.37:p.low?-.09:0;
    let future=.74+extra+(91-p.st.control)*.002;
    let x=p.x+sin(a)*future+cos(a)*(.091*sin(p.phase)-.165),z=p.z+cos(a)*future-sin(a)*(.091*sin(p.phase)-.165);
    let period=p.low?.14:sprint?.29:.205;
    b.vx=p.vx+(x-b.x)/period;b.vz=p.vz+(z-b.z)/period;b.spin=0;
    let speed=hypot(b.vx,b.vz),k=min(1,(v+4.1)/max(.001,speed));b.vx*=k;b.vz*=k;
    p.touch=period; if(v>3&&dist<1.1)audio.kick(.075)
   }
  }
  let prevX=b.x,prevZ=b.z,prevY=b.y;
  let v=hypot(b.vx,b.vz,b.vy),drag=.0126*v,curve=.009*b.spin;
  // Radius .11 m, mass .43 kg. Effective air coefficient absorbs the area/mass ratio.
  b.vx+=h*(-drag*b.vx+curve*b.vz);b.vz+=h*(-drag*b.vz-curve*b.vx);b.vy-=h*(9.81+drag*b.vy);b.spin*=1-h*.53;
  b.x+=b.vx*h;b.z+=b.vz*h;b.y+=b.vy*h;
  if(b.y<BR){
   b.y=BR;if(b.vy<-.94){if(b.vy<-2.1)audio.kick(min(.35,-b.vy*.04));b.vy*=(wet?-.41:-.55);b.vx*=.94;b.vz*=.94}
   else{b.vy=0;let k=max(0,1-h*(wet?1.3:1.95)/max(.001,hypot(b.vx,b.vz)));b.vx*=k;b.vz*=k}
  }
  let post=P.gw+.06,bar=P.gh+.06;
  if(abs(b.z)>L-.45&&b.y<bar+.32){
   let d=Math.sign(b.z),x=Math.sign(b.x)*post;
   // Sweep the segment against the two uprights and the bar.
   for(let isBar of [false,true]){
    if(isBar&&abs(b.x)>post+.07||!isBar&&b.y>bar+.07)continue;
    let rx=isBar?prevY-bar:prevX-x,rz=prevZ-d*L,dx=isBar?b.y-prevY:b.x-prevX,dz=b.z-prevZ;
    let t=clamp(-(rx*dx+rz*dz)/(dx*dx+dz*dz+1e-10),0,1),dis=hypot(rx+t*dx,rz+t*dz);
    if(dis>.17)continue;
    let event=max(0,t-sqrt(max(0,.17**2-dis**2)/(dx*dx+dz*dz+1e-10))),nx=rx+event*dx,nz=rz+event*dz,r=hypot(nx,nz)||1;
    nx/=r;nz/=r;let dot=nx*(isBar?b.vy:b.vx)+nz*b.vz;
    if(dot<0){
     if(isBar){b.vy-=1.76*dot*nx;b.y=bar+nx*.171}else{b.vx-=1.76*dot*nx;b.x=x+nx*.171}
     b.vz-=1.76*dot*nz;b.z=d*L+nz*.171;audio.tone(880,410,.41,.24);audio.post?.();this.owner=null
    }
   }
  }
  if(abs(b.z)>L+BR||abs(b.x)>this.W+BR){
   let s=b.z*this.dir(0)>0?0:1,f=Math.sign(b.z),x=Math.sign(b.x);
   if(abs(b.z)>L+BR&&abs(b.x)<P.gw-BR&&b.y<P.gh-BR){this.goal(s);return}
   if(this.shootout){this.penResult(false);return}
   if(this.practice){this.training();return}
   if(abs(b.x)>this.W+BR)this.restart('Throw-in',1-(this.last?.side??0),x*this.W,clamp(b.z,-L+1,L-1));
   else if(this.last?.side!==s){this.stats[s].corners++;this.restart('Corner',s,x*(this.W-.35),f*(L-.28))}
   else this.restart('Goal kick',1-s,x*P.sw*.65,f*(L-P.sd),this.teams[1-s][0]);return
  }
  for(let q of this.players){
   if(q.out||q===this.owner||q.fall||q.cool>0||q.slide||q===this.last&&this.T-this.lastKick<.26)continue;
   let d=d2(q,b),dir=this.dir(q.side);
   if(!q.i&&abs(b.x)<P.bw&&dir*b.z<P.bd-L&&this.last!==q){
    let t=(q.z-b.z)/b.vz,intercept=b.x+t*b.vx-q.x;
    if(!this.penShot&&!q.dive&&t>0&&t<.125+q.st.reflex*.00142&&abs(intercept)>.47&&abs(intercept)<P.gw+.64&&b.vz*dir<-5){
     q.dive=1;q.diveDir=Math.sign(intercept)
    }
    if(d<(q.dive?(this.penShot?.93:1.07):.77)&&b.y<(q.dive?min(2.34,P.gh-.1):1.91)&&abs(b.z)<L+.01){
     if(this.last?.side===q.side){this.take(q);return}
     this.penShot=false;this.stats[q.side].saves++;audio.kick(.49);
     if(this.shootout){this.penResult(false);return}
     if(this.practice){this.say('Saved',1);this.resetAt=this.T+1.18}
     if(v>15&&random()>.0054*q.st.handling){
      b.vx=(b.x-q.x)*10;b.vz=dir*(4+random()*4);b.vy=2.4;q.cool=.65;this.owner=null;this.last=q;this.target=null;this.passBy=null;this.offside=[];this.hand=null
     }else{this.take(q,true);q.dive=0}return
    }
   }
   if(this.shootout||this.owner||!q.i||d>1.15||b.y>1.86+q.jump)continue;
   if(b.y>1.05){
    if(d<.59&&(q.air>0||!q.ctl)&&b.y>1.36){this.last=q;b.vz=dir*10;b.vy=2.2;b.vx=-q.x*.34;q.cool=.33;q.air=.47}
    else if(d<.34){b.vx*=-.43;b.vz*=-.53;b.vy*=.45;q.cool=.27;this.last=q}continue
   }
   let reach=(q.ctl?(q.remote?1:.87):.66)+q.st.control*.0015;
   if(d<reach&&(v<17||this.target===q||!this.last)){
    this.take(q);return
   }else if(d<.36&&v>=17){
    b.vx=(b.x-q.x)*14-b.vx*.19;b.vz=(b.z-q.z)*15-b.vz*.19;b.vy=abs(b.vy)*.67+1;q.cool=.28;this.last=q;this.offside=[];this.target=null;return
   }
  }
 }
});
