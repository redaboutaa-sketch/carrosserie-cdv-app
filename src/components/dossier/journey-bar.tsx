import { useEffect, useRef } from "react";
import { AlertTriangle, Check, Circle, Minus } from "lucide-react";
import type { CaseTab, Step } from "@/lib/journey";

const words = { fait: "terminé", "en-cours": "en cours", bloque: "bloqué", "a-venir": "à venir", facultatif: "facultatif" } as const;

/** Barre d’avancement : chaque étape mène à son onglet. */
export function JourneyBar({ steps, go }: { steps: Step[]; go: (tab: CaseTab) => void }) {
  const bar = useRef<HTMLOListElement>(null);
  const current = steps.find((s) => s.state === "bloque" || s.state === "en-cours")?.key;
  // Sur téléphone, la barre défile : l’étape en cours est amenée à l’écran.
  useEffect(() => {
    const el = bar.current, item = el?.querySelector<HTMLElement>("[data-current=true]");
    if (el && item && el.scrollWidth > el.clientWidth) el.scrollLeft = item.offsetLeft - el.offsetLeft - (el.clientWidth - item.offsetWidth) / 2;
  }, [current]);
  return (
    <ol ref={bar} className="dos-steps" aria-label="Avancement du dossier">
      {steps.map((s) => (
        <li key={s.key} className={s.state} data-current={s.key === current}>
          <button type="button" onClick={() => go(s.tab)} aria-label={`${s.label}, ${words[s.state]}${s.note ? `, ${s.note}` : ""}`}>
            <span>{s.state === "fait" ? <Check size={14} /> : s.state === "bloque" ? <AlertTriangle size={13} /> : s.state === "facultatif" ? <Minus size={13} /> : <Circle size={s.state === "en-cours" ? 10 : 6} fill="currentColor" />}</span>
            <b>{s.label}</b>
            <small>{s.note}</small>
          </button>
        </li>
      ))}
    </ol>
  );
}
