// Procedural stadium ambience and short transients. No downloaded samples.
// ?mute in the address keeps the game silent: no AudioContext is ever created.
const MUTED=/[?&]mute\b/.test(location.search);
const audio={
 start(){
  if(MUTED)return;
  if(this.ctx){this.ctx.resume();this.volume();return}
  let ctx=this.ctx=new AudioContext(),out=this.out=ctx.createGain();out.connect(ctx.destination);
  let n=ctx.sampleRate*4,buf=this.noise=ctx.createBuffer(1,n,ctx.sampleRate),a=buf.getChannelData(0);
  for(let i=0;i<n;i++)a[i]=random()*2-1;
  this.terrace=ctx.createGain();this.terrace.connect(out);this.terrace.gain.value=.05;
  for(let [f,q,r] of [[390,.75,.89],[780,2,1],[1500,.9,1.06],[2950,.68,.72]]){
   let s=ctx.createBufferSource(),filter=ctx.createBiquadFilter();s.buffer=buf;s.loop=true;s.playbackRate.value=r;filter.type='bandpass';filter.frequency.value=f;filter.Q.value=q;s.connect(filter);filter.connect(this.terrace);s.start()
  }
  this.volume()
 },
 volume(){if(this.ctx)this.out.gain.setTargetAtTime(cfg.volume,this.ctx.currentTime,.04)},
 tone(hz,endHz,len,vol,wave='sine',delay=0){
  if(!this.ctx)return;const c=this.ctx,t=c.currentTime+delay,g=c.createGain(),s=wave==='noise'?c.createBufferSource():c.createOscillator();
  if(wave==='noise'){s.buffer=this.noise;let filter=c.createBiquadFilter();filter.frequency.value=hz;s.connect(filter);filter.connect(g)}
  else{s.type=wave;s.frequency.setValueAtTime(hz,t);s.frequency.exponentialRampToValueAtTime(endHz,t+len);s.connect(g)}
  g.gain.setValueAtTime(.001,t);g.gain.linearRampToValueAtTime(vol,t+.006);g.gain.exponentialRampToValueAtTime(.0001,t+len);g.connect(this.out);s.start(t);s.stop(t+len+.02)
 },
 kick(s=1){this.tone(174,49,.19,.56*s);this.tone(1850,1,.11,.42*s,'noise')},
 whistle(){this.tone(2440,2690,.68,.16);this.tone(2590,2810,.56,.09);this.tone(5100,1,.5,.13,'noise')},
 ui(){this.tone(490,735,.09,.17)},
 tick(t){
  if(!this.ctx)return;let c=this.ctx.currentTime;
  let active=mode==='play',val=active?.12+abs(game.ball.z)*.0027:.019;
  if(active&&game.state==='goal')val=.59;
  if(active&&game.state==='live'&&hypot(game.me.vx,game.me.vz)>2&&sin(game.me.phase*2)>.7&&t>(this.step||0)){this.step=t+.17;this.tone(470,1,.13,.14,'noise')}
  if(t>(this.next||0)){
   this.next=t+(active?.035+1.08:.46);let beat=(this.beat=(this.beat||0)+1);
   if(active&&beat%12<5&&mode==='play'){
    let f=[193,193,215,241,215][beat%12];for(let i=-5;i<6;i++)this.tone(f+i,f+i-6,.88,.009,'triangle',random()*.1)
   }else if(mode==='menu'){let f=[110,165,220,330,146.8,220,293.7,440,98,147,196,293.7,123.5,185,247,370][beat%16];this.tone(f,f*.995,1.2,.056,'triangle')}
  }
  this.terrace.gain.setTargetAtTime(val*(.93+.11*sin(t*3)),c,.21)
 }
};

