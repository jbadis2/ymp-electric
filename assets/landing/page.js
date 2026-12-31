import {setLang} from '../js/i18n.js?v=__BUILD__';
import {calculate,DEFAULTS} from '../js/tools/pitch/calc.js?v=__BUILD__';
import {calculate as size} from '../js/tools/sizing/calc.js?v=__BUILD__';
import {renderSection} from '../js/tools/pitch/diagrams.js?v=__BUILD__';
import {createView} from '../js/tools/pitch/view.js?v=__BUILD__';
import {exampleDoc} from '../js/tools/sld/example.js?v=__BUILD__';
import {renderDrawing,exportSVG} from '../js/tools/sld/render.js?v=__BUILD__';
import {drawingBBox} from '../js/tools/sld/geom.js?v=__BUILD__';

const $=s=>document.querySelector(s), scene=$('#scene'), output=$('output'), toggle=$('#toggle');
let lang='el', selected='', paused=matchMedia('(prefers-reduced-motion: reduce)').matches;
const tr=(el,en)=>lang==='el'?el:en;
const num=(v,n=0)=>v.toLocaleString(lang==='el'?'el-GR':'en-GB',{maximumFractionDigits:n,minimumFractionDigits:n});
const products={
 layout:['PV Layout','Όρισε το περίγραμμα, τοποθέτησε τις σειρές και δες το πάρκο σε 3D. Σχεδίασε τις οδεύσεις των καλωδίων και μέτρησε τα μήκη τους.','Draw the boundary, place the rows and view the site in 3D. Plan cable routes and measure their lengths.'],
 pitch:['Pitch Calculator','Άλλαξε την κλίση των πλαισίων και δες πώς μεταβάλλεται η απόσταση των σειρών για το ηλιακό μεσημέρι του χειμερινού ηλιοστασίου.','Change the module tilt and see how row spacing changes for solar noon at the winter solstice.'],
 sizing:['PV Sizing','Συνδύασε πλαίσια και inverters, δες το εύρος πλαισίων ανά string και σύγκρινε τον λόγο DC/AC.','Pair modules with inverters, see the range of modules per string and compare DC/AC ratios.'],
 sld:['SLD Editor','Σύνδεσε τα strings, τον inverter και τις προστασίες στον καμβά. Δες το σχέδιο σε φύλλο με πινακίδα πριν από την εξαγωγή.','Connect strings, the inverter and protection devices on the canvas. Preview the drawing with its title block before export.']
};
let draw,elapsed=0,visible=false,last=0,frame=0,serial=0;
const ease=t=>.5-.5*Math.cos(2*Math.PI*t);
function tick(now){
 frame=0;
 if(!visible||!draw||document.hidden)return;
 if(last&&!paused)elapsed+=Math.min(150,now-last);
 last=now;
 draw((elapsed%6500)/6500);
 if(!paused) frame=requestAnimationFrame(tick);
}
function refresh(){
 cancelAnimationFrame(frame);last=0;
 toggle.textContent=paused?'▶':'Ⅱ';
 toggle.ariaLabel=paused?tr('Αναπαραγωγή','Play'):tr('Παύση','Pause');
 frame=requestAnimationFrame(tick);
}
toggle.onclick=()=>{paused=!paused;refresh()};
document.addEventListener('visibilitychange',refresh);
new ResizeObserver(refresh).observe(scene);
const canvas=document.createElement('canvas'),overlay=document.createElement('div');
overlay.className='pc-over';
let pitchView,park;
function pitch(){
 scene.innerHTML='<div id="tool-pitch"><div class="diagram"></div></div>';
 const box=scene.querySelector('.diagram');
 box.append(canvas,overlay);
 try{pitchView??=createView(canvas,overlay)}catch{pitchView=false}
 let prev='';
 return t=>{
 const beta=Math.round(15+15*ease(t)),input={...DEFAULTS.flat,beta},r=calculate('flat',input);
 const fmt={m:x=>num(x,3)+' m',len:x=>num(x,1)+' m'};
 const key=[beta,box.clientWidth,box.clientHeight,lang].join();
 if(key===prev)return;prev=key;
 if(pitchView)pitchView.show('flat',input,r,fmt,box.clientWidth,box.clientHeight);
 else renderSection(box,'flat',input,r,fmt);
 output.value='β '+beta+'°   ·   Pitch '+fmt.m(r.rowPitch);
 };
}
function sld(){
 const doc=exampleDoc(),[x,y,r,b]=drawingBBox(doc);
 const drawing='<svg id="sld-world" viewBox="'+[x-6,y-6,r-x+12,b-y+12].join(' ')+'">'+renderDrawing(doc,{}).svg+'</svg>';
 const sheet=exportSVG(doc).slice(exportSVG(doc).indexOf('<svg')).replace('<svg ','<svg class="sheet" ').replace(/<style>.*?<\/style>/s,m=>m.replace(/<style>/,'<style>@scope (.sheet) {').replace('</style>','}</style>'));
 let paper;
 return t=>{
 const page=t>.6&&t<.94;
 if(page!==paper){scene.innerHTML=page?sheet:drawing;paper=page}
 scene.firstElementChild.style.transform='scale('+(page?1:1+.42*ease(t/.6))+')';
 output.value=page?'A3   ·   PDF / DXF / SVG':tr('Μονογραμμικό σχέδιο','Single-line diagram');
 };
}
function sizing(){
 let prev=0;
 return t=>{
 const count=13+Math.round(2*ease(t));
 if(count===prev)return;prev=count;
 const data=size({C3:count*2*.55+.01,C7:.55,C18:14,C19:2,C20:1,C8:49.5,C9:41.5,C13:-.25,C14:-.3,C21:180,C22:850});
 const ctx=scene.firstElementChild.getContext('2d');
 ctx.clearRect(0,0,1000,500);ctx.strokeStyle='#9cb9ee';ctx.lineWidth=2;ctx.fillStyle='#edf0e9';ctx.font='24px Commissioner, sans-serif';
 ctx.strokeRect(45,196,110,108);ctx.fillText('14 kW',63,259);
 for(const y of [140,360]){
 ctx.beginPath();ctx.moveTo(155,y<250?220:280);ctx.lineTo(202,y<250?220:280);ctx.lineTo(202,y);ctx.lineTo(246,y);ctx.stroke();
 for(let j=0;j<count;j++){
 const x=246+j*47;ctx.fillStyle='#20477d';ctx.fillRect(x,y-40,42,80);ctx.strokeRect(x,y-40,42,80);
 ctx.fillStyle='#638ac1';for(let k=1;k<4;k++)ctx.fillRect(x,y-40+20*k,42,1);ctx.fillRect(x+21,y-40,1,80)
 }
 ctx.fillStyle='#edf0e9';ctx.fillText('MPPT '+(y<250?1:2)+'   /   '+count+' × 550 Wp',246,y-61);
 }
 output.value=num(data.F3,1)+' kWp   ·   DC/AC '+num(data.F22,2);
 };
}
async function choose(id,force=false){
 if(!products[id]||(!force&&selected===id))return;
 selected=id;const token=++serial;elapsed=0;draw=null;
 for(const btn of document.querySelectorAll('#choices button')){
 const active=btn.id==='pick-'+id;btn.setAttribute('aria-expanded',active);btn.nextElementSibling.hidden=!active;
 }
 scene.replaceChildren();output.value='';
 if(id==='pitch')draw=pitch();
 if(id==='sizing'){scene.innerHTML='<canvas width="1000" height="500" style="object-fit:contain"></canvas>';draw=sizing()}
 if(id==='sld')draw=sld();
 if(id==='layout'){
 const {makePark}=await import('./park.js?v=__BUILD__');
 if(token!==serial)return;
 park??=makePark();scene.append(park.canvas);
 draw=t=>{park.draw(t);output.value=num(park.count)+' '+tr('πλαίσια','modules')+'   ·   '+num(park.count*.58,2)+' kWp'};
 }
 refresh();
}
function language(l){
 lang=l;document.documentElement.lang=l;setLang(l);
 document.title=tr('PlotVolt — Σχεδιασμός φωτοβολταϊκών','PlotVolt — Solar design');
 document.querySelectorAll('[data-en]').forEach(el=>{el.dataset.el??=el.textContent;el.textContent=tr(el.dataset.el,el.dataset.en)});
 document.querySelectorAll('[data-en-alt]').forEach(el=>{el.dataset.elAlt??=el.alt;el.alt=tr(el.dataset.elAlt,el.dataset.enAlt)});
 document.querySelectorAll('.languages button').forEach(btn=>btn.setAttribute('aria-pressed',btn.lang===l));
 $('#choices').innerHTML=Object.entries(products).map(([id,[name,el,en]])=>'<button id="pick-'+id+'" aria-controls="desc-'+id+'">'+name+'</button><p hidden id="desc-'+id+'">'+tr(el,en)+'</p>').join('');
 for(const id of Object.keys(products))$('#pick-'+id).onclick=()=>choose(id);
 if(selected)choose(selected,true);
}
for(const btn of document.querySelectorAll('.languages button'))btn.onclick=()=>{language(btn.lang);try{localStorage.setItem('ymp:lang',lang)}catch{}};
try{lang=localStorage.getItem('ymp:lang')==='en'?'en':'el'}catch{}
language(lang);
for(const a of document.querySelectorAll('.rail a'))a.onclick=e=>{e.preventDefault();choose(a.hash.slice(1));$('#tools').scrollIntoView()};
new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;if(visible&&!selected)choose('layout');refresh()},{rootMargin:'100px'}).observe(scene);
