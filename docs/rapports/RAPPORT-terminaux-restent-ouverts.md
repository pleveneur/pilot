# Rapport — les terminaux ouverts restent ouverts quand on change de projet

> Défaut signalé par le propriétaire : « quand je change de projet, le terminal
> intégré se ferme tout seul. » Correctif du 2026-11-16 (entrée n° 35 du registre
> des comportements validés).

## 1. Le symptôme, tel qu'il a été vu

Un terminal intégré (onglet 🖥️) ouvert dans une session de travail disparaissait
dès qu'on cliquait sur un autre projet dans la barre « Projets en cours », ou
qu'on en ouvrait un depuis la liste des récents / le sélecteur de dossier :

- l'onglet terminal disparaissait de la barre d'onglets ;
- la session shell était **tuée** (le PTY n'était plus seulement fermé, il était
  arrêté : `kill_terminal`), donc le dossier de travail, l'historique des
  commandes et tout ce qui tournait dedans étaient perdus ;
- le même effet touchait une **commande du projet** en cours d'exécution
  (`npm run build`, tests, serveur de développement) : une simple bascule de
  projet tuait le processus en silence.

Attendu (et désormais garanti) : un terminal ouvert **reste ouvert**, inchangé —
même session, même dossier de travail, même contenu visible. Seule la fermeture
de **son** onglet le ferme ; la fermeture du **projet** le ferme aussi (donc
aucun processus orphelin).

## 2. Cause

La bascule de projet appelle un nettoyage d'onglets à un seul endroit
(`sidebar.js`, `_closeAllTabs(parked, keepAgents)`), qui demande la décision à la
fonction pure `shouldCloseTab(tab, keepAgents)` de `src/js/tab-scoping.js` :

```js
// AVANT
export function shouldCloseTab(tab, keepAgents) {
  if (GLOBAL_TAB_MODES.has(tab.mode)) return false;
  if (keepAgents && tab.mode === "agent") return false;
  return true;              // ← un terminal tombe ici : FERMÉ
}
```

