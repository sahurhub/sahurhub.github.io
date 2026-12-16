'use strict';
const T=THREE, PI=Math.PI,tau=2*PI,{sin,cos,abs,sqrt,atan,atan2,hypot,min,max,exp,round,random}=Math;
const clamp=(x,a,b)=>max(a,min(x,b)),mix=(a,b,t)=>a+(b-a)*t,angle=a=>atan2(sin(a),cos(a)),d2=(a,b)=>hypot(a.x-b.x,a.z-b.z),bearing=(a,b)=>atan2(b.x-a.x,b.z-a.z),seq=(n,f)=>Array.from({length:n},(_,i)=>f(i)),rng=s=>()=>((s=Math.imul(s,1664525)+1013904223|0)>>>0)/4294967296;
const fields=['Ironworks Park','Kingsgate Arena','Estadio del Sol'];
// Formations for each team size (11, 7 and 5 a side). Shapes are written for a full 105 x 68 pitch;
// a match scales them to its own pitch.
const formSets={11:['4-2-3-1','4-3-3','4-4-2','3-4-3','3-5-2','4-1-4-1','5-3-2'],7:['2-3-1','3-2-1','2-2-2','3-1-2'],5:['2-1-1','1-2-1','2-2','1-1-2']};
const formations=formSets[11];
const makeShape=f=>{
 let lines=f.split('-').map(Number),out=[[0,-48,'GK']],depth=lines.length==2?[-24,8]:lines.length==3?[-28,-5,16]:[-30,-14,6,18];
 lines.forEach((n,i)=>seq(n,k=>{let last=i==lines.length-1,x=(k-(n-1)/2)*min(21,48/max(n-1,1)),w=abs(x)>16;
 out.push([x,depth[i]+(i===0&&w?4:0),i===0?(w?(x<0?'LB':'RB'):'CB'):last?(w?(x<0?'LW':'RW'):'ST'):w?(x<0?'LM':'RM'):depth[i]<-10?'DM':depth[i]>0?'AM':'CM'])}));return out
};
const shapeSets={};for(let n in formSets)shapeSets[n]=formSets[n].map(makeShape);
const shapes=shapeSets[11];
// Pitch sizes. L and W are half the length and half the width; gw/gh = goal half-width and height;
// bw/bd = penalty area half-width and depth; sw/sd = six-yard box; spot = penalty spot distance.
const pitches=[
 {name:'Full pitch',short:'11 v 11',n:11,L:52.5,W:34,gw:3.66,gh:2.44,bw:20.16,bd:16.5,sw:9.16,sd:5.5,spot:11,circle:9.15,offside:1},
 {name:'Medium pitch',short:'7 v 7',n:7,L:33,W:21,gw:3,gh:2.2,bw:13,bd:11,sw:6.2,sd:4,spot:8,circle:6.4,offside:0},
 {name:'Small pitch',short:'5 v 5',n:5,L:21,W:13.5,gw:2.5,gh:2.05,bw:8.5,bd:7,sw:4.3,sd:2.6,spot:6,circle:4.6,offside:0}];
