/**
 * Mode démonstration : décidé à la COMPILATION, jamais à l'exécution.
 * `import.meta.env.DEV` vaut toujours `false` dans un build de production : la constante est alors remplacée par
 * `false` et les données fictives sont éliminées du bundle. Aucune session absente, erreur, URL, cookie ni
 * localStorage ne peut l'activer. En développement local uniquement : VITE_DEMO_MODE=true.
 */
export const DEMO_BUILD: boolean = import.meta.env.DEV && import.meta.env["VITE_DEMO_MODE"] === "true";
