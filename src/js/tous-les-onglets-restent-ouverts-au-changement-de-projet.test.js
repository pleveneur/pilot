// tous-les-onglets-restent-ouverts-au-changement-de-projet.test.js — VERROU de
// la décision du propriétaire n° 579 (02/12/2026) : « TOUS les onglets ouverts
// survivent au changement de projet, tels quels ».
//
// Ce que le comportement attendu dit (et que ce fichier tient) :
//  - une BASCULE de projet (sélection d'un autre projet, ouverture d'un autre
//    projet) ne ferme RIEN : un fichier texte/code, un PDF, une image, un CSV,
//    un onglet d'outil (review, coffre, feedback, graphe, historique, kanban)
//    restent à l'écran tels quels — y compris un fichier de l'ancien projet ;
//  - les deux premiers rescapés restent rescapés : l'onglet agent et le terminal
//    (entrée n° 35 du registre, verrou frère
//    `terminaux-restent-ouverts-au-changement-de-projet.test.js`) ;
//  - une FERMETURE de projet (`close_project`) ferme bien ses onglets et tue ses
//    PTY : aucun processus orphelin, aucun onglet fantôme ;
//  - la décision est prise à UN SEUL endroit (`shouldCloseTab` de
//    `src/js/tab-scoping.js`) : aucun test de mode n'est refait dans `sidebar.js` ;
//  - rien n'est persisté ni recréé à cette occasion : les onglets survivent en
//    mémoire (« ça reste à l'écran »), ils ne sont ni sauvegardés ni rouverts.
//
// Le fichier ÉCHOUE sur l'état `e29f650` (où une bascule fermait encore les
// onglets `edit`/`preview`/`pdf`/`image`/`csv`) et passe après.
//
// REGISTRE DES COMPORTEMENTS VALIDÉS — ENTRÉE N° 37
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

import { shouldCloseTab } from "./tab-scoping.js";
import { sliceSource } from "./source-slice.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
// Normalisation des fins de ligne : le runner Windows (core.autocrlf=true)
// produit un worktree CRLF, les ancres multi-lignes doivent rester trouvables.
const read = (p) => readFileSync(resolve(root, p), "utf8").replace(/\r\n/g, "\n");

const SIDEBAR_JS = read("src/js/sidebar.js");
const TABS_JS = read("src/js/tabs.js");
const TAB_SCOPING_JS = read("src/js/tab-scoping.js");

/** Session réaliste AVANT la bascule : le projet A est largement ouvert. */
function sessionOfProjectA() {
  return [
    { mode: "edit", path: "C:/projA/README.md" }, // fichier texte
    { mode: "edit", path: "C:/projA/src/main.rs" }, // fichier de code
    { mode: "preview", path: "C:/projA/README.md" }, // prévisualisation Markdown
    { mode: "pdf", path: "C:/projA/docs/spec.pdf" }, // PDF
    { mode: "image", path: "C:/projA/images/logo.png" }, // image
    { mode: "csv", path: "C:/projA/data/mesures.csv" }, // CSV
    { mode: "review" }, // revue de code
    { mode: "vault" }, // coffre fort
    { mode: "feedback" }, // feedback
    { mode: "code-graph" }, // graphe de connaissances
    { mode: "history" }, // historique de sessions
    { mode: "superagent-kanban" }, // kanban de l'assistant
    { mode: "terminal", terminalId: "term_1" }, // terminal intégré (session vivante)
    { mode: "terminal", projectCommandId: "cmd-1" }, // commande du projet en cours
    { mode: "agent", agentId: "default", projectPath: "C:/projA" }, // chat agent du projet A
    { mode: "superagent" }, // transversal 🧭
    { mode: "settings" }, // transversal ⚙️
  ];
}

const bascule = (t) => shouldCloseTab(t, true); // changement de projet actif
const fermeture = (t) => shouldCloseTab(t, false); // close_project

