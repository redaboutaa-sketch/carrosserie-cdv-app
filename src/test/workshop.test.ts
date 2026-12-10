import {describe,it,expect} from 'vitest';
import {makeDemo,demoAction,caseStatus} from '@/lib/workshop';
describe('Atelier : règles métier',()=>{
 it('bloque les interventions tant que le devis n’est pas validé',()=>{expect(()=>demoAction(makeDemo(),'task_add','demo-3',{title:'Réparation'},'2026-12-10T10:00:00Z')).toThrow('Validez le devis');});
 it('une pièce manquante bloque la restitution sans SMS',()=>{const d=makeDemo();const c=d.cases.find(c=>c.id==='demo-1')!;expect(caseStatus(c,d.tasks)).toBe('En attente de pièces');expect(d.sms.filter(s=>s.case_id===c.id)).toHaveLength(0);expect(()=>demoAction(d,'return',c.id,{},'2026-12-10T10:00:00Z')).toThrow();});
 it('la dernière intervention rend le véhicule prêt et crée une notification et un seul SMS',()=>{let d=demoAction(makeDemo(),'task_status','t-1-2',{status:'Terminée'},'2026-12-10T10:00:00Z');expect(caseStatus(d.cases.find(c=>c.id==='demo-1')!,d.tasks)).toBe('Prêt à restituer');expect(d.notifications.some(n=>n.title.includes('prêt à restituer')&&n.case_id==='demo-1')).toBe(true);d=demoAction(d,'task_status','t-1-2',{status:'Terminée'},'2026-12-10T10:01:00Z');expect(d.sms.filter(s=>s.case_id==='demo-1'&&s.automatic)).toHaveLength(1);});
 it('un dossier sans interventions ne devient jamais prêt',()=>{const d=makeDemo();d.tasks=[];expect(caseStatus(d.cases[0]!,d.tasks)).toBe('À planifier');});
 it('la restitution est enregistrée après les réparations',()=>{const d=demoAction(makeDemo(),'return','demo-2',{},'2026-12-10T10:00:00Z');expect(caseStatus(d.cases.find(c=>c.id==='demo-2')!,d.tasks)).toBe('Restitué');});
 it('un numéro absent crée une alerte et pas un envoi réussi',()=>{const d=makeDemo();d.cases.find(c=>c.id==='demo-1')!.phone='';const r=demoAction(d,'task_status','t-1-2',{status:'Terminée'},'2026-12-10T10:00:00Z');expect(r.sms.find(s=>s.case_id==='demo-1')?.status).toBe('Numéro manquant');});
});
