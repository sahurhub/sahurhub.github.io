const ui=$('ui'),hud=$('hud');
const brand='<div class="brand"><svg viewBox="0 0 44 32"><path d="M8 0H44L41 8H5ZM4 12H17L9 32H0L5 20H1ZM21 12H39L36 20H27L25 24H35L32 32H13Z"/></svg>TOUCHLINE <em>26</em></div>';
const menuItems=[['Kick-Off','setup:Kick-Off','Play a match on a full, medium or small pitch.'],['Online','online','Play friends in a party or anyone in a public match, with public and party chat.'],['Player Career','hub:Career','Build your player and earn a place at a new club.'],['Season','hub:Season','Take your club through 38 league fixtures.'],['Cup','hub:Cup','Four rounds. One trophy.'],['Training','setup:Training','Practise finishing, free kicks and close control.']];
const btn=(text,action,type='minor')=>`<button class="${type}" data-do="${action}">${text}</button>`;
const sel=(text,id,list,v,attr='')=>`<label class="pick"><span>${text}</span><select id="${id}" ${attr}>${list.map((n,i)=>`<option value="${i}" ${i===v?'selected':''}>${htmlSafe(n)}</option>`).join('')}</select></label>`;
const input=(text,id,v,t='text',a=1,b=20)=>`<label class="pick"><span>${text}</span><input id="${id}" type="${t}" min="${a}" max="${b}" value="${v}" maxlength="20" autocomplete="off"></label>`;
const choice=(name,key,list)=>sel(name,key,list,cfg[key],'data-key="'+key+'"');
const range=(name,key,a,b,step)=>`<label class="pick"><span>${name}</span><div class="row"><b>${cfg[key]}</b><input type="range" min="${a}" max="${b}" step="${step}" data-key="${key}" value="${cfg[key]}"></div></label>`;
const badge=(id,n=0)=>{let c=clubs[id],k=c.kits[n];return `<span class="shield" style="background:linear-gradient(115deg,${k[0]} 48%,${k[1]} 49% 52%,${k[0]} 53%);color:${k[1]}"><b style="background:${k[0]};padding:.07rem">${c.code}</b></span>`};
const teamName=(id,kit=0)=>`<div class="team">${badge(id,kit)}${clubs[id].name}</div>`;
let current='',back='',selection=0,kind='Kick-Off',drill=0,rebind='',settingsTab=0,settingsFrom='menu',squadId=13,subPosition=10;
const drills=['Free play','Dribbling','Finishing','Passing','Free kicks','Penalties'];
function release(){document.exitPointerLock?.();hud.hidden=true;resetInput()}
function mainMenu(){
 mode='menu';release();current='menu';game=null;back='';save('cfg',cfg);if(!film)titleScene();
 ui.innerHTML=`<section class="start"><header>${brand}<div class="toptools">${btn('Squads','roster','ghost')}${btn('Controls','help','ghost')}${btn('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h12m4 0h2M3 18h2m5 0h11M3 12h5m5 0h8"/><circle cx="17" cy="6" r="2"/><circle cx="11" cy="12" r="2"/><circle cx="8" cy="18" r="2"/></svg>Settings','settings','ghost')}</div></header>
 <div class="menu"><div class="tag">Play &nbsp; / &nbsp; 26–27</div>
 ${menuItems.map(([name,go],i)=>`<button class="mode" data-do="${go}" data-choice="${i}">${name}<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="4"><path d="M2 16H28M16 4L28 16L16 28"/></svg></button>`).join('')}
 <p class="menu-note" id="note"></p></div>
 <footer><div class="fixture">${teamName(cfg.home,cfg.kit)}<span class="versus">VS</span>${teamName(cfg.away,cfg.ak)}</div><div class="meta"><span>${fields[cfg.venue]}</span><span>${['Night','Day','Sunset'][cfg.time]}</span><span>${['Dry','Rain','Overcast'][cfg.weather]}</span></div></footer></section>`;
 highlight(selection);fit()
}
function highlight(i){let n=menuItems.length;selection=(i+n)%n;ui.querySelectorAll('.mode').forEach((b,i)=>b.classList.toggle('active',i===selection));$('note').textContent=menuItems[selection][2]}
function screen(tag,title,prev,body){
 current=tag;back=prev;rebind='';
 ui.innerHTML=`<section class="veil"><header>${brand}${btn('← &nbsp; Back',prev,'ghost')}</header><article class="content"><div><div class="eyebrow">${tag}</div><h1>${title}</h1></div>${body}</article></section>`;
 fit()
}
// Every menu screen must fit the window with no scrolling. All sizes are in rem, so if a screen is
// too tall, shrink the root text size a step at a time until it fits (down to 62%, then allow scrolling as a last resort).
function fit(){
 const root=document.documentElement;root.style.fontSize='';
 const v=ui.querySelector('.veil,.start');if(!v)return;
 v.classList.remove('tall');
 let base=parseFloat(getComputedStyle(root).fontSize),s=base;
 while(v.scrollHeight>v.clientHeight+1&&s>base*.62){s*=.96;root.style.fontSize=s.toFixed(2)+'px'}
 if(v.scrollHeight>v.clientHeight+1)v.classList.add('tall')
}
function unfit(){document.documentElement.style.fontSize=''}
addEventListener('resize',()=>{if(mode!=='play'&&mode!=='replay')fit()});
function setClub(side,id){
 if(!side){cfg.home=id;cfg.form=clubs[id].form;cfg.style=clubs[id].tactic;cfg.position=roles(cfg.form).lastIndexOf('ST');if(cfg.position<1)cfg.position=10}
 else{cfg.away=id;cfg.opp=clubs[id].form}
}
const pitchNames=pitches.map(p=>p.name+'  ·  '+p.short);
function setup(which){
 kind=which;let open=kind==='Kick-Off',practice=kind==='Training',locked=!open&&!practice;
 // Kick-Off can be played on a smaller pitch with 7 or 5 a side; those have their own formations.
 let size=open?cfg.pitch|0:0,N=pitches[size].n,big=N===11;
 if(!big){cfg.sform=min(cfg.sform|0,formSets[N].length-1);cfg.sopp=min(cfg.sopp|0,formSets[N].length-1);cfg.spos=clamp(cfg.spos??N-1,1,N-1)}
 function side(n){
  let key=n?'away':'home',club=clubs[cfg[key]],num=n?cfg.ak:cfg.kit,k=club.kits[num];
  return `<div class="sheet"><div class="label">${n?'Opposition':'Your club'}</div>
   <div class="opposite row"><div class="kit" style="background:linear-gradient(90deg,${k[1]} 11%,${k[0]} 11% 89%,${k[1]} 89%);color:${k[1]}">${n?10:9}</div>
    ${locked?'<h3>'+club.name+'</h3>':sel('',key,clubs.map(c=>c.name),club.id,'data-key="'+key+'"').replace('<label class="pick"><span></span>','').replace('</label>','')}</div>
   ${choice('Kit',n?'ak':'kit',['Home','Away','Third'])}
   ${kind==='Career'&&!n?'<div class="key">Position <em>'+roles(cfg.form)[cfg.position]+'</em></div>':big?choice('Formation',n?'opp':'form',formations):choice('Formation',n?'sopp':'sform',formSets[N])}
   ${n?choice('Difficulty','difficulty',['Amateur','Professional','World class']):choice('Team style','style',tactics)}
  </div>`
 }
 let mine=roles(big?cfg.form:cfg.sform,N),nos=shirtNumbers(mine),people=mine.map((r,i)=>r+'  ·  '+nos[i]+' '+squadName(cfg.home,nos[i])).slice(1);
 let start=kind==='Career'?'':big?sel('Your player','position',people,cfg.position-1,'data-pos="true"'):sel('Your player','spos',people,cfg.spos-1,'data-spos="true"');
 screen(which,practice?'Training arena':'Match setup',locked?'hub:'+kind:'menu',`
 <div class="cols">${side(0)}${practice?`<div class="sheet"><h3>Training session</h3>${sel('Drill','drill',drills,drill,'data-drill="true"')}${start}${choice('Difficulty','difficulty',['Amateur','Professional','World class'])}<p>Press G for another attempt. Use the mouse to aim, then hold and release to strike.</p></div>`:side(1)}</div>
 <div class="sheet grid2">${choice('Stadium','venue',fields)}${practice?'':kind==='Career'?'<div class="key">Player lock <em>On</em></div>':start}
 ${open?choice('Pitch','pitch',pitchNames):''}${choice('Time of day','time',['Night','Day','Sunset'])}${practice?'':sel('Match length','minutes',['2 minutes','4 minutes','6 minutes','10 minutes','20 minutes','90 minutes'],[2,4,6,10,20,90].indexOf(cfg.minutes),'data-duration="true"')}
 ${choice('Conditions','weather',['Dry','Rain','Overcast'])}${practice||kind==='Career'?'':choice('Switching','switching',['Manual · Tab','Automatic','Player lock'])}</div>
 <div class="line"><p>${open&&cfg.home===cfg.away?'Choose two different clubs.':kits(0)[0]===kits(1)[0]?'These kits may clash.':'Every club, player and stadium here is made up.'}</p><div class="actions">${btn('Controls','help')}${btn(practice?'Start training &nbsp; →':'Kick off &nbsp; →','play','primary')}</div></div>`)
}
function roster(){
 let c=clubs[squadId],xi=shirtNumbers(roles(c.form)),list=[...xi,...Object.keys(c.roster).map(Number).filter(n=>!xi.includes(n))];
 screen('Squads','Club directory','menu',`<div class="cols"><div class="sheet">
 ${sel('Club','rosterId',clubs.map(c=>c.name),squadId,'data-club="yes"')}<br><div class="opposite row">${badge(squadId)}<h2>${c.code}</h2></div><div class="key">Formation <span>${formations[c.form]}</span></div><div class="key">Style <span>${tactics[c.tactic]}</span></div><br>
 <p>The first eleven in their usual formation, then the rest of the squad. Every club and player is made up.</p></div>
 <div class="sheet"><h3>Squad &nbsp; / &nbsp; ${list.length}</h3><div class="scroll split">${list.map((n,i)=>`<div class="key"><em>${n}</em>${htmlSafe(c.roster[n])}<span>${i<11?roles(c.form)[i]:'Squad'}</span></div>`).join('')}</div></div></div>`)
}
const keysText={forward:'Forward',back:'Back',left:'Left',right:'Right',sprint:'Sprint',through:'Through ball / jump',cross:'Lob / cross',skill:'Ball roll / drag back',close:'Close control / jockey',slide:'Slide tackle',switch:'Switch player',request:'Call for a pass',shoulder:'Swap shoulder',centre:'Recentre / find ball',shoot:'Shoot / tackle',pass:'Pass'};
function keyname(t){return t.replace('Key','').replace('Left','').replace('Control','Ctrl').replace('Mouse0','LMB').replace('Mouse2','RMB').replace('Arrow','')}
function help(){
 let prev=mode==='pause'?'pause':current==='menu'?'menu':'setup:'+kind;
 screen('Controls','On the pitch',prev,`<div class="cols"><div class="sheet"><h3>Keyboard & mouse</h3><div class="grid2">${Object.entries(keysText).map(([k,v])=>`<div class="key"><span>${v}</span><kbd>${keyname(cfg.keys[k])}</kbd></div>`).join('')}</div></div>
 <div class="sheet"><h3>Controller</h3>${[['Left / right stick','Move / camera'],['A / X / Y','Pass / cross / through'],['B','Shoot or tackle'],['RT / LT','Sprint / jockey'],['LB / RB','Switch / skill'],['D-pad down / up','Slide / request'],['L3 / R3','Shoulder / recenter'],['Start','Pause']].map(([k,v])=>'<div class="key">'+k+'<span>'+v+'</span></div>').join('')}</div></div>
 <p>Move the mouse to look around and aim (up and down too; you can invert it in Settings, Camera). Hold a kick to charge it, then release. Hold close control for a curling shot or the skill button for a chip. Use the skill button while moving sideways or backwards. Esc pauses. Press G to reset training.</p>`)
}
function settings(tab=0){
 settingsTab=tab;
 let tabs=['Play','Camera','Graphics','Bindings'];
 let body=[
 choice('Aim assist','aim',['Manual','Light','Strong'])+choice('Player switching','switching',['Manual','Automatic','Locked'])+range('Volume','volume',0,1,.01)+range('Stick dead zone','dead',.03,.4,.01),
 range('Distance · m','dist',3,7,.1)+range('Height · m','height',1.6,3.6,.05)+range('Field of view','fov',70,100,1)+range('Sensitivity','sens',.2,3,.05)+choice('Invert look up / down','invert',['Off','On'])+choice('Follow the ball','tracking',['Off','On'])+sel('Shoulder','shoulder',['Right','Left'],cfg.shoulder===1?0:1,'data-shoulder="1"'),
 choice('Preset','quality',['Low','Medium','High','Ultra'])+range('Resolution scale','scale',.5,1.3,.02)+choice('Shadow quality','shadows',['Off','Medium','High'])+choice('Grass density','grass',['Off','Medium','High','Ultra'])+choice('Spectators','crowd',['Off','Medium','High','Full'])+sel('Anti-aliasing','aa',['Off','On'],+cfg.aa,'data-aa="true"'),
 Object.keys(keysText).map(k=>`<div class="key"><span>${keysText[k]}</span>${btn(keyname(cfg.keys[k]),'bind:'+k,'bind')}</div>`).join('')
 ][tab];
 screen('Settings','Preferences',settingsFrom,`<div class="row">${tabs.map((name,i)=>btn(name,'tab:'+i,i===tab?'primary':'minor')).join('')}</div><div class="sheet grid2">${body}</div><div class="line"><p id="feedback">${tab===3?'Select a binding and press a key. Escape cancels.':'Changes are saved on this device.'}</p>${btn('Apply settings','apply','primary')}</div>`)
}
function statsHTML(g){
 let a=g.stats[0],b=g.stats[1],pos=round(a.ball*100/(a.ball+b.ball||1));
 return `<div class="sheet"><div class="bscore">${teamName(cfg.home,cfg.kit)}<span class="scoreBig">${g.score.join(' – ')}</span>${teamName(cfg.away,cfg.ak)}</div>
 ${g.shootout?'<div class="key">'+g.pens[0].filter(Boolean).length+' <span>Penalties</span> '+g.pens[1].filter(Boolean).length+'</div>':''}
 <div class="key">${pos}%<span>Possession</span>${100-pos}%</div>
 ${['shots','passes','saves','tackles','corners','offsides','fouls'].map(k=>`<div class="key">${a[k]}<span>${k[0].toUpperCase()+k.slice(1)}</span>${b[k]}</div>`).join('')}</div>`
}
function pause(){
 if(mode==='results'||!game)return;
 if(game.net){onlineMenu();return}
 mode='pause';release();game.manual=null;
 // The pause menu replay shows the last 14 seconds at half speed (the automatic ones show goals and fouls).
 screen(game.kind,'Paused','resume',`${statsHTML(game)}<div class="actions">${btn('Leave match','leave')}${game.kind!=='Career'&&!game.practice?btn('Team','team'):''}${btn('Settings','settings')}${btn('Controls','help')}${game.history.length>30?btn('Replay','replay'):''}${btn('Resume &nbsp; →','resume','primary')}</div>`)
}
function teamScreen(){
 let g=game,ps=g.teams[0],big=g.n===11;
 screen('Team','Tactics & changes','pause',`<div class="cols"><div class="sheet">${choice('Approach','style',tactics)}${big?choice('Formation','form',formations):choice('Formation','sform',formSets[g.n])}
 <p>Change how your side holds its shape. Substitutions left &nbsp; ${5-g.subs}</p></div>
 <div class="sheet">${sel('Player off','outgoing',ps.slice(1).map(p=>p.name+' · '+p.role+(p.out?' · Sent off':'')),0)}<br>${g.subs<5?btn('Bring on '+bench(cfg.home)[g.subs]+' '+squadName(cfg.home,bench(cfg.home)[g.subs]),'sub','minor'):'<p>No substitutions left.</p>'}</div></div>${btn('Done','pause','primary')}`)
}
function endMatch(g){
 mode='results';release();award(g);
 let label=g.kind==='Kick-Off'?'menu':'hub:'+g.kind;
 screen('Full-time',g.winner<0?'Draw':g.winner===0?'Victory':'Defeat',label,`${statsHTML(g)}<div class="line"><p>${g.goals.slice(-5).map(([s,n,t])=>htmlSafe(n)+' '+Math.floor(t)+'′').join(' &nbsp; · &nbsp; ')}</p><div class="actions">${g.kind==='Kick-Off'?btn('Rematch','play'):''}${btn('Continue &nbsp; →',label,'primary')}</div></div>`)
}
function act(action){
 let [a,b]=action.split(':');audio.ui();
 switch(a){
  case 'menu':film=false;mainMenu();break;
  case 'online':online.open();break;
  case 'on':online.act(b);break;
  case 'roster':squadId=cfg.home;roster();break;
  case 'setup':setup(b);break;
  case 'help':help();break;
  case 'play':if(cfg.home===cfg.away&&kind!=='Training')return;startGame();break;
  case 'settings':settingsFrom=mode==='pause'?'pause':'menu';settings();break;
  case 'tab':settings(+b);break;
  case 'bind':rebind=b;$('feedback').textContent='Press a key for '+keysText[b];break;
  case 'apply':case 'save':
   save('cfg',cfg);resetRenderer();audio.volume();field();if(game){game.locked=game.online||game.practice||game.kind==='Career'||cfg.switching===2;resize()}act(settingsFrom);break;
  case 'pause':pause();break;
  case 'resume':resume();break;
  case 'leave':screen('Match','Leave this match?','pause','<p>Progress in this match will be lost.</p><div class="actions">'+btn('Cancel','pause')+btn('Leave','menu','primary')+'</div>');break;
  case 'team':teamScreen();break;
  case 'sub':{
   let p=game.teams[0][1 + +$('outgoing').value];if(p.out)return;
   p.no=bench(cfg.home)[game.subs];p.name=squadName(cfg.home,p.no);p.energy=1;p.card=0;p.look=32+game.subs;p.st=profile(cfg.home,p.i,p.role,++game.subs);remake(p);teamScreen();break}
  case 'replay':{let h=game.history,to=h[h.length-1].f;game.manual={from:max(h[0].f,to-14),to,t:0};mode='replay';hud.hidden=false;ui.innerHTML='';unfit();break}
  case 'hub':hub(b);break;
  case 'new':if(b==='Season'){season=roundRobin(+$('leagueClub').value);save('season',season)}else{cup=newCup(+$('leagueClub').value);save('cup',cup)}hub(b);break;
  case 'create':createCareer();break;
  case 'fixture':loadFixture(b);break;
  case 'erase':screen(b,'Replace saved '+b+'?','hub:'+b,'<p>The existing save for this mode will be removed.</p><div class="actions">'+btn('Keep save','hub:'+b)+btn('Replace','confirm:'+b,'primary')+'</div>');break;
  case 'confirm':if(b==='Season')season=null;else if(b==='Cup')cup=null;else career=null;save(b.toLowerCase(),null);hub(b);break;
  case 'next':{let s=b==='Season'?season:career.league,n=roundRobin(s.team);n.year=s.year+1;if(b==='Season')season=n;else career.league=n;save(b.toLowerCase(),b==='Season'?season:career);hub(b);break}
  case 'last':{let s=b==='Season'?season:career.league;screen('Results','Matchday '+s.round,'hub:'+b,'<div class="sheet">'+s.results.at(-1).map(([a,b,x,y])=>'<div class="key">'+clubs[a].name+'<em>'+x+' – '+y+'</em>'+clubs[b].name+'</div>').join('')+'</div>');break}
  case 'train':train();break;
  case 'workout':career.points++;career.trained=true;save('career',career);train();break;
  case 'boost':if(career.points){career.boost[b]++;career.points--;save('career',career)}train();break;
  case 'transfer':screen('Career','Transfer offer','hub:Career','<div class="sheet"><h2>'+clubs[career.offer].name+'</h2><p>Join the new club for the remaining fixtures. Your season and individual statistics carry over.</p></div><div class="actions">'+btn('Stay','decline')+btn('Sign','sign','primary')+'</div>');break;
  case 'sign':career.league.team=career.offer;
  case 'decline':career.offer=null;save('career',career);hub('Career');break
 }
}
ui.addEventListener('click',e=>{let b=e.target.closest('button');if(b?.dataset.do)act(b.dataset.do)});
ui.addEventListener('mouseover',e=>{let b=e.target.closest('.mode');if(b)highlight(+b.dataset.choice)});
ui.addEventListener('input',e=>{let el=e.target;if(el.type==='range'){cfg[el.dataset.key]=+el.value;el.previousElementSibling.textContent=el.value;audio.volume()}});
ui.addEventListener('change',e=>{
 let el=e.target,d=el.dataset,key=d.key,v=+el.value;
 if(d.oset){online.setting(d.oset,el.value);return} // online party settings (leader only)
 if(d.club){squadId=v;roster();return}
 if(d.duration)cfg.minutes=[2,4,6,10,20,90][v];
 if(d.drill)drill=v;if(d.pos)cfg.position=v+1;if(d.spos)cfg.spos=v+1;if(d.aa)cfg.aa=!!v;if(d.shoulder)cfg.shoulder=v?-1:1;
 if(!key)return;cfg[key]=v;
 if(key==='quality'){cfg.scale=[.64,.86,1,1.2][v];cfg.grass=v;cfg.crowd=v;cfg.aa=v>0;cfg.shadows=min(v,2);settings(2);return}
 if(key==='home'||key==='away'){setClub(+(key==='away'),v);if(key==='home')cfg.venue=v===20?2:v===0?1:0}
 if(key==='form'){let i=roles(v).lastIndexOf('ST');cfg.position=i<1?10:i}
 if(key==='pitch'||key==='sform')cfg.spos=pitches[cfg.pitch|0].n-1;
 if(current==='Team'){game.styles[0]=cfg.style;game.setShape(0,game.n===11?cfg.form:cfg.sform)}
 else if(current===kind&&['home','away','kit','ak','form','sform','pitch'].includes(key))setup(kind)
});

