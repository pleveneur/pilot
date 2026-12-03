// terminaux-restent-ouverts-au-changement-de-projet.test.js — VERROU du défaut
// signalé par le propriétaire : « quand je change de projet, le terminal
// intégré se ferme tout seul ».
//
// Ce que le comportement attendu dit (et que ce fichier tient) :
//  - un terminal ouvert RESTE ouvert au changement de projet, même session,
//    même dossier de travail, même contenu visible ;
//  - seule la fermeture de SON onglet le ferme (aucun processus orphelin) ;
//  - la décision est prise à UN SEUL endroit (`shouldCloseTab` de
//    `src/js/tab-scoping.js`), jamais recopiée dans la bascule.
//
// Le fichier ÉCHOUE sur le code d'avant le correctif (le terminal figurait
// alors, avec `edit`/`preview`, parmi les onglets fermés à la bascule) et passe
// après. Il est inscrit au registre des comportements validés (entrée n° 35).
//
// REGISTRE DES COMPORTEMENTS VALIDÉS — ENTRÉE N° 35
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

import { shouldCloseTab, PROJECT_SWITCH_SURVIVORS } from "./tab-scoping.js";
import { sliceSource } from "./source-slice.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
// Normalisation des fins de ligne : le runner Windows (core.autocrlf=true)
// produit un worktree CRLF, les ancres multi-lignes doivent rester trouvables.
const read = (p) => readFileSync(resolve(root, p), "utf8").replace(/\r\n/g, "\n");

const SIDEBAR_JS = read("src/js/sidebar.js");
const TABS_JS = read("src/js/tabs.js");
const TAB_SCOPING_JS = read("src/js/tab-scoping.js");

/** Onglets réalistes d'une session de travail, terminal ouvert. */
function workspaceTabs() {
  return [
    { mode: "edit", path: "C:/proj/A/README.md" },
    { mode: "preview", path: "C:/proj/A/README.md" },
    { mode: "terminal", terminalId: "term_1" }, // terminal intégré de l'utilisateur
    { mode: "terminal", projectCommandId: "cmd-1" }, // commande du projet en cours d'exécution
    { mode: "agent", agentId: "default", projectPath: "C:/proj/A" },
    { mode: "superagent" },
  ];
}

describe("Un terminal ouvert ne se ferme pas quand on change de projet", () => {
  it("un terminal ouvert survit au changement de projet (keepAgents=true) — il n'est ni fermé, ni tué, ni recréé", () => {
    const terminal = { mode: "terminal", terminalId: "term_1" };
    // Le défaut : le terminal était fermé à la bascule (`true`), ce qui tuait
    // son PTY et perdait la session de l'utilisateur.
    expect(shouldCloseTab(terminal, true)).toBe(false);

    // Sur une session complète, AUCUN terminal ne figure parmi les onglets fermés.
    const closed = workspaceTabs().filter((t) => shouldCloseTab(t, true));
    expect(closed.filter((t) => t.mode === "terminal")).toEqual([]);
    // ... et, depuis la décision 579 (02/12/2026), une bascule ne ferme PLUS RIEN
    // du tout : les onglets de fichier de l'ancien projet restent eux aussi à
    // l'écran (verrou frère :
    // tous-les-onglets-restent-ouverts-au-changement-de-projet.test.js).
    expect(closed).toEqual([]);
  });

  it("un terminal de commande projet en cours d'exécution survit aussi au changement de projet", () => {
    // Sinon la commande (build, tests, serveur de dev) était tuée par une simple
    // bascule : « aucun terminal n'est fermé, tué ni recréé en silence ».
    expect(shouldCloseTab({ mode: "terminal", projectCommandId: "cmd-1" }, true)).toBe(false);
  });

  it("la décision est prise à UN SEUL endroit : `shouldCloseTab`, aucun second test ailleurs", () => {
    // La liste des onglets qui traversaient une bascule nomme toujours le
    // terminal et l'agent : elle garde la trace des deux qui ont motivé la règle.
    const survivants = sliceSource(
      TAB_SCOPING_JS,
      "export const PROJECT_SWITCH_SURVIVORS = new Set([",
      "]);",
      10,
    );
    expect(survivants).toContain('"terminal"');
    expect(survivants).toContain('"agent"');
    // Décision 579 : la bascule ne ferme plus AUCUN onglet — c'est `shouldCloseTab`
    // qui le dit, et elle seule.
    const regle = sliceSource(TAB_SCOPING_JS, "export function shouldCloseTab(", "}", 20);
    expect(regle).toContain("if (projectSwitch) return false");
    expect(PROJECT_SWITCH_SURVIVORS.has("terminal")).toBe(true);

    // ... et la bascule ne refait pas la décision à la main.
    const activate = sliceSource(
      SIDEBAR_JS,
      "async _activateProject(",
      "\n  _hideProjectsDropdown(",
      100,
    );
    expect(activate).not.toMatch(/mode\s*===\s*["']terminal["']/);
    expect(activate).toContain("_closeAllTabs(");
  });

  it("changer de projet passe bien par la règle qui conserve les terminaux (keepAgents=true)", () => {
    // Les DEUX chemins de changement de projet : la bascule et l'ouverture d'un
    // autre projet depuis la liste / le sélecteur de dossier.
    const activate = sliceSource(
      SIDEBAR_JS,
      "async _activateProject(",
      "\n  _hideProjectsDropdown(",
      100,
    );
    expect(activate).toMatch(/_closeAllTabs\(true, true\)/);

    const openOther = sliceSource(SIDEBAR_JS, "async openProjectByPath(", "async openProject(", 100);
    expect(openOther).toMatch(/_closeAllTabs\(false, true\)/);
  });

  it("fermer réellement le projet ferme encore ses terminaux : aucun processus orphelin", () => {
    // `close_project` garde `keepAgents=false` : là, le terminal est fermé, donc
    // son PTY est tué. Aucune fuite de processus n'est introduite.
    expect(shouldCloseTab({ mode: "terminal", terminalId: "term_1" }, false)).toBe(true);
    const close = sliceSource(SIDEBAR_JS, "async closeProject(", "destroy() {", 100);
    expect(close).toMatch(/_closeAllTabs\(true, false\)/);
  });

  it("le terminal n'est tué QUE par la fermeture de son onglet (deux sites, tous deux dans closeTab*)", () => {
    // Chaque `killTerminal(tab.terminalId)` de tabs.js doit vivre dans une
    // fonction de FERMETURE d'onglet : aucune autre voie ne tue un PTY pendant
    // une bascule de projet.
    const kills = TABS_JS.match(/killTerminal\(tab\.terminalId\)/g) || [];
    expect(kills.length).toBe(2);
    const closeTab = sliceSource(
      TABS_JS,
      "async closeTab(tabId, options = {}) {",
      "  /**\n   * Ferme un onglet par chemin",
      100,
    );
    expect(closeTab).toContain("killTerminal(tab.terminalId)");
    const closeByPath = sliceSource(
      TABS_JS,
      "closeTabByPath(path, options = {}) {",
      "renameFolderTabs(",
      100,
    );
    expect(closeByPath).toContain("killTerminal(tab.terminalId)");

    // Aucun `closeTab` déclenché par la bascule de projet.
    const activate = sliceSource(
      SIDEBAR_JS,
      "async _activateProject(",
      "\n  _hideProjectsDropdown(",
      100,
    );
    expect(activate).not.toContain(".closeTab(");
  });
});
