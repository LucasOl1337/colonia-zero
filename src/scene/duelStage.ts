import * as T from 'three';
import {createIslandDiorama} from './island';
import {createProceduralTextures} from './textures';
import {family,families,shirts,type Resident} from '../engine/duel';
const blue='#153052';
const solid=(color:string)=>new T.MeshStandardMaterial({color,roughness:.66});
function patch(i:number){
 const el=document.createElement('canvas');el.width=el.height=256;const c=el.getContext('2d')!;
 c.fillStyle='#fffbee';c.beginPath();c.arc(128,128,121,0,7);c.fill();c.fillStyle=blue;c.font='bold 165px sans-serif';c.textAlign='center';c.textBaseline='middle';
 if(i===2){c.fillRect(103,68,44,148);c.fillRect(54,52,144,58)}else c.fillText(i<0?'·':shirts[i].symbol,128,132);
 const map=new T.CanvasTexture(el);map.colorSpace=T.SRGBColorSpace;return new T.MeshBasicMaterial({map,transparent:true,alphaTest:.25});
}
export class DuelStage {
 private renderer=new T.WebGLRenderer({antialias:true,alpha:false,preserveDrawingBuffer:false});
 private scene=new T.Scene();private camera=new T.PerspectiveCamera(38,1,.1,230);
 private textures=createProceduralTextures();private island=createIslandDiorama(this.textures);
 private sphere=new T.SphereGeometry(1,32,20);private box=new T.BoxGeometry();
 private patches=[-1,0,1,2,3].map(patch);private cloth=[solid('#656979'),...shirts.map(s=>solid(s.color))];
 private skins=Object.fromEntries(Object.entries(families).map(([key,col])=>[key,solid(col)]));
 private actors:ReturnType<DuelStage['actor']>[]=[];
 private population=new T.Group();private last='';
 constructor(host:HTMLElement){
  host.appendChild(this.renderer.domElement);this.renderer.domElement.style.cssText='display:block;width:100%;height:100%';
  this.scene.background=this.textures.skyTexture;this.scene.add(this.island.group,this.population);this.island.rebuildSpots(1,'debate');this.island.setDetailLevel('media');
  const sun=new T.DirectionalLight('#fff3de',2.35);sun.position.set(5,10,6);const rim=new T.DirectionalLight('#cde9ff',2);rim.position.set(-6,4,-5);
  this.scene.add(sun,rim,new T.HemisphereLight('#fff8eb','#a4c4ef',1.7));
  this.actors=[this.actor(-1.46),this.actor(1.46)];
  for(const [r,h,y,color] of [[.48,.08,.11,'#553331'],[.19,.45,.33,'#854125'],[.81,.12,.61,'#aa542b'],[.8,.06,.7,'#ffca61'],[.72,.03,.75,'#116356']] as const){
   const m=new T.Mesh(new T.CylinderGeometry(r,r,h,48),solid(color));m.position.set(0,y,1);this.scene.add(m)
  }
  for(let i=0;i<5;i++)this.ball(this.scene,solid('#ffad48'),(i%3-1)*.3,.84+Math.floor(i/3)*.12,1,.16,.115,.17);
 }
 private ball(root:T.Object3D,mat:T.Material,x:number,y:number,z:number,sx:number,sy:number,sz:number){const m=new T.Mesh(this.sphere,mat);m.position.set(x,y,z);m.scale.set(sx,sy,sz);root.add(m);return m}
 private actor(x:number){
  const root=new T.Group(),clothes=new T.Group(),head=new T.Group(),eyes=new T.Group();this.scene.add(root);root.add(clothes,head);head.add(eyes);head.position.y=1.85;root.position.set(x,.09,0);
  const iris=solid('#162039'),cream=solid('#fffdf2'),skin=solid('#fff');
  const body=[this.ball(head,skin,0,0,0,.74,.68,.66),this.ball(root,skin,0,.75,0,.532,.63,.46)];
  const fabric:T.Mesh[]=[],arms:T.Group[]=[];
  const profile=[[.52,.25],[.615,.28],[.62,.36],[.605,.79],[.558,1.07],[.47,1.19],[.34,1.26]].map(([r,h])=>new T.Vector2(r,h));
  const torso=new T.Mesh(new T.LatheGeometry(profile,48),this.cloth[0]);torso.scale.z=.88;clothes.add(torso);fabric.push(torso);
  const badge=new T.Mesh(new T.PlaneGeometry(.62,.62),this.patches[0]);badge.position.set(0,.756,.552);clothes.add(badge);
  for(const side of [-1,1]){
   body.push(this.ball(root,skin,.31*side,.14,.144,.252,.148,.318));
   const arm=new T.Group();arm.position.set(side*.49,1.03,0);root.add(arm);arms.push(arm);
   fabric.push(this.ball(arm,this.cloth[0],0,-.12,0,.218,.252,.25));body.push(this.ball(arm,skin,0,-.447,0,.161,.265,.174));
   this.ball(eyes,cream,side*.258,.018,.583,.17,.212,.105);this.ball(eyes,iris,side*.239,.01,.676,.109,.141,.049);this.ball(eyes,cream,side*.237-.03,.06,.72,.035,.04,.018);
   body.push(this.ball(head,skin,side*.695,-.026,0,.135,.168,.14));
  }
  const mouth=this.ball(head,iris,0,-.248,.61,.105,.035,.04);
  const shadow=this.ball(this.scene,new T.MeshBasicMaterial({color:'#142c35',transparent:true,opacity:.32}),x,.105,0,.91,.012,.58);
  return {root,body,fabric,badge,arms,head,eyes,mouth,shadow};
 }
 private crowd(people:Resident[]){
  const key=people.slice(2).map(p=>p.model+p.idea+p.share).join('|');if(key===this.last)return;this.last=key;
  for(const o of this.population.children)(o as T.InstancedMesh).dispose();this.population.clear();
  const small=new T.InstancedMesh(this.box, new T.MeshStandardMaterial(),people.length*3);const m=new T.Matrix4();let n=0;
  for(const p of people.slice(2)){
   const j=p.id-2,r=5+Math.floor(j/30)*1.8,theta=(j%30)*Math.PI/15+.26*Math.floor(j/30),x=r*Math.cos(theta),z=r*Math.sin(theta)-1.6;
   if(z>0&&Math.abs(x)<3)continue;
   const put=(y:number,s:number,col:string)=>{m.makeScale(s,s,s);m.setPosition(x,y,z);small.setMatrixAt(n,m);small.setColorAt(n++,new T.Color(col))};
   put(.23,.28,shirts[p.idea].color);put(.49,.265,families[family(p.model)]);if(p.share)put(.76,.16*p.share,'#ffc500');
  }
  small.count=n;this.population.add(small);
 }
 draw(people:Resident[],time:number,width:number,height:number,active:number,wide=0,close=-1,change=2){
  const renderer=this.renderer;if(renderer.domElement.width!==width||renderer.domElement.height!==height)renderer.setSize(width,height,false);
  this.island.update(time);this.crowd(people);const v=height>width;
  const look=new T.Vector3();const evidence=this.actors.map((a,i)=>{
   const p=people[i],talk=active===i,swap=i===close,phase=time*3.7+i;
   const skin=this.skins[family(p.model)];a.body.forEach(mesh=>mesh.material=skin);
   a.fabric.forEach(mesh=>mesh.material=this.cloth[p.idea+1]);a.badge.material=this.patches[p.idea+1];
   a.root.rotation.y=(i===0?1:-1)*(talk?.23:.37)+.055*Math.sin(phase*.55);a.root.position.y=.09+.028*Math.sin(phase)+(swap?.21*Math.max(0,1-Math.abs(change)*2):0);
   a.arms.forEach((arm,j)=>{arm.rotation.z=(j?1:-1)*(.46+(talk?.47+.32*Math.sin(phase*1.2+j):.07*Math.sin(phase))+ (swap?.42:0))});
   a.head.rotation.z=.06*Math.sin(phase);a.head.rotation.x=(talk?.036:.066)*Math.cos(phase);a.eyes.scale.y=Math.cos(phase*.41)>.994?.08:1;a.mouth.scale.y=talk?.045+.05*Math.abs(Math.sin(12*time)):.022;
   return {family:family(p.model),body:skin.color.getHexString(),idea:p.idea,cloth:this.cloth[p.idea+1].color.getHexString(),badge:this.patches.indexOf(a.badge.material)-1};
  });
  const focus=close<0?0:1,pan=focus?(close?1.46:-1.46):0;
  const distance=(v?14.4:7.6)*(1-(v?.44:.19)*focus)*(1-wide)+(v?77:39)*wide;
  const tilt=.122+.58*wide+.022*Math.sin(time*.64),orbit=.074*Math.sin(time*.49)+wide*.54;
  look.set(pan,1.34*(1-wide)+.12,0);this.camera.fov=38;this.camera.aspect=width/height;this.camera.updateProjectionMatrix();
  this.camera.position.set(pan+distance*Math.sin(orbit),look.y+distance*Math.sin(tilt),distance*Math.cos(tilt)*Math.cos(orbit));this.camera.lookAt(look);
  renderer.render(this.scene,this.camera);if(renderer.getContext().isContextLost())throw Error('WebGL perdido');
  return {canvas:renderer.domElement,evidence,triangles:renderer.info.render.triangles};
 }
 dispose(){this.scene.traverse(o=>{if(o instanceof T.Mesh){o.geometry.dispose();if(o instanceof T.InstancedMesh)o.dispose();if(!Array.isArray(o.material))o.material.dispose()}});this.patches.forEach(m=>{m.map?.dispose();m.dispose()});this.island.dispose();this.textures.dispose();this.renderer.dispose();this.renderer.domElement.remove()}
}
