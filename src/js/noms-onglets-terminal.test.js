// noms-onglets-terminal.test.js — VERROU du nom des onglets de terminal
// (demande du propriétaire).
//
// CE QUE LE COMPORTEMENT ATTENDU DIT (et que ce fichier tient) :
//  - un onglet de terminal porte le PREMIER MOT DE LA COMMANDE LANCÉE, puis le
//    NOM DU PROJET : « npm / pilot ». Jamais l'inverse (« pilot / npm ») ;
//  - une commande TERMINÉE laisse son nom à l'onglet : on ne revient pas à
//    « Terminal » ;
//  - un terminal SANS aucune commande garde un repli NUMÉROTÉ par projet
//    (« Terminal 1 / pilot », « Terminal 2 / pilot ») : deux terminaux du même
//    projet ne portent jamais le même nom ;
//  - le nom du projet est celui du projet AUQUEL APPARTIENT le terminal, figé à
//    la création — pas celui du projet actif au moment du rendu ;
//  - un nom trop long est TRONQUÉ avec « … » (proprement : pas au milieu d'un
//    mot si c'est évitable) et le nom COMPLET reste lisible dans l'infobulle ;
//  - le libellé ne change qu'à l'ENVOI d'une commande (touche Entrée) : il ne
//    clignote pas à chaque frappe.
//
// La décision est PURE et vit à UN SEUL endroit : `src/js/terminal-tab-label.js`.
// Le seul écrivain de l'étiquette à l'écran est `TabsManager._refreshTerminalTabLabel`.
//
// Le fichier ÉCHOUE sur le code d'avant (l'onglet s'appelait « Terminal », sans
// infobulle, et aucun libellé n'était recalculé après une commande) et passe
// après. Il est inscrit au registre des comportements validés (entrée n° 38).
//
// REGISTRE DES COMPORTEMENTS VALIDÉS — ENTRÉE N° 38
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

import {
  TERMINAL_LABEL_MAX_CHARS,
  projectNameFromPath,
  firstCommandWord,
  nextTerminalFallbackIndex,
  nextTerminalCommandWord,
  terminalTabFullLabel,
  terminalTabLabel,
  truncateTerminalLabel,
  terminalTabIcon,
  typedLineStep,
} from "./terminal-tab-label.js";
import { sliceSource } from "./source-slice.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
// Normalisation des fins de ligne : le runner Windows (core.autocrlf=true)
// produit un worktree CRLF, les ancres multi-lignes doivent rester trouvables.
const read = (p) => readFileSync(resolve(root, p), "utf8").replace(/\r\n/g, "\n");

const LABEL_JS = read("src/js/terminal-tab-label.js");
const TABS_JS = read("src/js/tabs.js");
const TERMINAL_JS = read("src/js/terminal.js");

describe("1. la décision est pure, et séparée de l'affichage", () => {
  it("le libellé est décidé par un module sans DOM, sans Tauri, sans minuterie", () => {
    expect(LABEL_JS).not.toContain("document.");
    expect(LABEL_JS).not.toContain("@tauri-apps");
    expect(LABEL_JS).not.toContain("setTimeout");
    // Aucune décision recopiée ailleurs : `tabs.js` IMPORTE ce module.
    const imports = sliceSource(TABS_JS, 'from "./terminal-tab-label.js";', "\n", 10);
    expect(imports.length).toBeGreaterThan(10);
    for (const nom of [
      "terminalTabLabel",
      "terminalTabIcon",
      "truncateTerminalLabel",
      "projectNameFromPath",
      "nextTerminalFallbackIndex",
      "nextTerminalCommandWord",
    ]) {
      expect(TABS_JS).toContain(nom);
    }
  });
});

