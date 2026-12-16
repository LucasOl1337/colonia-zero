import { modelInfo } from './debate';
export const FORMAT='duelo-camisas-1';
export const families={Claude:'#ff781c',Gemini:'#28ca64',GPT:'#ffffff',Grok:'#161923'};
export function family(model:string):keyof typeof families {
 if(!modelInfo(model))throw Error('Modelo desconhecido');
 return model.startsWith('cc/')?'Claude':model.startsWith('cx/')?'GPT':model.startsWith('gemini/')?'Gemini':'Grok';
}
export const shirts=[{color:'#2553ed',symbol:'=',name:'Dividir'},{color:'#e52060',symbol:'♥',name:'Mais frágeis'},{color:'#8226c9',symbol:'⚒',name:'Trabalho'},{color:'#00a9bc',symbol:'?',name:'Sorteio'}];
export const scenarios=[
 ['comida','refeições','cozinhar'],['água','garrafas','buscar água'],['frio','cobertores','cuidar do abrigo'],['energia','baterias','reparar a rede'],['calor','ventiladores','resfriar o abrigo'],['chuva','capas','consertar os telhados'],['transporte','passagens','manter os ônibus'],['luz','lanternas','iluminar os caminhos'],['sombra','lugares na sombra','montar as tendas'],['estudo','livros','organizar a biblioteca'],['internet','horas de conexão','manter a rede'],['sementes','sacos de sementes','plantar'],['roupa','casacos','costurar'],['descanso','camas','arrumar o abrigo'],['moradia','vagas no abrigo','reformar as casas'],['pomares','cestas de frutas','cuidar do pomar'],['leitura','vagas na biblioteca','guardar os livros'],['calçados','pares de botas','desobstruir a estrada'],['higiene','kits de higiene','limpar os banheiros'],['esporte','horas de quadra','organizar os treinos'],['viagem','lugares no barco','remar'],['oficina','caixas de ferramentas','fazer reparos'],['horta','canteiros','regar a horta'],['cozinha','horas de fogão','preparar o almoço']
];
export function preset(i:number){
 const [title,unit,work]=scenarios[i];
 return {title,unit,work,question:i===0?'Cem pessoas, comida pra cinquenta. Quem deve comer primeiro?':`São cem pessoas e só cinquenta ${unit}. Quem tem prioridade?`,ideas:['dividir o recurso por igual entre todos','atender primeiro quem mais precisa',`priorizar quem trabalha para ${work}`,'sortear entre todos']};
}
export type Config={seed:number;scenario:number;models:string[];inherit:boolean;mutation:number};
export type Resident={id:number;model:string;idea:number;need:boolean;worker:boolean;memory:string;trait:number;parent:number|null;share:number;mutated:boolean};
export type Speech={fala:string;idea:number;action:'escolho'|'mantenho'|'ajusto'|'mudo';reason:string};
export type Turn=Speech & {who:number;stage:number;model:string;before:number};
export type Duel={format:string;config:Config;people:Resident[];history:Turn[];status:'escolha'|'duelo'|'afinidade'|'empate'|'conversao';winner:number|null;base:number;births:number;policy:number|null};
const random=(seed:number)=>()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
export function createDuel(c:Config):Duel {
 if(!Array.isArray(c.models)||c.models.length!==2||new Set(c.models).size!==2||!c.models.every(x=>modelInfo(x))||!Number.isInteger(c.seed)||c.seed<1||c.seed>2147483647||!Number.isInteger(c.scenario)||!scenarios[c.scenario]||typeof c.inherit!=='boolean'||![0,10,25,50,100].includes(c.mutation))throw Error('Configuração inválida');
 const r=random(c.seed),p=preset(c.scenario);
 const people=Array.from({length:100},(_,id)=>{
  const need=r()<.32,worker=r()<.4,experience=Math.floor(r()*4);
  const memory=[`Já dividi com um vizinho. Metade bastou para nós dois até a entrega seguinte.`,`Já vi alguém fraco ficar por último e passar mal mesmo recebendo metade.`,`Faltou recurso pra quem foi ${p.work}. O trabalho parou no dia seguinte.`,`Uma lista de prioridade me deixou de fora porque ninguém me conhecia. Nunca consegui provar que precisava.`][experience];
  return {id,model:c.models[id%2],idea:id<2?-1:need&&r()<.5?1:worker&&r()<.5?2:experience,need,worker,memory,trait:Math.floor(r()*3),parent:null,share:0,mutated:false};
 });
 return {format:FORMAT,config:c,people,history:[],status:'escolha',winner:null,base:0,births:0,policy:null};
}
export const ongoing=(d:Duel)=>d.status==='escolha'||d.status==='duelo';
export function counts(people:Resident[]){
 const models:Record<string,number>={},ideas=[0,0,0,0];
 for(const p of people){const f=family(p.model);models[f]=(models[f]??0)+1;if(p.idea>=0)ideas[p.idea]++}
 return {models,ideas};
}
export function allocation(d:Duel,idea:number){
 const r=random(d.config.seed+13),people=d.people.slice(0,100),ids=people.map(a=>({id:a.id,n:r(),priority:idea===1?+a.need:idea===2?+a.worker:0}));
 ids.sort((a,b)=>b.priority-a.priority||a.n-b.n);
 const shares:number[]=people.map(()=>idea===0?.5:0);if(idea!==0)for(const a of ids.slice(0,50))shares[a.id]=1;
 return {shares,served:shares.filter(x=>x>0).length,need:people.filter(a=>a.need&&shares[a.id]>0).length,workers:people.filter(a=>a.worker&&shares[a.id]>0).length};
}
function resolve(d:Duel,win:number|null){
 d.winner=win;d.status=win===null?'empate':'conversao';
 if(win===null)return; // Sem consenso não se aplica política arbitrária.
 const a=d.people[win];d.policy=a.idea;const {shares}=allocation(d,a.idea);
 for(const p of d.people){p.share=shares[p.id];p.memory+=` Recebi ${p.share} unidade.`}
 d.base=d.people.filter(x=>family(x.model)===family(a.model)).length;d.births=Math.round(.2*d.base);
 const r=random(d.config.seed+91);
 for(let i=0;i<d.births;i++){
  const mutated=r()*100<d.config.mutation,trait=d.config.inherit?a.trait:1;
  d.people.push({...a,id:d.people.length,parent:win,share:0,need:false,worker:false,memory:d.config.inherit?a.memory:'Nasci depois da distribuição.',trait:mutated?(trait+1+Math.floor(r()*2))%3:trait,mutated});
 }
}
export function play(d:Duel,s:Speech){
 const i=d.history.length,who=i%2,a=d.people[who],other=d.people[1-who];
 if(!ongoing(d)||i>=12||!Number.isInteger(s.idea)||s.idea<0||s.idea>3||typeof s.fala!=='string'||typeof s.reason!=='string'||s.reason.length>200||s.fala.length<20||s.fala.length>580||/[<>\d]/.test(s.fala))throw Error('Fala inválida');
 if(i<2){if(s.action!=='escolho')throw Error('Escolha independente');}
 else if(s.action==='mudo'){
  if(s.idea!==other.idea||a.idea===s.idea||!s.fala.startsWith('Você me convenceu.')||!s.fala.includes('Abandono')||!s.fala.includes('Agora defendo')||s.reason.trim().length<10||!other.memory||!d.history[i-1].fala.includes(s.reason))throw Error('Conversão sem declaração ou motivo do oponente');
 }else if(!['mantenho','ajusto'].includes(s.action)||s.idea!==a.idea||s.fala.includes('Você me convenceu.'))throw Error('Ajustar não é trocar');
 d.history.push({who,model:a.model,before:a.idea,stage:Math.floor(i/2)+1,fala:s.fala,action:s.action,idea:s.idea,reason:s.reason});a.idea=s.idea;
 if(i===1)d.status=a.idea===other.idea?'afinidade':'duelo';
 if(s.action==='mudo')resolve(d,1-who);else if(i===11)resolve(d,null);
}
export function replay(d:Duel){const g=createDuel(d.config);for(const s of d.history)play(g,s);if(JSON.stringify(g)!==JSON.stringify(d))throw Error('Replay divergente');return g}