describe("Décision 579 — tous les onglets ouverts survivent à une bascule de projet", () => {
  it("un onglet de FICHIER (texte, code, aperçu, PDF, image, CSV) de l'ancien projet reste ouvert, tel quel", () => {
    // Le défaut : une bascule fermait tous les onglets liés à un fichier, y
    // compris un PDF, une image ou un CSV du projet que l'on venait de quitter.
    for (const tab of sessionOfProjectA().filter((t) =>
      ["edit", "preview", "pdf", "image", "csv"].includes(t.mode),
    )) {
      expect(bascule(tab), `onglet ${tab.mode} fermé à la bascule`).toBe(false);
    }
  });

  it("un onglet d'OUTIL (review, coffre, feedback, graphe, historique, kanban) reste ouvert lui aussi", () => {
    for (const mode of ["review", "vault", "feedback", "code-graph", "history", "superagent-kanban"]) {
      expect(bascule({ mode }), `onglet ${mode} fermé à la bascule`).toBe(false);
    }
  });

  it("sur une session complète, la bascule ne ferme RIEN du tout (aucun onglet, aucun processus)", () => {
    const closed = sessionOfProjectA().filter(bascule);
    expect(closed).toEqual([]);
  });

  it("les deux premiers rescapés le restent : l'onglet agent et le terminal survivent toujours (entrée n° 35)", () => {
    // Régression interdite : le correctif du terminal ne doit pas être défait.
    expect(bascule({ mode: "terminal", terminalId: "term_1" })).toBe(false);
    expect(bascule({ mode: "terminal", projectCommandId: "cmd-1" })).toBe(false);
    expect(bascule({ mode: "agent", agentId: "default", projectPath: "C:/projA" })).toBe(false);
  });

  it("la FERMETURE du projet ferme encore ses onglets et tue ses PTY (aucun processus orphelin)", () => {
    // La distinction reste nette : bascule ⇒ tout reste ; fermeture ⇒ tout ferme.
    for (const mode of ["edit", "preview", "pdf", "image", "csv", "terminal", "agent"]) {
      expect(fermeture({ mode, path: "C:/projA/x", terminalId: "term_1" })).toBe(true);
    }
    // Les onglets ouverts sans projet restent, eux, à l'écran.
    expect(fermeture({ mode: "superagent" })).toBe(false);
    expect(fermeture({ mode: "settings" })).toBe(false);
  });
});

describe("La décision est prise à UN SEUL endroit, et la bascule ne ferme rien à la main", () => {
  const activate = () =>
    sliceSource(SIDEBAR_JS, "async _activateProject(path) {", "\n  _hideProjectsDropdown() {", 100);
  const openOther = () =>
    sliceSource(SIDEBAR_JS, "async openProjectByPath(folderPath) {", "async openProject(", 100);
  const closeAll = () =>
    sliceSource(
      SIDEBAR_JS,
      "async _closeAllTabs(parked = false, keepAgents = false) {",
      "  async handleDropOnTree(paths, position) {",
      100,
    );

  it("`shouldCloseTab` dit la règle entière : rien ne se ferme à une bascule, tout se ferme à une fermeture", () => {
    const regle = sliceSource(TAB_SCOPING_JS, "export function shouldCloseTab(", "}", 20);
    expect(regle).toContain("if (projectSwitch) return false");
    expect(regle).toContain("GLOBAL_TAB_MODES");
    // Aucun mode n'est cité en dur dans la décision : demain, un onglet d'un
    // type nouveau survivra sans qu'on ait à le déclarer ici.
    expect(regle).not.toMatch(/mode\s*===/);
  });

  it("les DEUX chemins de bascule passent `keepAgents=true` et ne ferment aucun onglet à la main", () => {
    expect(activate()).toMatch(/_closeAllTabs\(true, true\)/);
    expect(openOther()).toMatch(/_closeAllTabs\(false, true\)/);
    // Aucune condition dupliquée, aucune fermeture ciblée dans la bascule.
    for (const body of [activate(), openOther()]) {
      expect(body).not.toMatch(/mode\s*===\s*["'](edit|preview|pdf|image|csv|terminal)["']/);
      expect(body).not.toContain(".closeTab(");
      expect(body).not.toContain(".closeTabByPath(");
    }
  });

  it("`_closeAllTabs` ne ferme que ce que `shouldCloseTab` désigne (aucun second test de mode)", () => {
    const body = closeAll();
    expect(body).toContain("shouldCloseTab(t, keepAgents)");
    expect(body).not.toMatch(/mode\s*===\s*["'](edit|preview|pdf|image|csv|terminal)["']/);
    expect(body).not.toMatch(/PROJECT_SWITCH_SURVIVORS|GLOBAL_TAB_MODES/);
  });

  it("la FERMETURE du projet garde son chemin (keepAgents=false) : ses onglets ferment, ses PTY meurent", () => {
    const close = sliceSource(SIDEBAR_JS, "async closeProject(pathArg) {", "  destroy() {", 100);
    expect(close).toMatch(/_closeAllTabs\(true, false\)/);
  });

  it("aucun onglet n'est recréé ni rechargé par la bascule (ça reste à l'écran, on ne persiste rien de neuf)", () => {
    // Un onglet survit parce qu'il n'est pas fermé — pas parce qu'il est
    // reconstruit : la bascule ne rouvre aucun fichier, et le terminal n'est ni
    // tué ni relancé (`killTerminal` n'est appelé que par la fermeture d'onglet).
    for (const body of [activate(), openOther()]) {
      expect(body).not.toContain("openFile(");
      expect(body).not.toContain("killTerminal(");
      expect(body).not.toContain("createTerminal(");
    }
    const kills = TABS_JS.match(/killTerminal\(tab\.terminalId\)/g) || [];
    expect(kills.length).toBe(2);
  });
});
