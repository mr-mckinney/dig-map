// Test only: made-up family data and a pretend GPS. Uses its own storage names, never the family's.
const Q=new URLSearchParams(location.search);window.__P='dmprev-'+(Q.get('n')||'a')+'.';
if(Q.get('fresh'))Object.keys(localStorage).filter(k=>k.startsWith(__P)).forEach(k=>localStorage.removeItem(k));
if(Q.get('demo')){const S=(k,v)=>localStorage.setItem(__P+k,JSON.stringify(v)),t=Date.now(),me={id:'duane',name:'Duane',color:'#81c784',swingIn:40,kinds:[]};
 const la=36.0702,lo=-86.7205,day=new Date(t).toISOString().slice(0,10),trk=(o,n)=>{const f=[];for(let i=0;i<n;i++){const r=Math.floor(i/14),c=r%2?13-i%14:i%14;f.push(la+o+r*.00006,lo+c*.00008)}return f};
 S('me',me);S('tourDone',true);if(!Q.get('news'))S('newLayoutSeen',true);S('place','p1');S('look',Q.get('look')||'journal');
 S('localdata',{people:{duane:me},places:{p1:{name:'Test farm, back field',center:[la,lo],created:t,status:'hunted',notes:'',settings:[]}},
 tracks:{a:{place:'p1',by:'duane',byName:'Duane',color:'#81c784',swingIn:40,day,at:t,flat:trk(0,120)},b:{place:'p1',by:'kyle',byName:'Kyle',color:'#4fc3f7',swingIn:40,day,at:t,flat:trk(.0006,120)}},
 finds:{1:{place:'p1',cat:'Button',metal:'Brass/copper',depth:7,note:'eagle on it',lat:la+.0002,lon:lo+.0004,at:t,by:'duane',byName:'Duane'},2:{place:'p1',cat:'Bullet',metal:'Lead',lat:la+.0007,lon:lo+.0006,at:t,by:'kyle',byName:'Kyle'},3:{past:true,place:'',cat:'Coin',year:2014,lat:la+.0004,lon:lo-.0002,at:t,by:'duane'}},
 notes:{n:{place:'p1',text:'Weird signal here',lat:la+.0009,lon:lo+.0002,at:t,by:'kyle',byName:'Kyle'}}});}
navigator.geolocation.watchPosition=f=>{if(!Q.get('nogps'))setTimeout(()=>f({coords:{latitude:36.0708,longitude:-86.7201,accuracy:9}}),300);return 1};
const go=Q.get('go');if(go)window.addEventListener('load',()=>setTimeout(async()=>{const $=i=>document.getElementById(i),z=ms=>new Promise(r=>setTimeout(r,ms));
 for(const s of go.split(',')){if(s.startsWith('w'))await z(+s.slice(1));else if(s==='card')document.querySelector('.leadcard').click();else if(s.startsWith('lead:')){const l=__t.LEADS.find(x=>x.id===s.slice(5)),m=$('hunt').hidden?__t.rmap:__t.map;m.setView([l.lat,l.lon],12,{animate:false});__t.openLead(l)}else if(s.startsWith('zoom'))($('hunt').hidden?__t.rmap:__t.map).setView([36.0706,-86.7201],+s.slice(4),{animate:false});else if(s.startsWith('v:')){const[,i,v]=s.split(':');$(i).value=v;$(i).dispatchEvent(new Event('input'))}else $(s).click();await z(400)}},2500));