function pitchFor(size,venue){
 let P={...pitches[size||0]};if(!size)P.L=venue?52.5:50.5;
 // sx/sz scale distances across / along the pitch (the AI was tuned on the full pitch). nd = net depth.
 P.sx=P.W/34;P.sz=size?P.L/52.5:1;P.s=(P.sx+P.sz)/2;P.nd=2.25*P.gh/2.44;
 // curve = how curved the stands are. out = how far back they stand, so the corners of the pitch are clear of them
 // (the two curved stadiums used to cut across the corners, with the flags inside the seats).
 let c=P.curve=[0,.13,.1][venue]||0,k=1-c/2,e=(P.L-P.W+.4)*c/4;
 P.out=c?max(0,(P.L+3.1+e)/k-P.L-3.21,(P.W+2.6+e)/k-P.W-2.81):0;return P
}
// Goal celebrations: number key, name, and how long the move lasts (seconds).
const celebs=[null,{name:'Knee slide',len:2.3},{name:'Backflip',len:1.5},{name:'Aeroplane',len:3.2},{name:'Point to the sky',len:2.4},{name:'Shush',len:2.4},{name:'Dance',len:3.2}];
// The clubs: code, home kit (shirt, trim, shorts), away kit, rating, tactic and formation. The names are in squads.js.
const clubs=clubNames.map((name,id)=>{
 let [code,home,away,rating,tactic,form]=[
 ['KGR','b3202e f2c14e 2a1a20','1c2836 e8b84f',86,1,1],
 ['ASV','6d2b5a b5e3ec f3efe6','e2ecf2 6b2f58',80,2,0],
 ['BAY','d9482b 18202e 161d29','f6f3ea 24404a',77,0,0],
 ['BRM','c42a3c f3efe2 20242c','1f3b44 ead7b6',76,2,1],
 ['SEA','1f7fae ffffff e9f1f4','f3d455 12345a',78,1,0],
 ['THB','2447a8 f2e9c9','eeebdc 2c4272',82,1,0],
 ['COA','8ccfd6 1d3a52','50204e dfcaa2',71,3,0],
 ['SWE','2c3f86 d4473f','ebebee 2a3766',77,2,3],
 ['HBG','2a5cc4 f7f2e2 f2efe6','ecc974 1c1c20',76,3,0],
 ['WSM','f1efe8 24303c 1c2733','1c2029 c99a52',76,2,0],
 ['HUM','f0ae3a 241f1c 1f1d22','f1f3ea 1c1d24',70,3,2],
 ['EAS','2f74c8 fbf6e2 fbf6e2','842a52 f2dabb',72,3,0],
 ['RDG','f6f5ef 2a55a0','efcb3a 1c3a52',74,0,4],
 ['IRB','c01f30 f8f1e4','f1ead6 8c2136',86,0,0],
 ['SKY','82bfdf 1a3458 f7fafc','1b1c2c f4c552',87,1,1],
 ['NGU','cf3128 f0efe6 22252e','1f4fc0 f2f6ff',82,2,0],
 ['BLK','1c2128 eef0ee 1c2128','2c4f4e ece9b8',79,0,1],
 ['OAK','a8322f f5ead2 f2ece0','173042 c4a46c',76,2,0],
 ['SAL','d03a45 efede4 1a2230','0d3044 74c4d2',75,3,0],
 ['WHI','f3f2ea 1f2f57 1f2f57','1a3644 e8c492',81,0,0],
 ['MES','f6f3ea 2f3550','2b2c4a ecbd62',88,2,1],
 ['MBL','2a4fa0 a3243f 1c2c66','f0cb62 22305a',87,1,1]
 ][id];
 let kits=[home,away,'171e2d e6ca87'].map(k=>k.split(' ').map(v=>'#'+v));return {id,name,code,kits,rating,tactic,form,roster:squads[name]}
});
// Shirt numbers 1 to 11 for a formation, by position: 1 keeper, 9 striker, 11 and 7 on the wings, 3 and 2 full backs.
const numberPools={GK:[1],ST:[9,10],LW:[11],RW:[7],LB:[3],RB:[2],AM:[10,8],LM:[11,8],RM:[7,10],DM:[6,8],CM:[8,6,10],CB:[5,4,6]};
function shirtNumbers(list){
 let free=new Set(seq(11,i=>i+1)),out=[];
 for(let role in numberPools)list.forEach((r,i)=>{if(r!==role)return;let no=numberPools[role].find(n=>free.has(n))??[...free].pop();free.delete(no);out[i]=no});
 return out
}
// The name on the shirt, and the numbers of the players on the bench (13 is the spare keeper).
const squadName=(team,no)=>(clubs[team].roster[no]||'').split(' ').pop().toUpperCase();
const bench=team=>Object.keys(clubs[team].roster).map(Number).filter(n=>n>11&&n!==13);
const tactics=['High press','Possession','Counterattack','Low block'];
const roles=(f,n=11)=>shapeSets[n][f].map(a=>a[2]);
function profile(team,i,role,seed=0){
 const rand=rng(team*277+seed*1787+i*5791+574),r=clubs[team].rating-3,front=/ST|LW|RW/.test(role),wing=/W|RM|LM|RB|LB/.test(role),back=/CB|LB|RB/.test(role),mid=/M/.test(role),g=role=='GK';
 let val=b=>clamp(round(r+b+rand()*12-6),32,97);
 return {pace:val(wing?9:front?5:back?-5:g?-17:0),shot:val(front?6:mid?-4:back?-28:-35),power:val(front?6:1),pass:val(mid?7:g?-9:-2),control:val(wing||mid||front?5:g?-19:-8),defence:val(back?8:role=='DM'?5:mid?-10:-37),strength:val(role=='CB'||role=='ST'?6:wing?-6:0),stamina:val(mid?6:0),dive:val(4),handling:val(3),reflex:val(5),jump:val(back||front?5:0),curve:val(wing?7:0),foot:role[0]=='L'||rand()<.18?-1:1};
}
const defaults={home:13,away:15,kit:0,ak:1,venue:0,form:0,opp:0,sform:0,sopp:0,pitch:0,style:0,position:10,weather:0,time:0,difficulty:1,minutes:6,switching:0,aim:1,tracking:0,dist:4.05,height:2.05,fov:89,sens:1.1,invert:0,shoulder:1,volume:.48,quality:1,scale:.86,grass:1,crowd:1,shadows:1,aa:true,dead:.15,keys:{forward:'KeyW',back:'KeyS',left:'KeyA',right:'KeyD',sprint:'ShiftLeft',through:'Space',cross:'KeyQ',skill:'KeyE',close:'KeyX',slide:'KeyC',switch:'Tab',request:'KeyF',shoulder:'KeyV',centre:'KeyR',shoot:'Mouse0',pass:'Mouse2'}};
const read=(key,def)=>{try{return JSON.parse(localStorage.getItem('touchline.4.'+key))??def}catch(e){return def}};
function save(key,val){try{localStorage.setItem('touchline.4.'+key,JSON.stringify(val));return true}catch(e){return false}}
let cfg={...defaults,...read('cfg',{})};
// Close control used to default to Ctrl, but Ctrl+W (holding it while moving forward) closes the browser tab. Move old saves to X once.
if(!cfg.keyFix){if(cfg.keys.close==='ControlLeft'&&!Object.values(cfg.keys).includes('KeyX'))cfg.keys={...cfg.keys,close:'KeyX'};cfg.keyFix=1}
let game=null,mode='menu',career=read('career',null),season=read('season',null),cup=read('cup',null);
const kits=(side)=>clubs[side?cfg.away:cfg.home].kits[side?cfg.ak:cfg.kit];
const $=id=>document.getElementById(id),htmlSafe=s=>String(s).replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));

