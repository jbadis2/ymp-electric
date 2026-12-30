import {createTerrain} from '../js/tools/layout/terrain.js?v=__BUILD__';
import {terrainScene} from '../js/tools/layout/terrain-scene.js?v=__BUILD__';
import {terrainRenderer} from '../js/tools/layout/terrain-render.js?v=__BUILD__';

const rect=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
export function design(){
 const tables=[],tilt=20,c=Math.cos(tilt*Math.PI/180);
 for(let i=0;i<7;i++)for(let j=0;j<4;j++){
  const x=5+j*16.64+(j>=2?5:0),y=5+i*7.6;
  const modules=Array.from({length:28},(_,k)=>({key:[i,j,k].join('-'),corners:rect(x+k%14*1.154,y+Math.floor(k/14)*2.298*c,1.134,2.278*c)}));
  tables.push({corners:rect(x,y,16.136,4.576*c),cols:14,modules});
 }
 return {tables,tilt,sites:[rect(0,0,81,60)],roads:[rect(38.5,0,4,60)],equipment:[],objects:[],storage:[],removed:new Set(),latitude:38,azimuth:0};
}
export function makePark(){
 const plan=design(),canvas=document.createElement('canvas');
 const count=plan.tables.reduce((n,t)=>n+t.modules.length,0);
 try{
  const renderer=terrainRenderer(canvas);
  renderer.setScene(terrainScene(createTerrain([-6,-6,87,66],1,1,[0,1,2,3]),plan));
  let last='';
  return {canvas,count,draw(t){
   const w=canvas.clientWidth,h=canvas.clientHeight;
   const key=[w,h,Math.floor(t*80)].join();
   if(key===last||!w||!h)return;last=key;
   renderer.resize(w,h);
   const view={azimuth:.35-.24*Math.cos(t*Math.PI*2),pitch:.62+.12*Math.cos(t*Math.PI*2),zoom:w<600?.68:1,target:[0,0]};
   renderer.draw(renderer.fit(view,.8),.8);
  }};
 }catch{
  const map=document.createElement('canvas');map.width=900;map.height=600;map.style.objectFit='contain';
  const ctx=map.getContext('2d');ctx.translate(85,570);ctx.scale(9,-9);
  return {canvas:map,count,draw(t){
   ctx.fillStyle='#202917';ctx.fillRect(0,0,81,60);ctx.strokeStyle='#c8f03c';ctx.lineWidth=.22;ctx.strokeRect(0,0,81,60);
   ctx.fillStyle='#807b68';ctx.fillRect(38.5,0,4,60);
   for(const [i,table] of plan.tables.entries()){
    ctx.fillStyle=i===Math.floor(t*28)?'#c8f03c':'#315996';
    for(const {corners:[[x,y]]} of table.modules)ctx.fillRect(x,y,1.06,2.05);
   }
  }};
 }
}
