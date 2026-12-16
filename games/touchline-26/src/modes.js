// Schedules, persistence and player development.
function roundRobin(team){
 let ring=seq(20,i=>i),days=[],table=ring.map(id=>({id,w:0,d:0,l:0,gf:0,ga:0,pts:0}));
 for(let r=0;r<19;r++){
  days.push(seq(10,j=>(j+r)%2?[ring[19-j],ring[j]]:[ring[j],ring[19-j]]));ring.splice(1,0,ring.pop())
 }
 days=days.concat(days.map(day=>day.map(([a,b])=>[b,a])));
 return {team,days,table,round:0,results:[],scorers:{},year:1}
}
function sortTable(s){return [...s.table].sort((a,b)=>b.pts-a.pts||(b.gf-b.ga)-(a.gf-a.ga)||b.gf-a.gf||a.id-b.id)}
function simulate(id,other){
 let chance=clamp(.198+(clubs[id].rating-clubs[other].rating)*.006,.076,.44);
 return seq(7,()=>random()<chance?1:0).reduce((a,b)=>a+b,0)
}
function advanceLeague(s,g){
 let scores=[];for(let [a,b] of s.days[s.round]){
  let controlled=[a,b].includes(s.team);
  let x=controlled?g.score[+(b===s.team)]:simulate(a,b),y=controlled?g.score[+(a===s.team)]:simulate(b,a);
  for(let [id,gf,ga] of [[a,x,y],[b,y,x]]){
   let record=s.table[id];record.gf+=gf;record.ga+=ga;record.pts+=gf>ga?3:gf===ga?1:0;record[gf>ga?'w':gf===ga?'d':'l']++;
   let goals=controlled?g.goals.filter(v=>v[0]===+(s.team!==id)).map(v=>v[1]):seq(gf,()=>squadName(id,[11,7,10,9,9][Math.floor(random()*5)]));
   for(let n of goals){let name=clubs[id].code+'  ·  '+n;s.scorers[name]=(s.scorers[name]||0)+1}
  }scores.push([a,b,x,y])
 }
 s.results.push(scores);s.round++
}
function newCup(team){
 let a=clubs.map(c=>c.id).filter(id=>id!==team);
 for(let i=a.length-1;i>0;i--){let j=Math.floor(random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}
 return {team,draw:[team,...a.slice(0,15)],past:[],over:false}
}
function playCup(c,g){
 let winners=[],records=[];
 for(let i=0;i<c.draw.length;i+=2){
  let a=c.draw[i],b=c.draw[i+1],ours=a===c.team,x=ours?g.score[0]:simulate(a,b),y=ours?g.score[1]:simulate(b,a);
  let winner=ours?(g.winner===0?a:b):x===y?(random()>.5?a:b):x>y?a:b;
  winners.push(winner);records.push([a,b,x,y,winner])
 }
 c.past.push(records);c.draw=winners;c.over=winners.length===1||!winners.includes(c.team)
}
function oppFor(s){return s.days[s.round]?.find(pair=>pair.includes(s.team))?.find(id=>id!==s.team)}
function loadFixture(kind){
 let ss=kind==='Career'?career.league:season;
 let home=kind==='Cup'?cup.team:ss.team,away=kind==='Cup'?cup.draw[1]:oppFor(ss);
 setClub(0,home);setClub(1,away);cfg.venue=home===0?1:home===20?2:0;cfg.kit=0;cfg.ak=1;
 if(kind==='Career'){cfg.form=0;cfg.position=career.position}
 setup(kind)
}
function award(g){
 if(g.kind==='Season'){advanceLeague(season,g);save('season',season)}
 if(g.kind==='Cup'){playCup(cup,g);save('cup',cup)}
 if(g.kind==='Career'){
  let c=career;advanceLeague(c.league,g);c.matches++;let pro=g.pro;c.goals+=pro.goals;c.assists+=pro.assists; // (g.me is someone else after a red card)
  c.last=clamp(g.rating+(g.winner===0?.42:g.winner===1?-.29:0),3,10);c.xp+=round(c.last*10)+pro.goals*45+pro.assists*28+(c.last>=7?30:0);c.trained=false;
  if(c.xp>=180){c.xp-=180;c.level++;c.points+=2}
  if(c.matches%5===0||c.league.round===38)c.offer=(c.league.team+7+c.matches)%20;
  if(c.offer===c.league.team)c.offer=(c.offer+1)%20;save('career',c)
 }
}
function careerForm(){
 screen('Player career','Create your player','menu',`
 <div class="cols"><div class="sheet">
 ${input('Shirt name','nm','MERCER')}${input('Number','num',9,'number',1,99)}${input('Nationality','nat','England')}${sel('Starting club','club',clubs.slice(0,20).map(c=>c.name),min(19,cfg.home))}
 ${sel('Position','pos',['Left back','Centre back','Centre back · right','Right back','Holding midfielder','Central midfielder','Left wing','Attacking midfielder','Right wing','Centre-forward'],9)}
 ${sel('Stronger foot','foot',['Right','Left'],0)}</div>
 <div class="sheet">${input('Height in cm','cm',182,'number',160,202)}${sel('Build','build',['Lean','Athletic','Powerful'],1)}
 ${sel('Hair','hair',['Short','Tied','Curls'],2)}
 ${sel('Skin tone','skin',['Chestnut','Deep','Bronze','Warm','Umber','Fair'],0)}
 ${sel('Boots','boots',['Ivory','Coral','Ink','Sky','Lime','Gold'],0)}
 <p>Play in one position. Complete matches, develop your skills and earn offers from other clubs.</p></div></div>
 <div class="actions">${btn('Start career','create','primary')}</div>`)
}
function createCareer(){
 let val=id=>$(id).value,number=id=>+val(id);
 career={name:val('nm').trim().toUpperCase().replace(/[^A-Z À-Ž'-]/g,'').slice(0,11)||'MERCER',no:clamp(round(number('num')),1,99),nat:val('nat').slice(0,22),cm:clamp(number('cm'),160,202),skin:number('skin'),hair:number('hair'),boot:number('boots'),build:[.9,1,1.1][number('build')],foot:number('foot')?-1:1,position:number('pos')+1,league:roundRobin(number('club')),matches:0,goals:0,assists:0,xp:0,points:2,level:1,boost:{pace:0,shot:0,control:0,pass:0,stamina:0,strength:0}};
 save('career',career);hub('Career')
}
const roundNames={16:'Round of 16',8:'Quarter-finals',4:'Semi-finals',2:'Final',1:'Champions'};
function hub(kind){
 let c=kind==='Career',knock=kind==='Cup',s=c?career?.league:knock?cup:season;
 if(!s){
  if(c)return careerForm();
  return screen(kind,knock?'Knockout cup':'League season','menu',`<div class="sheet">${sel('Your club','leagueClub',clubs.slice(0,knock?22:20).map(t=>t.name),min(cfg.home,knock?21:19))}<p>${knock?'16 clubs · Single legs · Extra time and penalties':'20 clubs · 38 matchdays · Three points for a win'}</p></div><div class="actions">${btn(knock?'Draw fixtures':'Start season','new:'+kind,'primary')}</div>`)
 }
 let finished=knock?s.over:s.round===38,other=knock?s.draw[1]:oppFor(s),me=s.team,order=knock?[]:sortTable(s),rank=order.findIndex(x=>x.id===me)+1;
 let champion=knock?s.draw.length===1&&s.draw[0]===me:finished&&rank===1;
 let title=finished?(champion?'Champions':knock?'Cup run over':'Season complete'):knock?roundNames[s.draw.length]:'Matchday '+(s.round+1);
 let record=knock?`<div class="sheet"><h3>${finished?'Last round':'Cup draw'}</h3><div class="scroll">${finished?s.past.at(-1).map(([a,b,x,y,w])=>`<div class="key">${clubs[a].code} &nbsp; ${x} – ${y} &nbsp; ${clubs[b].code}<em>${clubs[w].name}</em></div>`).join(''):seq(s.draw.length/2,i=>`<div class="key">${clubs[s.draw[2*i]].name}<span>v</span>${clubs[s.draw[2*i+1]].name}</div>`).join('')}</div></div>`:
 `<div class="sheet"><h3>League table</h3><div class="scroll"><table><thead><tr>${['#','Club','W','D','L','GF','GA','GD','Pts'].map(h=>'<th>'+h+'</th>').join('')}</tr></thead><tbody>${order.map((t,i)=>`<tr class="${t.id===me?'activeRow':''}"><td>${i+1}</td><td>${clubs[t.id].name}</td><td>${t.w}</td><td>${t.d}</td><td>${t.l}</td><td>${t.gf}</td><td>${t.ga}</td><td>${t.gf-t.ga}</td><td>${t.pts}</td></tr>`).join('')}</tbody></table></div></div>`;
 let info=c?`<div class="eyebrow">${htmlSafe(career.nat)}  /  ${roles(0)[career.position]}  /  Level ${career.level}</div><h2>${career.no} &nbsp; ${htmlSafe(career.name)}</h2>
 <div class="key">Matches &nbsp; ${career.matches} <span>Goals &nbsp; ${career.goals}</span> Assists &nbsp; ${career.assists}</div><div class="key"><span>XP &nbsp; ${career.xp} / 180</span>Last rating &nbsp; ${career.last?.toFixed(1)??'—'}</div><p>Objective • Finish with a 7.0 rating for 30 bonus XP.</p><div class="row">${btn('Training  ·  '+career.points,'train','pill')}${career.offer!=null?btn('Offer  ·  '+clubs[career.offer].name,'transfer','pill'):''}</div>`:
 knock?`<p>Single elimination. Draws go to extra time and penalties.</p>${s.past.map((r,i)=>`<div class="key">${roundNames[r.length*2]}<span>${clubs[r[0][1]].name}</span> ${r[0][2]} – ${r[0][3]}</div>`).join('')}`:
 `<div class="label">Leading scorers</div>${Object.entries(s.scorers).sort((a,b)=>b[1]-a[1]).slice(0,4).map(([p,n])=>`<div class="key">${p}<em>${n}</em></div>`).join('')||'<p>No goals recorded yet.</p>'}`;
 screen(kind,title,'menu',`<div class="cols"><div class="sheet"><div class="eyebrow">${knock?'Cup':('Season '+s.year+' &nbsp; / &nbsp; Position '+rank)}</div>
 <div class="opposite row">${badge(me)}<h3>${clubs[me].name}</h3></div>
 ${finished?'<h2>'+ (champion?'★ &nbsp; Trophy won':'Results')+'</h2>':`<div class="key"><span>Up next</span>${clubs[other].name}</div>`}<br>${info}</div>${record}</div>
 <div class="actions">${btn('New '+kind.toLowerCase(),'erase:'+kind)}${!knock&&s.round?btn('Latest results','last:'+kind):''}${!finished?btn('Play fixture &nbsp; →','fixture:'+kind,'primary'):knock?'':btn('Next season','next:'+kind,'primary')}</div>`)
}
function train(){
 screen('Career','Training','hub:Career',`<div class="sheet"><div class="line"><h3>${career.points} attribute points</h3>${career.trained?'<p>Play a match for another session.</p>':btn('Train  ·  +1 point','workout','pill')}</div><div class="grid2">${Object.entries(career.boost).map(([k,n])=>`<div class="key"><span>${k.toUpperCase()}</span>+${n}${career.points&&n<15?btn('Improve','boost:'+k,'pill'):''}</div>`).join('')}</div></div>`)
}

