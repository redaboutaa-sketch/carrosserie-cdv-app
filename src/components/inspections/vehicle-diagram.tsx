import { useId } from "react";
import { damageTypes, type Damage } from "@/lib/inspections";
import {
  silhouette,
  toneColors,
  viewLabels,
  viewSize,
  views,
  type BodyType,
  type View,
} from "@/lib/vehicle-silhouettes";

export type Mark = { damage: Damage; number: number; isNew?: boolean };

/** Schéma du véhicule sous cinq angles. Un appui sur une vue place un repère ; un appui sur un repère l’ouvre. */
export function VehicleDiagram({
  body,
  marks,
  selected,
  onPlace,
  onSelect,
}: {
  body: BodyType;
  marks: Mark[];
  selected?: string | null;
  onPlace?: (view: View, x: number, y: number) => void;
  onSelect?: (id: string) => void;
}) {
  const uid = useId().replace(/:/g, "");
  return (
    <div className={`edl-diagram ${onPlace ? "interactive" : ""}`}>
      {(["gauche", "droit", "dessus", "avant", "arriere"] satisfies (typeof views)[number][]).map(
        (view) => {
          const [w, h] = viewSize[view];
          const fill = (tone: string) =>
            tone === "body"
              ? `url(#${uid}${view}b)`
              : tone === "glass"
                ? `url(#${uid}${view}g)`
                : tone === "none"
                  ? "none"
                  : `rgb(${toneColors[tone as keyof typeof toneColors].join(" ")})`;
          return (
            <figure key={view} className={`edl-view ${view}`}>
              <svg
                viewBox={`0 0 ${w} ${h}`}
                role="group"
                aria-label={`${viewLabels[view]}${onPlace ? " : appuyez pour signaler un dommage" : ""}`}
                data-view={view}
                onClick={(e) => {
                  if (!onPlace) return;
                  const box = e.currentTarget.getBoundingClientRect();
                  const at = (v: number) =>
                    Math.round(Math.min(0.99, Math.max(0.01, v)) * 1000) / 1000;
                  onPlace(
                    view,
                    at((e.clientX - box.left) / box.width),
                    at((e.clientY - box.top) / box.height),
                  );
                }}
              >
                <defs>
                  <linearGradient id={`${uid}${view}b`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#ffffff" />
                    <stop offset=".45" stopColor="#e4e9ef" />
                    <stop offset=".62" stopColor="#cfd7e0" />
                    <stop offset="1" stopColor="#aeb9c5" />
                  </linearGradient>
                  <linearGradient id={`${uid}${view}g`} x1="0" y1="0" x2=".35" y2="1">
                    <stop offset="0" stopColor="#7f95ab" />
                    <stop offset=".5" stopColor="#43566b" />
                    <stop offset="1" stopColor="#27333f" />
                  </linearGradient>
                </defs>
                {silhouette(body, view).map((s, i) => (
                  <path
                    key={i}
                    d={s.d}
                    fill={fill(s.tone)}
                    stroke={s.stroke ? "#3b4653" : "none"}
                    strokeWidth={s.stroke}
                    strokeLinejoin="round"
                  />
                ))}
                {marks
                  .filter((m) => m.damage.view === view)
                  .map((m) => (
                    <g
                      key={m.damage.id}
                      className={`edl-mark ${m.isNew ? "new" : ""} ${selected === m.damage.id ? "selected" : ""}`}
                      transform={`translate(${m.damage.x * w} ${m.damage.y * h})`}
                      role={onSelect ? "button" : "img"}
                      tabIndex={onSelect ? 0 : undefined}
                      aria-label={`Repère ${m.number} : ${damageTypes[m.damage.type]}`}
                      onClick={(e) => {
                        if (!onSelect) return;
                        e.stopPropagation();
                        onSelect(m.damage.id);
                      }}
                      onKeyDown={(e) => {
                        if (onSelect && (e.key === "Enter" || e.key === " ")) {
                          e.preventDefault();
                          onSelect(m.damage.id);
                        }
                      }}
                    >
                      <circle r="10" />
                      <text textAnchor="middle" dominantBaseline="central">
                        {m.number}
                      </text>
                    </g>
                  ))}
              </svg>
              <figcaption>{viewLabels[view]}</figcaption>
            </figure>
          );
        },
      )}
    </div>
  );
}