describe("2. le format : premier mot de la commande, puis le projet", () => {
  it("« npm install » nomme l'onglet « npm / pilot » : commande d'abord, projet ensuite", () => {
    const mot = firstCommandWord("npm install --save-dev");
    expect(mot).toBe("npm");

    const label = terminalTabLabel({ commandWord: mot, projectName: "pilot" });
    expect(label.full).toBe("npm / pilot");
    expect(label.display).toBe("npm / pilot");
    expect(label.title).toBe("npm / pilot");
    // L'ordre ne s'inverse JAMAIS : la commande est en tête, le projet ensuite.
    expect(label.full.indexOf("npm")).toBe(0);
    expect(label.full.indexOf("pilot")).toBeGreaterThan(label.full.indexOf("npm"));
  });

  it("une ligne vide n'invente aucun nom de commande", () => {
    expect(firstCommandWord("")).toBe("");
    expect(firstCommandWord("   ")).toBe("");
    // Sans mot de commande ni projet, l'onglet reste le repli numéroté.
    expect(terminalTabFullLabel({ projectName: "", fallbackIndex: 1 })).toBe("Terminal 1");
  });

  it("le nom du projet vient du chemin, et ne suit pas le projet actif du rendu", () => {
    expect(projectNameFromPath("G:/IA_PL/pilot")).toBe("pilot");
    expect(projectNameFromPath("C:\\IA_PL\\pilot\\")).toBe("pilot");
    expect(projectNameFromPath("")).toBe("");
    // Le projet est FIGÉ à la création de l'onglet : `_openTerminal` le lit une
    // fois et le range sur l'onglet (aucune relecture de `window._pilotProjectPath`
    // au moment du rendu du bouton).
    const open = sliceSource(
      TABS_JS,
      "  async _openTerminal(label, runDefault = false) {",
      "  /**\n   * Met à jour le libellé",
      200,
    );
    expect(open).toContain('projectNameFromPath(window._pilotProjectPath || "")');
    expect(open).toContain("tab.terminalProjectName = terminalProjectName");
    const render = sliceSource(
      TABS_JS,
      "  _renderTabButton(tab) {",
      "  /**\n   * Configure le drag manuel",
      200,
    );
    expect(render).not.toContain("_pilotProjectPath");
  });
});

describe("3. un terminal sans aucune commande : un repli numéroté, jamais un doublon", () => {
  it("« terminal sans commande » → libellé de repli numéroté, différent pour chaque terminal du projet", () => {
    expect(terminalTabFullLabel({ projectName: "pilot", fallbackIndex: 1 })).toBe("Terminal 1 / pilot");
    expect(terminalTabFullLabel({ projectName: "pilot", fallbackIndex: 2 })).toBe("Terminal 2 / pilot");
    // Deux terminaux du même projet ne portent jamais le même nom…
    expect(terminalTabFullLabel({ projectName: "pilot", fallbackIndex: 1 })).not.toBe(
      terminalTabFullLabel({ projectName: "pilot", fallbackIndex: 2 }),
    );

    // … et le numéro ne se réutilise pas après la fermeture d'un onglet au milieu
    // de la série (sinon deux onglets vivants porteraient « Terminal 2 »).
    expect(nextTerminalFallbackIndex([])).toBe(1);
    expect(nextTerminalFallbackIndex([1])).toBe(2);
    expect(nextTerminalFallbackIndex([1, 2])).toBe(3);
    expect(nextTerminalFallbackIndex([2])).toBe(3);
  });
});

describe("4. une commande terminée laisse son nom à l'onglet", () => {
  it("« commande terminée » → l'onglet garde la dernière commande, jamais « Terminal »", () => {
    // Entrée sur une ligne vide (retour au prompt, commande finie) : rien à
    // remplacer, donc le mot précédent reste.
    expect(nextTerminalCommandWord("npm", "")).toBe("npm");
    expect(nextTerminalCommandWord("npm", "   ")).toBe("npm");
    // Une NOUVELLE commande, elle, reprend l'onglet.
    expect(nextTerminalCommandWord("npm", "cargo test")).toBe("cargo");

    // Le chemin réel : la frappe alimente une ligne, et seule la touche Entrée
    // rend une commande. Après elle, le tampon est vide et n'écrase plus rien.
    const premier = typedLineStep("", "npm run build\r");
    expect(premier.submitted).toBe("npm run build");
    expect(premier.buffer).toBe("");
    const apresFin = typedLineStep(premier.buffer, "\r");
    expect(apresFin.submitted).toBeNull();
    expect(
      terminalTabLabel({ commandWord: nextTerminalCommandWord("npm", ""), projectName: "pilot" }).full,
    ).toBe("npm / pilot");
  });

  it("aucune frappe ne change le libellé : seule la touche Entrée le fait", () => {
    // Frappe partielle : aucune ligne validée, donc aucun renommage.
    const frappe = typedLineStep("", "npm inst");
    expect(frappe.submitted).toBeNull();
    expect(frappe.buffer).toBe("npm inst");
    // Retour arrière : la ligne est corrigée, rien n'est validé.
    const corrige = typedLineStep(frappe.buffer, "x\x7f\r");
    expect(corrige.submitted).toBe("npm inst");
    // Les séquences d'échappement (flèches, couleurs) ne composent pas la ligne.
    expect(typedLineStep("npm", "test\x1b[D").buffer).toBe("npmtest");
  });
});

