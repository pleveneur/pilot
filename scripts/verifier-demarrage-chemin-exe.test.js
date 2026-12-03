/**
 * VERROU — OÙ LE CONTRÔLE DE DÉMARRAGE CHERCHE L'EXÉCUTABLE (tâche 448).
 *
 * Ce que cette suite protège : `npm run verif:demarrage`, SANS argument, doit
 * trouver l'exécutable réellement construit.
 *
 * Depuis que le dépôt est un workspace Cargo à la RACINE, `npm run tauri build`
 * dépose l'exécutable dans `target/release/` (racine). L'ancien emplacement
 * `src-tauri/target/release/` reste accepté comme repli : un chemin décidé à UN
 * SEUL endroit (l'ordre de `GARDE_DEMARRAGE_EXE_DIRS`, dans
 * `src/js/garde-demarrage.js`), jamais plusieurs chemins éparpillés.
 *
 * Sur le code d'AVANT la correction, ces tests ÉCHOUENT : le module ne portait
 * aucune recherche ordonnée (`trouverExecutableDemarrage` absent) et le lanceur
 * ne connaissait qu'un seul chemin en dur (`src-tauri/target/release`).
 * Preuve d'échec consignée : docs/rapports/RAPPORT-verif-demarrage-chemin-exe.md.
 */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  GARDE_DEMARRAGE_EXE_DIRS,
  emplacementsExecutableDemarrage,
  messageExecutableIntrouvable,
  nomExecutableDemarrage,
  trouverExecutableDemarrage,
} from "../src/js/garde-demarrage.js";

const RACINE = path.resolve(__dirname, "..");
const PLATEFORME = process.platform;

const dossiers = [];
function dossierTemporaire() {
  const d = mkdtempSync(path.join(os.tmpdir(), "chemin-exe-"));
  dossiers.push(d);
  return d;
}

afterEach(() => {
  while (dossiers.length) {
    const d = dossiers.pop();
    try {
      rmSync(d, { recursive: true, force: true });
    } catch {
      /* le nettoyage ne change jamais un verdict */
    }
  }
});

/** Pose un faux exécutable à un emplacement RELATIF à la racine donnée. */
function poserExecutable(racine, relatif) {
  const complet = path.join(racine, ...relatif.split("/"));
  mkdirSync(path.dirname(complet), { recursive: true });
  writeFileSync(complet, "faux exécutable", "utf8");
  return complet;
}

const existeSurDisque = (p) => {
  try {
    readFileSync(p);
    return true;
  } catch {
    return false;
  }
};

/** Nom de l'exécutable de CETTE plateforme (calculé dans le test, pas à l'import). */
const nomExe = () => nomExecutableDemarrage(PLATEFORME);

describe("garde de démarrage — la recherche de l'exécutable construit", () => {
  it("la recherche trouve l'exécutable posé à la racine du workspace (target/release)", () => {
    const racine = dossierTemporaire();
    const attendu = poserExecutable(racine, `target/release/${nomExe()}`);

    const r = trouverExecutableDemarrage({ racine, plateforme: PLATEFORME, existe: existeSurDisque });

    expect(r.exe).toBe(attendu);
    // La racine du workspace est le PREMIER emplacement essayé (cas courant).
    expect(r.essais[0]).toBe(attendu);
  });

  it("la recherche trouve l'exécutable resté à l'ancien emplacement (src-tauri/target/release)", () => {
    const racine = dossierTemporaire();
    const attendu = poserExecutable(racine, `src-tauri/target/release/${nomExe()}`);

    const r = trouverExecutableDemarrage({ racine, plateforme: PLATEFORME, existe: existeSurDisque });

    expect(r.exe).toBe(attendu);
    expect(r.essais).toHaveLength(GARDE_DEMARRAGE_EXE_DIRS.length);
  });

  it("la racine du workspace l'emporte quand les deux emplacements existent", () => {
    const racine = dossierTemporaire();
    const aLaRacine = poserExecutable(racine, `target/release/${nomExe()}`);
    poserExecutable(racine, `src-tauri/target/release/${nomExe()}`);

    const r = trouverExecutableDemarrage({ racine, plateforme: PLATEFORME, existe: existeSurDisque });

    expect(r.exe).toBe(aLaRacine);
  });

  it("sans aucun exécutable, la recherche ne rend AUCUN chemin inventé", () => {
    const racine = dossierTemporaire();

    const r = trouverExecutableDemarrage({ racine, plateforme: PLATEFORME, existe: existeSurDisque });

    expect(r.exe).toBe("");
    expect(r.essais).toHaveLength(GARDE_DEMARRAGE_EXE_DIRS.length);
    expect(r.essais.every((p) => p.startsWith(racine))).toBe(true);
  });

  it("le message d'échec nomme TOUS les emplacements essayés, en français, et le geste attendu", () => {
    const racine = dossierTemporaire();
    const r = trouverExecutableDemarrage({ racine, plateforme: PLATEFORME, existe: existeSurDisque });

    const message = messageExecutableIntrouvable({ essais: r.essais });

    expect(message).toContain("introuvable");
    // Chaque emplacement réellement essayé est nommé : un seul chemin faux fait
    // perdre du temps à qui cherche pourquoi le contrôle ne trouve rien.
    expect(emplacementsExecutableDemarrage({ racine, plateforme: PLATEFORME })).toHaveLength(
      GARDE_DEMARRAGE_EXE_DIRS.length,
    );
    for (const essai of r.essais) {
      expect(message).toContain(essai);
    }
    // Le geste attendu est rappelé.
    expect(message).toContain("construisez l'application");
    expect(message).toContain("tauri build");
  });

  it("le lanceur passe par la recherche unique, il ne fixe plus un seul chemin en dur", () => {
    const source = readFileSync(path.join(RACINE, "scripts", "verifier-demarrage.js"), "utf8").replace(
      /\r\n/g,
      "\n",
    );

    expect(source).toContain("trouverExecutableDemarrage(");
    expect(source).toContain("messageExecutableIntrouvable(");
    // L'ancien chemin en dur (`src-tauri/target/release`) ne doit plus être
    // construit dans le lanceur : l'ordre des emplacements n'existe qu'à un endroit.
    expect(source).not.toContain('"src-tauri", "target", "release"');
  });
});
