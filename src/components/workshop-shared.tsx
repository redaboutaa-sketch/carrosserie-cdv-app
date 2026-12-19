import {Car,Check,Clock,Package,Wrench,FileClock,Paintbrush,Hammer,Zap} from 'lucide-react';
import {categorySlug} from '@/lib/planning';
import type {Case,Task} from '@/lib/workshop';
import {caseStatus,progress} from '@/lib/workshop';
export function StatusBadge({status}:{status:string}){const kind=status==='Prêt à restituer'||status==='Terminée'?'success':status==='En attente de pièces'?'warning':status==='Devis à valider'||status==='À faire'||status==='À planifier'?'neutral':status==='Restitué'?'neutral':'active';const Icon=kind==='success'?Check:kind==='warning'?Package:kind==='active'?Wrench:Clock;return <span className={`badge ${kind}`}><Icon size={12}/>{status}</span>;}
export function Plate({value}:{value:string}){return <span className="plate"><span className="plate-country"><span>✦</span>F</span><b>{value}</b></span>;}
export function Progress({vehicle,tasks}:{vehicle:Case;tasks:Task[]}){const p=progress(vehicle,tasks);const status=caseStatus(vehicle,tasks);return <div className="progress-cell"><div className="progress-line"><span>{p.done}<span className="muted"> / {p.total}</span></span><span className="muted">{p.total?Math.round(p.done/p.total*100):0}%</span></div><div className={`progress-track ${status==='En attente de pièces'?'warning':status==='Prêt à restituer'?'success':''}`}><span style={{width:`${p.total?p.done/p.total*100:0}%`}}/></div></div>;}
export const categoryIcons:Record<string,typeof Car>={'Carrosserie':Car,'Pare-brise':FileClock,'Mécanique':Wrench,'Peinture':Paintbrush,'Débosselage':Hammer,'Service rapide':Zap};
export function Category({name}:{name:string}){const Icon=categoryIcons[name]??Car;return <span className={`category cat-${categorySlug(name)}`}><span className="cat-dot"/><Icon size={13}/>{name}</span>;}
export function dateLabel(s:string){return new Date(s+'T12:00:00').toLocaleDateString('fr-FR',{day:'2-digit',month:'short'});}
