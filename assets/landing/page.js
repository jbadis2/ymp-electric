import {calculate,DEFAULTS} from '../js/tools/pitch/calc.js?v=__BUILD__';
import {calculate as size} from '../js/tools/sizing/calc.js?v=__BUILD__';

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
const ease=t=>.5-.5*Math.cos(2*Math.PI*t);
const video=document.createElement('video');
video.muted=video.loop=video.playsInline=true;video.preload='none';video.disablePictureInPicture=true;video.tabIndex=-1;
video.setAttribute('muted','');video.setAttribute('playsinline','');video.setAttribute('aria-hidden','true');
scene.append(video);
let visible=false;
const readouts={
 layout:()=>num(784)+' '+tr('πλαίσια','modules')+'   ·   '+num(784*.58,2)+' kWp',
 pitch:t=>{const beta=Math.round(15+15*ease(t));return 'β '+beta+'°   ·   Pitch '+num(calculate('flat',{...DEFAULTS.flat,beta}).rowPitch,3)+' m'},
 sizing:t=>{const count=13+Math.round(2*ease(t)),data=size({C3:count*2*.55+.01,C7:.55,C18:14,C19:2,C20:1,C8:49.5,C9:41.5,C13:-.25,C14:-.3,C21:180,C22:850});return num(data.F3,1)+' kWp   ·   DC/AC '+num(data.F22,2)},
 sld:()=>tr('Μονογραμμικό σχέδιο','Single-line diagram')+'   ·   PDF / DXF / SVG'
};
function readout(){
 if(!selected)return;
 const text=readouts[selected]((video.currentTime%6.5)/6.5);
 if(output.value!==text)output.value=text;
}
if(video.requestVideoFrameCallback){const step=()=>{readout();video.requestVideoFrameCallback(step)};video.requestVideoFrameCallback(step)}
else video.ontimeupdate=readout;
function refresh(){
 toggle.textContent=paused?'▶':'Ⅱ';
 toggle.ariaLabel=paused?tr('Αναπαραγωγή','Play'):tr('Παύση','Pause');
 if(selected&&visible&&!paused&&!document.hidden)video.play().catch(()=>{});
 else video.pause();
}
toggle.onclick=()=>{paused=!paused;refresh()};
document.addEventListener('visibilitychange',refresh);
function choose(id){
 if(!products[id])return;
 selected=id;
 for(const btn of document.querySelectorAll('#choices button')){
 const active=btn.id==='pick-'+id;btn.setAttribute('aria-expanded',active);btn.nextElementSibling.hidden=!active;
 }
 const name='demo-'+id+(id==='sld'?'-'+lang:id==='pitch'&&lang==='en'?'-en':'');
 if(video.dataset.name!==name){
 video.dataset.name=name;video.poster=name+'.webp?v=__BUILD__';video.src=name+'.mp4?v=__BUILD__';
 }
 readout();refresh();
}
function language(l){
 lang=l;document.documentElement.lang=l;
 document.title=tr('PlotVolt — Σχεδιασμός φωτοβολταϊκών','PlotVolt — Solar design');
 document.querySelectorAll('[data-en]').forEach(el=>{el.dataset.el??=el.textContent;el.textContent=tr(el.dataset.el,el.dataset.en)});
 document.querySelectorAll('[data-en-alt]').forEach(el=>{el.dataset.elAlt??=el.alt;el.alt=tr(el.dataset.elAlt,el.dataset.enAlt)});
 document.querySelectorAll('.languages button').forEach(btn=>btn.setAttribute('aria-pressed',btn.lang===l));
 $('#choices').innerHTML=Object.entries(products).map(([id,[name,el,en]])=>'<button id="pick-'+id+'" aria-controls="desc-'+id+'">'+name+'</button><p hidden id="desc-'+id+'">'+tr(el,en)+'</p>').join('');
 for(const id of Object.keys(products))$('#pick-'+id).onclick=()=>choose(id);
 if(selected)choose(selected);
}
for(const btn of document.querySelectorAll('.languages button'))btn.onclick=()=>{language(btn.lang);try{localStorage.setItem('ymp:lang',lang)}catch{}};
try{lang=localStorage.getItem('ymp:lang')==='en'?'en':'el'}catch{}
language(lang);choose('layout');
for(const a of document.querySelectorAll('.rail a'))a.onclick=e=>{e.preventDefault();choose(a.hash.slice(1));$('#tools').scrollIntoView()};
new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;refresh()},{rootMargin:'100px'}).observe(scene);
