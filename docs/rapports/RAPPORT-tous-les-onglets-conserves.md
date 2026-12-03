# Rapport — tous les onglets ouverts survivent au changement de projet

**Décision du propriétaire n° 579 (02/12/2026)** : « tous les onglets ouverts
survivent à un changement de projet, tels quels ». Ce lot étend le correctif
précédent (terminal, commit `e29f650`, entrée n° 35 du registre) à **tous** les
types d'onglets.

## 1. Ce qui change pour l'utilisateur

Avant : changer de projet (cliquer sur un autre projet de la barre, ou en ouvrir
un autre) **fermait** tous les onglets liés à un fichier du projet quitté —
`edit`, `preview`, `pdf`, `image`, `csv`. Les deux seuls rescapés étaient
l'onglet agent et le terminal.

Après : **rien ne se ferme**. Un fichier texte ou de code, un PDF, une image, un
CSV, un onglet d'outil (review, coffre, feedback, graphe, historique, kanban)
restent à l'écran, avec leur contenu, pendant et après la bascule — y compris
quand le fichier appartient à l'ancien projet.

Ce qui **ne change pas** (et ne doit pas changer) :

- un onglet n'est fermé que par **son** ✕ ou par le menu de fermeture ;
- **fermer un projet** (`close_project`, bouton ✕ de la barre des projets)
  ferme ses onglets et tue ses PTY : aucun processus orphelin, aucun onglet
  fantôme ;
- l'onglet agent d'un projet reste **scopé** par projet (même règle qu'avant) ;
- le terminal garde sa session (PTY, dossier de travail, contenu affiché) ;
- rien n'est **persisté** pour autant : les onglets survivent en mémoire
  (« ça reste à l'écran »), ils ne sont ni sauvegardés ni rouverts au
  redémarrage. Aucune restauration inter-sessions n'a été ajoutée.

## 2. Le code : un seul point de décision, aucune règle dupliquée

`shouldCloseTab(tab, projectSwitch)` — `src/js/tab-scoping.js` — reste **le seul
endroit** où la question « cet onglet doit-il être fermé ? » est tranchée :

```js
export function shouldCloseTab(tab, projectSwitch) {
  if (GLOBAL_TAB_MODES.has(tab.mode)) return false;   // onglets transverses
  if (projectSwitch) return false;                    // bascule : rien ne ferme (579)
  return true;                                        // fermeture du projet
}
```

- `projectSwitch=true` = **bascule** (changement de projet actif, ouverture d'un
  autre projet) → `false` pour tout mode. Aucun mode n'est cité en dur : un type
  d'onglet ajouté demain survivra sans avoir à être déclaré (c'était le défaut de
  la liste de rescapés : il aurait fallu l'y inscrire).
- `projectSwitch=false` = **fermeture du projet** → `true` (sauf transverses).
- `PROJECT_SWITCH_SURVIVORS` (`agent`, `terminal`) est **conservée et exportée** :
  elle garde la trace des deux onglets qui ont motivé la règle et sert de témoin
  au verrou du terminal. Elle n'est plus un filtre.
- Les trois appelants sont inchangés : `_activateProject` →
  `_closeAllTabs(true, true)`, `openProjectByPath` → `_closeAllTabs(false, true)`,
  `closeProject` → `_closeAllTabs(true, false)`. `_closeAllTabs` filtre toujours
  avec `shouldCloseTab(t, keepAgents)` et **aucun** test de mode n'y a été
  ajouté.

Les commentaires qui annonçaient « seuls les onglets liés à un fichier sont
fermés » (`sidebar.js` : `_activateProject`, `openProjectByPath`,
`_closeAllTabs`) ont été corrigés — un commentaire faux est un piège pour la
prochaine session.

## 3. Verrou

Nouveau verrou frère, nommé explicitement :
`src/js/tous-les-onglets-restent-ouverts-au-changement-de-projet.test.js`
(entrée **n° 37** du registre des comportements validés).

Il tient cinq choses :

1. un onglet de **fichier** (texte, code, aperçu, PDF, image, CSV) de l'ancien
   projet reste ouvert à la bascule ;
2. un onglet d'**outil** (review, coffre, feedback, graphe, historique, kanban)
   aussi ;
3. sur une session complète réaliste (17 onglets), **la bascule ne ferme rien** :
   `filter(shouldCloseTab(t, true))` doit valoir `[]` ;
4. les deux premiers rescapés le restent (agent, terminal — non-régression de
   l'entrée n° 35) ;
5. la **fermeture** du projet ferme bien ses onglets et ses PTY : la distinction
   bascule / fermeture est explicite, et les deux chemins de bascule ne
   contiennent ni `closeTab(`, ni `closeTabByPath(`, ni `killTerminal(`, ni
   `openFile(` (rien n'est fermé, tué ni recréé à la main).

**Preuve d'échec sur le code d'avant** : le verrou a été rejoué contre
`git show e29f650:src/js/tab-scoping.js` → **3 tests en échec**
(« la bascule ne ferme RIEN du tout » : 12 onglets fermés au lieu de 0 ;
« shouldCloseTab dit la règle entière » : `if (projectSwitch) return false`
absent ; ainsi que les cas PDF/image/CSV). Avec le code livré : **10/10 vert**.

Verrous existants adaptés à la nouvelle décision (même force, aucun test
supprimé) :

- `src/js/terminaux-restent-ouverts-au-changement-de-projet.test.js` : l'attente
  « la bascule ferme encore `edit` + `preview` » devient « elle ne ferme plus
  rien » (c'est exactement la décision 579) ; l'ancre de la liste des rescapés
  reste exigée, la décision est désormais vérifiée sur sa ligne réelle.
- `src/js/tab-scoping.test.js` : le cas « ferme toujours les onglets `edit` même
  avec `keepAgents=true` » devient « conserve aussi les onglets de fichier
  (décision 579) », avec les cas PDF / image / CSV / outils.

## 4. Documentation

- `spec_multiprojects.md` : règle T2 réécrite (bascule ⇒ rien ne se ferme ;
  fermeture du projet ⇒ ses onglets ferment, PTY tués ; `PROJECT_SWITCH_SURVIVORS`
  n'est plus un filtre) + la ligne « au basculement » ne dit plus qu'on ferme les
  onglets. Bloc `<!-- HELP:multiprojets -->` mis à jour.
- `spec_pilot.md` : « fermeture auto au changement de projet » → « aucun onglet
  n'est fermé lors d'un changement de projet ».
- `help/overview.md` (bloc `<!-- HELP:terminal -->`) : le terminal ne se ferme
  pas à la bascule « comme tous les onglets ouverts ».
- `help/handbook.md` régénéré (`npm run build:handbook`, 50 blocs).
- `spec_registre_comportements_valides.md` : entrée n° 37 ajoutée, garde-fou vert.

## 5. Résultats réels des tests

```
npm test
 Test Files  350 passed (350)
      Tests  6218 passed | 7 skipped (6225)
```

Les 7 tests sautés sont antérieurs à ce lot (aucun test de ce lot n'est
`skip`, `todo` ou affaibli). Aucun changement Rust : `src-tauri` n'est pas
touché, aucune commande ni aucun évènement n'est modifié.

## 6. Ce qui n'a pas été fait (volontairement)

- **Aucune persistance** des onglets ouverts au redémarrage (hors périmètre).
- Aucune modification de l'**affichage des images** (mission parallèle) : le
  verrou n° 36 (`image-taille-reelle.test.js`) est resté vert, sans y toucher.
- Aucune version bumpée, aucun tag, aucun push.
- `AGENTS.md` et les deux règles communes ne sont pas modifiés.
