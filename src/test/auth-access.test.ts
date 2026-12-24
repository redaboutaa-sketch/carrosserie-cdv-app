import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isPublicPath, reasonFor, safeNext } from "@/lib/auth/access";
import { DEMO_BUILD } from "@/lib/demo";
import { routeTree } from "@/routeTree.gen";
import { createRouter } from "@tanstack/react-router";
import { QueryClient } from "@tanstack/react-query";

const src = path.resolve(__dirname, "..");
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const file = path.join(dir, name);
    return statSync(file).isDirectory() ? files(file) : /\.tsx?$/.test(name) ? [file] : [];
  });
}
const code = files(src)
  .filter((f) => !/[\\/](test|integrations|generated)[\\/]/.test(f))
  .map((f) => ({ file: path.relative(src, f), text: readFileSync(f, "utf8") }));

describe("accès privé", () => {
  it("toute route est protégée, sauf la connexion et ses étapes techniques", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    const open = Object.keys(router.routesByPath).filter(isPublicPath).sort();
    expect(open).toEqual(["/auth/callback", "/connexion", "/reset-password"]);
    for (const p of ["/", "/clients", "/inconnue", "/connexion/x", "/connexionx", "/auth"]) expect(isPublicPath(p)).toBe(false);
    expect(isPublicPath("/connexion/")).toBe(true);
  });

  it("refuse les redirections ouvertes", () => {
    for (const v of ["//mal.example", "/\\mal.example", "https://mal.example", "javascript:alert(1)", "/\t/mal.example", "/..//mal.example", "/connexion?suite=/", "/auth/callback", "", null, 3])
      expect(safeNext(v), String(v)).toBe("/");
    expect(safeNext("/devis?page=2")).toBe("/devis?page=2");
  });

  it("une panne ou un compte non autorisé mène à la connexion avec un motif", () => {
    expect(reasonFor("unavailable")).toBe("indisponible");
    expect(reasonFor("forbidden")).toBe("refuse");
    expect(reasonFor("anonymous")).toBeUndefined();
  });

  it("le mode démonstration est inactif par défaut et n’est lu nulle part ailleurs", () => {
    expect(DEMO_BUILD).toBe(false);
    expect(code.filter((f) => f.text.includes("VITE_DEMO_MODE")).map((f) => f.file)).toEqual([path.join("lib", "demo.ts")]);
  });

  it("chaque fonction serveur métier exige un collaborateur autorisé", () => {
    for (const { file, text } of code) {
      const count = text.match(/= createServerFn\(/g)?.length ?? 0;
      if (!count || file === path.join("lib", "auth", "access.functions.ts")) continue;
      expect(text.match(/\.middleware\(\[requireStaff\]\)/g)?.length, file).toBe(count);
    }
  });

  it("aucun écran n’utilise l’inscription publique, l’OAuth Lovable ni la session localStorage", () => {
    for (const { file, text } of code) {
      expect(text, file).not.toMatch(/auth\.signUp\(|from ["']@\/integrations\/(lovable|supabase\/client["'])|@lovable\.dev\/cloud-auth/);
    }
  });
});
