// Vital-signs page (web/vitals.html + vitals.js, Group 2): every text key exists, no untagged Chinese
// in the HTML, English mode renders no Chinese, and "—" (never a fake number) whenever there is no live reading.
const fs=require('fs'),vm=require('vm'),assert=require('assert'),path=require('path');
const web=path.join(__dirname,'../web');
const CJK=/[　-〿㐀-鿿＀-￯]/;

// ---- 1. vitals.html: every key exists; Chinese only inside data-i18n elements or the language buttons
const dictContext={window:{}};vm.createContext(dictContext);
vm.runInContext(fs.readFileSync(path.join(web,'i18n.js'),'utf8'),dictContext);
const {zh}=dictContext.window.RADAR_I18N;
const html=fs.readFileSync(path.join(web,'vitals.html'),'utf8');
for(const m of html.matchAll(/data-i18n(?:-aria|-title)?="([^"]+)"/g))assert(m[1] in zh,'unknown key in vitals.html: '+m[1]);
const stripped=html.replace(/<!--[\s\S]*?-->/g,'')
  .replace(/(<(\w+)[^>]*\sdata-i18n="[^"]+"[^>]*>)[^<]*(<\/\2>)/g,'$1$3')
  .replace(/\s(aria-label|title)="[^"]*"/g,'')
  .replace(/<button id="lang(Zh|En)"[^>]*>[^<]*<\/button>/g,'')
  .replace(/<div id="bootError"[\s\S]*?<\/div>/,'');
assert.deepStrictEqual(stripped.split('\n').filter(l=>CJK.test(l)),[],'untranslatable Chinese text in vitals.html');
for(const f of ['theme.css','styles.css','vitals.css','data.js','i18n.js','vitals.js'])assert(html.includes(f),'vitals.html must load '+f);
assert(!html.includes('app.js'),'vitals.html must not load app.js (it needs index.html elements)');

// ---- 2. run vitals.js against a fake DOM
class Element{
 constructor(){this.children=[];this.textContent='';this.className='';this.listeners={};this.attrs={};this.style={setProperty(){}};this.hidden=false;this.offsetWidth=150;
  const self=this;this.classList={toggle(c,on){self.classes=self.classes||new Set();on?self.classes.add(c):self.classes.delete(c)}};}
 append(...xs){this.children.push(...xs)}
 replaceChildren(...xs){this.children=xs}
 addEventListener(name,fn){this.listeners[name]=fn}
 setAttribute(n,v){this.attrs[n]=v}
 getAttribute(n){return this.attrs[n]??null}
 getBoundingClientRect(){return {width:700,height:360,left:0}}
 getContext(){return new Proxy({}, {get:(_,p)=>p==='fillText'?(s)=>canvasText.push(String(s)):()=>{},set:()=>true})}
}
const canvasText=[],stored={'radarsense-lang':'en'};
const elements=new Map(),get=id=>{if(!elements.has(id))elements.set(id,new Element());return elements.get(id)};
const root=new Element();root.attrs['data-theme']='light';
const now=()=>Date.now()/1000;
let vitals={status:'streaming',model:'HLK-LD6003',port:'COM8',error:null,updated_at:now(),csv:'vitals_20261129.csv',firmware:'v2.20',
 range_cm:[50,300],device_id:'7c5b07409c78',heart_rate_bpm:72,breath_rate_bpm:15,presence:'present',activity:'resting',distance_cm:51,
 alarm:'ok',signal_db:-35.2,sleep_state:'awake',checksum_errors:0,age_seconds:.4};
let online=true;
const context={console,Date,Math,JSON,Number,Array,Object,String,Error,AbortController,Promise,URLSearchParams,location:{search:''},
 document:{querySelector:get,querySelectorAll:()=>[],createElement:()=>new Element(),documentElement:root,title:''},
 window:{devicePixelRatio:1,RADAR_DEFAULTS:{accent:'#0b6f93'}},localStorage:{getItem:k=>stored[k]??null,setItem(k,v){stored[k]=v},removeItem(k){delete stored[k]}},
 setTimeout:()=>0,clearTimeout(){},setInterval(){},
 fetch:async url=>{if(!online)throw Error('offline');assert.equal(url,'/api/state');return {ok:true,json:async()=>({status:'stale',tracks:[],vitals})};}};
context.window.addEventListener=()=>{};
vm.createContext(context);
for(const f of ['data.js','i18n.js','vitals.js'])vm.runInContext(fs.readFileSync(path.join(web,f),'utf8'),context);
const V=context.window.RADAR_VITALS;
const flush=()=>new Promise(r=>setImmediate(r));
const texts=e=>[e.textContent,...Object.values(e.attrs||{}),...e.children.map(texts)].flat(Infinity).filter(x=>typeof x==='string').join(' ');
const allText=()=>[...elements.values()].map(texts).join(' ')+' '+context.document.title;
const txt=id=>get(id).textContent;
const DETAILS=['#presence','#activity','#distance','#signal','#alarm','#sleep','#lastReading'];
async function refresh(v){if(v!==undefined)vitals=v;await V.poll();await flush();}

(async()=>{
 await flush();await flush();
 // live reading, English
 assert.equal(txt('#hr'),'72');assert.equal(txt('#rr'),'15');
 assert.equal(txt('#connection'),'Online · receiving');assert.equal(get('#connection').className,'link-state is-ok');
 assert.equal(get('#roomStatus').className,'banner is-ok');assert.equal(txt('#bannerTitle'),'Measuring');
 assert.equal(txt('#distance'),'51 cm');assert.equal(txt('#signal'),'-35.2 dB');assert.equal(txt('#presence'),'Present');
 assert.equal(txt('#activity'),'Resting');assert.equal(txt('#range'),'50–300 cm');
 {const en=allText(),i=en.search(CJK);assert(i<0,'Chinese text in English mode: '+JSON.stringify(en.slice(Math.max(0,i-40),i+30)));}
 assert(!canvasText.some(s=>CJK.test(s)),'Chinese canvas text in English mode');
 assert(canvasText.includes('now'),'trend time axis');
 assert.equal(V.history.length,1);

 // streaming but the module has no value yet (0 -> null in the reader): dashes, "settling" banner
 await refresh({...vitals,updated_at:now()+1,heart_rate_bpm:null,breath_rate_bpm:null});
 assert.equal(txt('#hr'),'—');assert.equal(txt('#rr'),'—');assert.equal(txt('#hrAvg'),'');
 assert.equal(get('#roomStatus').className,'banner is-wait');

 // nobody in front: 0 cm / 0 dB from the module are not shown as measurements
 await refresh({...vitals,updated_at:now()+2,presence:'none',activity:'none',distance_cm:0,signal_db:0});
 assert.equal(txt('#distance'),'—');assert.equal(txt('#signal'),'—');assert.equal(txt('#bannerTitle'),'Nobody in front of the radar');

 // breathing alarm from the module: red banner
 await refresh({...vitals,updated_at:now()+3,heart_rate_bpm:70,breath_rate_bpm:30,presence:'present',distance_cm:60,signal_db:-30,alarm:'rr_high'});
 assert.equal(get('#roomStatus').className,'banner is-alert');assert.equal(txt('#bannerTitle'),'Alarm: Breathing too fast');
 assert.equal(get('#alarm').className,'is-crit');

 // stale: the reader nulls HR/RR; amber banner, no numbers
 await refresh({...vitals,status:'stale',heart_rate_bpm:null,breath_rate_bpm:null,age_seconds:8.2});
 assert.equal(txt('#hr'),'—');assert.equal(txt('#connection'),'Data stale');assert.equal(get('#roomStatus').className,'banner is-low');
 for(const id of DETAILS.slice(0,6))assert.equal(txt(id),'—','stale must not show '+id);

 // serial port gone
 await refresh({status:'disconnected',model:'HLK-LD6003',port:'COM8',error:"could not open port 'COM8'",heart_rate_bpm:null,breath_rate_bpm:null});
 assert.equal(txt('#connection'),'Radar offline');assert.equal(get('#roomStatus').className,'banner is-off');
 assert(txt('#diagnostics').includes("could not open port 'COM8'"));

 // vitals not enabled in config.json: no "vitals" key in /api/state
 await refresh(null);
 assert.equal(txt('#bannerTitle'),'The vital-signs radar is not enabled');assert.equal(txt('#hr'),'—');

 // backend not running
 online=false;await refresh();
 assert.equal(txt('#connection'),'Backend unreachable');assert.equal(get('#connection').className,'link-state is-bad');
 for(const id of ['#hr','#rr',...DETAILS])assert.equal(txt(id),'—','offline must show — in '+id);
 assert(!CJK.test(allText()));

 // theme toggle: flips data-theme and uses the same storage key as the main page
 get('#themeToggle').listeners.click();
 assert.equal(root.attrs['data-theme'],'dark');assert.equal(stored['radarsense-theme'],'dark');
 get('#themeToggle').listeners.click();assert.equal(root.attrs['data-theme'],'light');

 // time range switch persists
 get('#range10').listeners.click();assert.equal(stored['radarsense-vitals-range'],'10');assert.equal(get('#range10').attrs['aria-pressed'],'true');

 // language toggle back to Chinese: persisted under the main page's key, banner now Chinese
 get('#langZh').listeners.click();
 assert.equal(stored['radarsense-lang'],'zh');assert.equal(root.lang,'zh-CN');
 assert.equal(txt('#connection'),'后台不可达');assert.equal(get('#range10').textContent,'10 分钟');
 console.log('PASS frontend vitals: keys exist, no untagged Chinese, English renders no Chinese, — when no live reading, all statuses, toggles persist');
})().catch(e=>{console.error(e);process.exitCode=1});
