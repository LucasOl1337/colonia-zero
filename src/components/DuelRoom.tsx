import {useState,useEffect,useRef} from 'react';
import {counts,family,ongoing,preset,scenarios,shirts,type Duel,createDuel} from '../engine/duel';
import {type Catalog,modelInfo,MODELS} from '../engine/debate';
import {DuelStage} from '../scene/duelStage';
function Stage({game}:{game:Duel}){
 const ref=useRef<HTMLDivElement>(null),current=useRef(game);current.current=game;
 useEffect(()=>{const host=ref.current!,stage=new DuelStage(host);let frame=0,t0=0;
 function draw(ms:number){const g=current.current,who=g.history.at(-1)?.who??-1;
 if(g.winner===null)t0=ms;const age=(ms-t0)/1000,close=g.winner!==null&&age<3;
 const actors=g.people.slice();if(close&&age<1.2)actors[who]={...actors[who],idea:g.history.at(-1)!.before};
 stage.draw(actors,ms/1000,host.clientWidth*1.5|0,host.clientHeight*1.5|0,who,0,close?who:-1,age-1.2);frame=requestAnimationFrame(draw)}
 frame=requestAnimationFrame(draw);return()=>{cancelAnimationFrame(frame);stage.dispose()};},[]);
 return <div ref={ref} style={{height:'clamp(215px,38vh,395px)',overflow:'hidden',borderRadius:18}}/>;
}
type Props={api:<T>(action:string,body?:object)=>Promise<T>;catalog?:Catalog;onExit:()=>void;classic:()=>void;login:(password:string)=>Promise<void>;refresh:()=>Promise<void>;error:string};
export function DuelRoom({api,catalog,onExit,classic,login,refresh,error}:Props){
 const [scenario,setScenario]=useState(0),[inherit,setInherit]=useState(false),[mutation,setMutation]=useState(10);
 const [models,setModels]=useState([MODELS[0].id,MODELS[5].id]);
 const [room,setRoom]=useState<{roomId:string;game:Duel}>(),[busy,setBusy]=useState(false),[problem,setProblem]=useState('');
 const g=room?.game??createDuel({scenario,models,seed:1,inherit,mutation}),p=preset(scenario),c=counts(g.people);
 async function step(){if(busy)return;setBusy(true);setProblem('');try{
 if(room){const game=await api<Duel>('turn',{roomId:room.roomId,index:g.history.length});setRoom({...room,game})}
 else setRoom(await api('duel',{scenario,seed:Math.floor(Math.random()*2e9)+1,models,inherit,mutation}));
 }catch(e){setProblem((e as Error).message)}finally{setBusy(false)}}
 const avail=catalog?.available??[];
 return <div className="db-screen"><div className="db-panel"><header><button onClick={onExit}>Voltar</button><h2>Duelo de ideias · 1 × 1</h2></header><div className="db-scroll">
 <h3>{p.question}</h3><Stage game={g}/>
 <p><b>Corpo · modelo</b> {Object.entries(c.models).map(([m,n])=>`${m} ${n}`).join(' · ')}</p>
 <p><b>Camiseta · ideia</b> {shirts.map((s,i)=><span style={{display:'inline-block',padding:'3px 8px',background:s.color,color:'white',borderRadius:10,margin:2}} key={s.name}>{s.symbol} {s.name} {c.ideas[i]}</span>)}</p>
 {room?<><strong>{g.status==='escolha'?'Escolhas independentes':g.status==='afinidade'?'Mesma tese inicial. Não houve duelo.':g.status==='duelo'?`Etapa ${Math.min(6,Math.floor(g.history.length/2)+1)} de 6`:g.status==='empate'?'Empate · sem bônus':`${family(g.people[g.winner!].model)} convenceu o outro · ${g.births} nascimentos · população ${g.people.length}`}</strong>
 {g.policy!==null&&<p>{p.ideas[g.policy]} · {g.people.filter(a=>a.share>0).length} atendidos entre os cem. Base: {g.base} × 20%, arredondado ao mais próximo. {g.people.filter(a=>a.mutated).length} mutações.</p>}
 {g.history.slice().reverse().map((s,i)=><p key={i}><b>#{s.who+1} {modelInfo(s.model)?.label} · {shirts[s.idea].name}</b> — {s.fala}</p>)}</>:<>
 <p>Escolhas livres. Só a troca completa de tese dá vitória. Até seis etapas. Duas escolhas iguais não iniciam um duelo. Prévia: duas camisas sem escolha.</p>
 <label>Cenário <select value={scenario} onChange={e=>setScenario(+e.target.value)}>{scenarios.map(([s],i)=><option key={s} value={i}>{s}</option>)}</select></label>
 <p>{p.ideas.join(' · ')}</p>
 {catalog?.locked?<form onSubmit={e=>{e.preventDefault();const input=e.currentTarget.elements.namedItem('password') as HTMLInputElement;void login(input.value);input.value=''}}><input name="password" type="password" placeholder="Código da mesa"/><button>Desbloquear IA</button></form>:<>{models.map((m,i)=><p key={i}>#{i+1} <select value={m} onChange={e=>setModels(models.map((x,j)=>j===i?e.target.value:x))}>{MODELS.map(o=><option key={o.id} value={o.id} disabled={models[1-i]===o.id||!avail.includes(o.id)}>{o.label} {avail.includes(o.id)?'':'· indisponível'}</option>)}</select></p>)}<button onClick={refresh}>Atualizar modelos</button></>}
 <p><label><input type="checkbox" checked={inherit} onChange={e=>setInherit(e.target.checked)}/> Herdar memória e comportamento</label> · Mutação <select value={mutation} onChange={e=>setMutation(+e.target.value)}>{[0,10,25,50,100].map(n=><option value={n} key={n}>{n}%</option>)}</select></p>
 <button onClick={classic}>Abrir mesa clássica</button></>}
 </div>{(problem||error)&&<div role="alert">{problem||error}</div>}<footer>{room&&<button disabled={busy} onClick={()=>{void api('cancel',{roomId:room.roomId}).catch(()=>{});setRoom(undefined)}}>Nova sessão</button>}
 {ongoing(g)&&<button className="db-primary" disabled={busy||!models.every(m=>avail.includes(m))} onClick={step}>{busy?'Aguardando…':room?'Próxima fala':'Iniciar duelo'}</button>}</footer></div></div>
}