describe("5. tronqué à l'écran, complet dans l'infobulle", () => {
  it("« texte long » → tronqué à l'écran mais complet pour l'infobulle", () => {
    const label = terminalTabLabel({
      commandWord: "npm",
      projectName: "un projet au nom tres long",
    });
    expect(label.full).toBe("npm / un projet au nom tres long");
    expect(label.display.length).toBeLessThanOrEqual(TERMINAL_LABEL_MAX_CHARS);
    expect(label.display.endsWith("…")).toBe(true);
    // Le texte complet est TOUJOURS celui de l'infobulle.
    expect(label.title).toBe(label.full);
    expect(label.title).toContain("tres long");

    // Coupure PROPRE : le texte affiché (hors « … ») est un début exact du nom,
    // et le caractère suivant dans le nom n'est pas au milieu d'un mot.
    const coupe = label.display.slice(0, -1);
    expect(label.full.startsWith(coupe)).toBe(true);
    expect(label.full[coupe.length]).toBe(" ");

    // Un libellé qui tient n'est pas touché : aucun « … » décoratif.
    expect(truncateTerminalLabel("npm / pilot")).toBe("npm / pilot");
  });
});

describe("6. l'écran lit cette décision, à un seul endroit", () => {
  it("l'onglet affiche le libellé tronqué et porte le nom complet dans son infobulle", () => {
    const render = sliceSource(
      TABS_JS,
      "  _renderTabButton(tab) {",
      "  /**\n   * Configure le drag manuel",
      200,
    );
    // L'icône d'un onglet terminal est celle du module (une seule source).
    expect(render).toContain("terminalTabIcon(tab)");
    expect(render).toContain("truncateTerminalLabel(tab.name)");
    expect(render).toContain("btn.title = tab.name");
  });

  it("le libellé est recalculé quand une commande est lancée, par un seul écrivain", () => {
    const open = sliceSource(
      TABS_JS,
      "  async _openTerminal(label, runDefault = false) {",
      "  /**\n   * Met à jour le libellé",
      200,
    );
    // L'ancien libellé fixe « Terminal » ne revient pas.
    expect(open).not.toContain('label || "Terminal"');
    expect(open).toContain("onCommandLine");
    expect(open).toContain("_refreshTerminalTabLabel(tab)");

    const refresh = sliceSource(
      TABS_JS,
      "  _refreshTerminalTabLabel(tab) {",
      "  /**\n   * Lance une commande projet",
      200,
    );
    expect(refresh).toContain("terminalTabLabel({");
    expect(refresh).toContain("tab.name = label.full");
    expect(refresh).toContain("btn.title = label.title");
    // UN SEUL écrivain du nom complet dans tout `tabs.js`.
    expect((TABS_JS.match(/tab\.name = label\.full/g) || []).length).toBe(1);
  });

  it("le terminal fournit la ligne tapée, sans jamais nommer un onglet lui-même", () => {
    expect(TERMINAL_JS).toContain("typedLineStep(typedBuffer, data)");
    expect(TERMINAL_JS).toContain("onCommandLine(etape.submitted)");
    // L'affichage ne vit pas dans le terminal : aucun nom d'onglet ici.
    expect(TERMINAL_JS).not.toContain("tab.name");
    expect(TERMINAL_JS).not.toContain("title =");
  });

  it("l'icône d'un terminal est décidée une fois : agent π, commande ▶, terminal 🖥️", () => {
    expect(terminalTabIcon({ isAgentTerminal: true })).toBe("π ");
    expect(terminalTabIcon({ projectCommandId: "cmd-1" })).toBe("▶ ");
    expect(terminalTabIcon({})).toBe("🖥️ ");
    expect(TABS_JS.match(/terminalTabIcon\(tab\)/g).length).toBe(2);
  });
});
