import {Car,Calendar,Check,Clock,Package,Wrench,FileClock,Paintbrush,Hammer,Zap,ShieldCheck,AlertTriangle,UserPlus,Pause,Search,Wind,Settings2,Layers,PackageOpen} from 'lucide-react';
import {categorySlug} from '@/lib/planning';
import type {Case,Task,Priority} from '@/lib/workshop';
import {caseStatus,progress,priorityLabels} from '@/lib/workshop';
const badgeKinds:Record<string,[string,typeof Car]>={'Prêt à restituer':['success',Check],'Terminée':['success',Check],'En attente de contrôle qualité':['warning',ShieldCheck],'Validée':['success',ShieldCheck],'En attente de pièces':['warning',Package],'Bloquée':['warning',AlertTriangle],'Bloqué':['warning',AlertTriangle],'Devis à préparer':['neutral',Clock],'Devis en préparation':['neutral',Clock],'En attente d’acceptation':['neutral',Clock],'Devis expiré':['warning',AlertTriangle],'Devis refusé':['warning',AlertTriangle],'Devis à régulariser':['warning',AlertTriangle],'Réception à planifier':['active',Calendar],'Réception planifiée':['active',Calendar],'En attente d’affectation':['warning',UserPlus],'Classé sans suite':['neutral',Clock],'À faire':['neutral',Clock],'À planifier':['neutral',Clock],'Restitué':['neutral',Clock],'À affecter':['neutral',UserPlus],'En pause':['neutral',Pause]};
export function StatusBadge({status}:{status:string}){const [kind,Icon]=badgeKinds[status]??['active',Wrench];return <span className={`badge ${kind}`}><Icon size={12}/>{status}</span>;}
/** Priorité normale : rien à signaler. */
export function PriorityBadge({value}:{value:Priority|undefined}){return !value||value==='normale'?null:<span className={`badge prio-${value}`}>{value!=='basse'&&<Zap size={12}/>}{priorityLabels[value]}</span>;}
export function Plate({value}:{value:string}){return <span className="plate"><span className="plate-country"><span>✦</span>F</span><b>{value}</b></span>;}
export function Progress({vehicle,tasks}:{vehicle:Case;tasks:Task[]}){const p=progress(vehicle,tasks);const status=caseStatus(vehicle,tasks);return <div className="progress-cell"><div className="progress-line"><span>{p.done}<span className="muted"> / {p.total}</span></span><span className="muted">{p.total?Math.round(p.done/p.total*100):0}%</span></div><div className={`progress-track ${status==='En attente de pièces'?'warning':status==='Prêt à restituer'?'success':''}`}><span style={{width:`${p.total?p.done/p.total*100:0}%`}}/></div></div>;}
export const categoryIcons:Record<string,typeof Car>={'Carrosserie':Car,'Pare-brise':FileClock,'Mécanique':Wrench,'Peinture':Paintbrush,'Débosselage':Hammer,'Service rapide':Zap,'Diagnostic':Search,'Démontage':PackageOpen,'Réparation carrosserie':Car,'Remplacement de pièces':Package,'Préparation peinture':Layers,'Remontage':Settings2,'Intervention mécanique':Wrench,'Nettoyage':Wind,'Contrôle qualité':ShieldCheck};
export function Category({name}:{name:string}){const Icon=categoryIcons[name]??Car;return <span className={`category cat-${categorySlug(name)}`}><span className="cat-dot"/><Icon size={13}/>{name}</span>;}
export function dateLabel(s:string){return new Date(s+'T12:00:00').toLocaleDateString('fr-FR',{day:'2-digit',month:'short'});}

/** Les pièces attendues sont arrivées ; le chronomètre reste à l’arrêt jusqu’à la reprise par le technicien. */
export function ReadyBadge({ task }: { task: { ready_at: string | null; status: string } }) {
  return task.ready_at && task.status === "À faire" ? <span className="badge success">Pièces reçues · prête à reprendre</span> : null;
}
