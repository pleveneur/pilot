// tab-scoping.js — Logique pure de scoping des onglets agents par projet (T1/T2).
//
// Extraite de tabs.js / sidebar.js pour être testable unitairement (vitest).
// Multi-projets : les onglets agents sont scopés par projet — deux projets
// peuvent avoir chacun leur onglet agent du même id, et un changement de projet
// ne ferme plus les onglets agents (keepAgents).

/** Normalise un chemin (séparateurs \ vs /) pour comparaison. */
export function normPath(p) {
  return p ? String(p).replace(/\\/g, "/") : p;
}

/** Compare deux chemins de projet sans tenir compte des séparateurs. */
export function sameProjectPath(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return normPath(a) === normPath(b);
}

/**
 * T1 : retrouve l'onglet agent existant pour (projectPath, agentId).
 * L'onglet agent est scopé par projet : deux projets peuvent avoir chacun leur
 * onglet agent du même id. Retourne undefined si aucun onglet ne correspond.
 */
export function findAgentTab(tabs, agentId, projectPath) {
  return (tabs || []).find(
    (t) => t.mode === "agent" && t.agentId === agentId && sameProjectPath(t.projectPath, projectPath)
  );
}

// Onglets TRANSVERSES : indépendants du projet actif, jamais fermés lors d'un
// changement/fermeture de projet. `gds-params` (L5.1) rejoint cette liste comme
// `gds-admin` (L4.1).
//
// `agents` (onglet 🎭 des agents multi-rôles) est TRANSVERSE, comme 🧭 et 📊 :
// il pilote des agents de TOUS les projets (registre global, clé
// (projet, agent)). Le fermer pendant une bascule déclenchait son nettoyage —
// un arrêt GLOBAL de tous les processus d'agents — et tuait donc les agents du
// projet quitté, du projet ouvert ET d'un troisième projet (diagnostic du
// 2026-10-21). Règle propriétaire : l'écran ne commande plus le travail, un
// changement/une fermeture de projet ne ferme plus cet onglet.
//
// `settings` (Options) appartient a cette liste depuis le lot B de
// docs/proposition-reglages-en-onglet.md : les Options sont un ONGLET
// transverse, ouvert sans projet, qui survit donc aux bascules et fermetures de
// projet (il ne se ferme que par son propre ✕).
const GLOBAL_TAB_MODES = new Set(["superagent", "dashboard", "gds-admin", "gds-params", "agents", "settings"]);

// Onglets FERMÉS lors d'une BASCULE de projet (changement de projet actif,
// ouverture d'un autre projet) : AUCUN.
//
// Décision du propriétaire n° 579 (02/12/2026) : « TOUS les onglets ouverts
// survivent au changement de projet, tels quels » — fichier texte/code, PDF,
// image, CSV, tableau de bord, graphe, review, coffre, feedback… y compris un
// fichier appartenant à l'ancien projet. Rien ne se ferme, n'est tué ni recréé
// en silence lors d'une bascule : seule une action de l'utilisateur ferme un
// onglet (croix, menu de fermeture).
//
// `PROJECT_SWITCH_SURVIVORS` garde la trace des DEUX qui ont motivé la règle et
// servi de première marche : `agent` (onglets agents scopés par projet) et
// `terminal` (session vivante : PTY, dossier de travail, contenu affiché). Elle
// n'est plus un filtre — un mode d'onglet ajouté demain survit donc sans avoir à
// être déclaré ici.
export const PROJECT_SWITCH_SURVIVORS = new Set(["agent", "terminal"]);

/**
 * T2 : détermine si un onglet doit être fermé lors d'un changement de projet.
 * `projectSwitch=true` (bascule de projet ou ouverture d'un autre projet) :
 * AUCUN onglet n'est fermé (décision 579) — le terminal garde sa session, comme
 * le fichier, le PDF ou l'image de l'ancien projet.
 * `projectSwitch=false` (FERMETURE du projet) : tout est fermé, y compris les
 * terminaux (leur PTY est tué) : aucun processus orphelin, aucun onglet fantôme
 * pointant vers un projet fermé.
 * Les onglets transverses/globaux (superagent, dashboard, gds-admin, gds-params,
 * agents, settings) ne sont jamais fermés ici : ils persistent à travers les
 * bascules et les fermetures de projets (ouverts sans projet).
 */
export function shouldCloseTab(tab, projectSwitch) {
  if (GLOBAL_TAB_MODES.has(tab.mode)) return false;
  // BASCULE : la liste des modes fermés est VIDE par décision (579).
  if (projectSwitch) return false;
  // FERMETURE du projet (close_project).
  return true;
}
