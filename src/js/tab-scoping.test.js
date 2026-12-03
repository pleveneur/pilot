// tab-scoping.test.js — Tests unitaires du scoping des onglets agents par projet
// (T1 : findAgentTab, T2 : shouldCloseTab). Logique pure extraite de tabs.js /
// sidebar.js pour le chantier « Changer de projet ne doit pas fermer les agents ».

import { describe, it, expect } from "vitest";
import { findAgentTab, shouldCloseTab, sameProjectPath, normPath } from "./tab-scoping.js";

const agentTab = (agentId, projectPath) => ({ mode: "agent", agentId, projectPath });
const editTab = (path) => ({ mode: "edit", path });

describe("sameProjectPath / normPath", () => {
  it("normalise les séparateurs Windows vs POSIX", () => {
    expect(normPath("C:\\proj\\a")).toBe("C:/proj/a");
    expect(sameProjectPath("C:\\proj\\a", "C:/proj/a")).toBe(true);
  });
  it("retourne false si un chemin est absent", () => {
    expect(sameProjectPath(null, "C:/proj/a")).toBe(false);
    expect(sameProjectPath("C:/proj/a", undefined)).toBe(false);
  });
});

describe("findAgentTab (T1 — scoping par projet)", () => {
  const tabs = [
    agentTab("default", "C:/projA"),
    agentTab("default", "C:/projB"),
    agentTab("agent-1", "C:/projA"),
    editTab("C:/projA/readme.md"),
  ];

  it("retrouve l'onglet agent du bon projet (même id sur deux projets)", () => {
    expect(findAgentTab(tabs, "default", "C:/projA")).toBe(tabs[0]);
    expect(findAgentTab(tabs, "default", "C:/projB")).toBe(tabs[1]);
  });
  it("retrouve l'onglet agent par (projectPath, agentId) combiné", () => {
    expect(findAgentTab(tabs, "agent-1", "C:/projA")).toBe(tabs[2]);
  });
  it("retourne undefined si l'agent n'existe pas sur ce projet", () => {
    expect(findAgentTab(tabs, "agent-1", "C:/projB")).toBeUndefined();
    expect(findAgentTab(tabs, "default", "C:/projC")).toBeUndefined();
  });
  it("ignore les onglets non-agent", () => {
    expect(findAgentTab(tabs, "default", "C:/projA")).not.toBe(tabs[3]);
  });
  it("tolère les séparateurs Windows dans le projectPath", () => {
    expect(findAgentTab(tabs, "default", "C:\\projA")).toBe(tabs[0]);
  });
  it("gère une liste vide / null", () => {
    expect(findAgentTab([], "default", "C:/projA")).toBeUndefined();
    expect(findAgentTab(null, "default", "C:/projA")).toBeUndefined();
  });
});

describe("shouldCloseTab (T2 — keepAgents)", () => {
  it("ferme les onglets edit/preview/terminal par défaut", () => {
    expect(shouldCloseTab(editTab("a.md"), false)).toBe(true);
    expect(shouldCloseTab({ mode: "preview" }, false)).toBe(true);
    expect(shouldCloseTab({ mode: "terminal" }, false)).toBe(true);
  });
  it("ferme les onglets agents quand keepAgents=false (close_project)", () => {
    expect(shouldCloseTab(agentTab("default", "C:/projA"), false)).toBe(true);
  });
  it("conserve les onglets agents quand keepAgents=true (changement de projet)", () => {
    expect(shouldCloseTab(agentTab("default", "C:/projA"), true)).toBe(false);
  });
  it("conserve les onglets globaux (superagent, dashboard) dans tous les cas", () => {
    expect(shouldCloseTab({ mode: "superagent" }, false)).toBe(false);
    expect(shouldCloseTab({ mode: "superagent" }, true)).toBe(false);
    expect(shouldCloseTab({ mode: "dashboard" }, false)).toBe(false);
    expect(shouldCloseTab({ mode: "dashboard" }, true)).toBe(false);
  });
  it("conserve l'onglet transverse GDS Serveur (gds-admin, L4.1) dans tous les cas", () => {
    expect(shouldCloseTab({ mode: "gds-admin" }, false)).toBe(false);
    expect(shouldCloseTab({ mode: "gds-admin" }, true)).toBe(false);
  });
  it("conserve l'onglet transverse GDS Paramétrage (gds-params, L5.1) dans tous les cas", () => {
    expect(shouldCloseTab({ mode: "gds-params" }, false)).toBe(false);
    expect(shouldCloseTab({ mode: "gds-params" }, true)).toBe(false);
  });
  it("conserve l'onglet des agents multi-rôles (agents, 🎭) dans TOUS les cas", () => {
    // Régression vérifiée : cet onglet n'était protégé par AUCUNE règle. Il était
    // donc fermé à chaque bascule/fermeture de projet, ce qui déclenchait son
    // nettoyage — un arrêt GLOBAL de tous les processus d'agents (agents du projet
    // quitté, du projet ouvert et d'un troisième projet). Il est désormais
    // TRANSVERSE comme 🧭, 📊 et les onglets GDS.
    expect(shouldCloseTab({ mode: "agents" }, false)).toBe(false);
    expect(shouldCloseTab({ mode: "agents" }, true)).toBe(false);
    expect(shouldCloseTab({ mode: "agents", projectPath: "C:/projA" }, false)).toBe(false);
  });
  it("conserve AUSSI les onglets de fichier quand keepAgents=true (décision 579)", () => {
    // Le propriétaire a tranché le 02/12/2026 : TOUS les onglets ouverts survivent
    // à une bascule, y compris un fichier appartenant à l'ancien projet. Seule la
    // FERMETURE du projet (keepAgents=false) ferme ses onglets.
    expect(shouldCloseTab(editTab("a.md"), true)).toBe(false);
    expect(shouldCloseTab({ mode: "pdf", path: "C:/projA/doc.pdf" }, true)).toBe(false);
    expect(shouldCloseTab({ mode: "image", path: "C:/projA/p.png" }, true)).toBe(false);
    expect(shouldCloseTab({ mode: "csv", path: "C:/projA/d.csv" }, true)).toBe(false);
    // ... et les onglets d'outils ouverts dans la session suivent la même règle.
    expect(shouldCloseTab({ mode: "review" }, true)).toBe(false);
    expect(shouldCloseTab({ mode: "vault" }, true)).toBe(false);
    expect(shouldCloseTab({ mode: "feedback" }, true)).toBe(false);
    expect(shouldCloseTab({ mode: "code-graph" }, true)).toBe(false);
    expect(shouldCloseTab({ mode: "superagent-kanban" }, true)).toBe(false);
    expect(shouldCloseTab({ mode: "history" }, true)).toBe(false);
  });
});