Le commentaire de tête annonçait la règle (« seuls les onglets
edit/preview/**terminal** sont fermés ») : la fermeture du terminal à la bascule
était donc **voulue** à l'origine du multi-projets (T2), et l'était restée. Ce
n'était pas une régression accidentelle, mais une décision qui ne correspond pas
au travail réel : un terminal porte une **session vivante**, pas une vue de
fichier. `closeTab` tuant le PTY (`killTerminal`, `src/js/tabs.js`), fermer
l'onglet revenait à tuer la session.

## 3. Correctif — un seul point de décision, aucun second mécanisme

`src/js/tab-scoping.js` (le module qui décide déjà quels onglets traversent une
bascule) reçoit la seule ligne qui manquait :

```js
const PROJECT_SWITCH_SURVIVORS = new Set(["agent", "terminal"]);

export function shouldCloseTab(tab, projectSwitch) {
  if (GLOBAL_TAB_MODES.has(tab.mode)) return false;      // onglets transverses
  if (!projectSwitch) return true;                        // fermeture du PROJET : tout ferme
  return !PROJECT_SWITCH_SURVIVORS.has(tab.mode);         // bascule : agents + terminaux restent
}
```

Conséquences, sans rien ajouter ailleurs :

| Situation | Ce qui se passe | Pourquoi |
|---|---|---|
| Bascule de projet (`_activateProject`) | terminal **conservé**, PTY inchangé | `keepAgents=true` → survivant |
| Ouverture d'un autre projet (`openProjectByPath`) | terminal **conservé** | idem |
| Fermeture du projet (`closeProject`) | terminal **fermé**, PTY tué | `keepAgents=false` → rien n'est conservé |
| Clic sur le ✕ de l'onglet terminal | terminal **fermé**, PTY tué | `closeTab` → `killTerminal` (inchangé) |

- `closeTab` / `killTerminal` (`src/js/tabs.js`) ne sont **pas** modifiés : la
  fermeture réelle garde son comportement (aucun processus orphelin).
- `session-persistence.js` ignore déjà les onglets sans `path` : un terminal
  survit **en mémoire** à la bascule, il n'est ni persisté ni recréé (donc aucun
  doublon, aucune session fantôme au retour sur un projet).
- Aucun autre écran n'est touché : ni le mode Vocal, ni la conversation, ni la
  gestion des projets. Seule cette constante et cette fonction changent, plus les
  commentaires qui décrivaient l'ancienne règle.

## 4. Le verrou (test qui échoue sur le code d'avant)

`src/js/terminaux-restent-ouverts-au-changement-de-projet.test.js` — 6 tests,
entrée n° 35 du registre `spec_registre_comportements_valides.md`. Il vérifie :

1. un terminal ouvert **survit** à la bascule (`shouldCloseTab(terminal, true)`
   vaut `false`) et, sur une session réaliste (edit, preview, deux terminaux,
   agent, assistant), **aucun** terminal ne figure parmi les onglets fermés,
   tandis qu'`edit`/`preview` le sont toujours (aucun débordement) ;
2. un terminal de **commande du projet** en cours d'exécution survit aussi ;
3. la décision est prise **à un seul endroit** : la règle de `tab-scoping.js` nomme
   `"terminal"` et la bascule ne refait pas le test à la main
   (aucun `mode === "terminal"` dans `_activateProject`) ;
4. les **deux** chemins de changement de projet passent bien `keepAgents=true` ;
5. la **fermeture du projet** ferme encore son terminal (`keepAgents=false`,
   `shouldCloseTab(terminal, false) === true`) : pas de fuite de processus ;
6. `killTerminal(tab.terminalId)` n'existe que dans les **deux** fonctions de
   fermeture d'onglet de `tabs.js` (`closeTab`, `closeTabByPath`), et la bascule
   n'appelle aucun `closeTab`.

Preuve de non-régression inverse : sur le `tab-scoping.js` d'avant, 3 des 6 tests
échouent (`expected true to be false`) ; après le correctif, les 6 passent.
Le test lit le source avec normalisation CRLF (`replace(/\r\n/g, "\n")`) et
découpe par `sliceSource` (ancre vérifiée), pour ne pas être vert par
construction sur le runner Windows.

## 5. Résultats réels

```
npx vitest run src/js/terminaux-restent-ouverts-au-changement-de-projet.test.js
  → PASS (6) FAIL (0)

npx vitest run src/js/terminaux-restent-ouverts-au-changement-de-projet.test.js \
  src/js/tab-scoping.test.js src/js/bascule-projet-narrete-aucun-agent.test.js \
  src/js/reglages-lot-a.test.js src/js/source-slice.test.js
  → PASS (61) FAIL (0)

npx vitest run src/js/registre-comportements-valides.test.js
  → PASS (10) FAIL (0)

npm test
  → voir § 5.1 (chiffres de la suite complète, sans test sauté ni adouci)
```

### 5.1 Suite complète

```
npm test
  Test Files  348 passed (348)
       Tests  6198 passed | 7 skipped (6205)
  Duration  16,36 s
```

Les 7 tests sautés sont **antérieurs** à ce correctif (aucun `skip` n'est
introduit par ce lot : le fichier ajouté contient 6 tests, tous exécutés et tous
verts). Aucun test de la suite n'a été adouci, renommé ni retiré.

## 6. Documentation mise à jour

- `spec_multiprojects.md` : la règle T2 est corrigée (le terminal n'est plus dans
  les onglets fermés) + nouvelle ligne « Un terminal ouvert ne se ferme JAMAIS à
  la bascule » (point de décision, verrou, rapport).
- `spec_pilot.md` (bloc `<!-- HELP:commands -->`) : une commande du projet en
  cours d'exécution survit à un changement de projet.
- `help/overview.md` (bloc `<!-- HELP:terminal -->`) : idem pour le terminal
  intégré ; `help/handbook.md` régénéré par `npm run build:handbook`.
- `spec_registre_comportements_valides.md` : entrée n° 35.
- `AGENTS.md` et les deux règles communes ne sont **pas** touchés.

## 7. Ce qui n'est pas fait (et pourquoi)

- **Aucun réglage** n'est ajouté : le comportement attendu est le seul
  raisonnable (un terminal ne se ferme pas parce qu'on regarde un autre projet).
- **Les terminaux ne sont pas persistés** : ce n'était pas le cas avant, et
  restaurer des sessions shell au redémarrage demanderait de décider quoi faire
  d'un processus mort entre deux lancements — sujet distinct, non ouvert ici.
- **Aucune version publiée**, aucun tag, aucun `git push`.
