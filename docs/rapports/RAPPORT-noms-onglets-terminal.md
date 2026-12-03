# Rapport — le nom des onglets de terminal

> Micro-tâche de développement. Demande du propriétaire : un onglet de terminal ne
> s'appelle plus « Terminal » mais dit **ce qu'il fait** et **où** :
> `<premier mot de la commande> / <nom du projet>` (« npm / pilot »), jamais
> l'inverse.

## 1. Le constat

Un onglet de terminal portait le mot « Terminal » (`label || "Terminal"` dans
`TabsManager._openTerminal`). Ce mot n'apprend rien — l'icône 🖥️ le dit déjà — et
il occupait la seule place qui sert à **reconnaître** l'onglet quand plusieurs
terminaux sont ouverts. Trois terminaux ouverts = trois onglets identiques.

## 2. La décision (une seule fonction pure, testable)

Nouveau module **`src/js/terminal-tab-label.js`** — aucune dépendance DOM, aucun
import Tauri, aucune minuterie. Il rend des chaînes ; il ne peint rien.

| Décision | Fonction | Ce qu'elle garantit |
|---|---|---|
| premier mot de la commande | `firstCommandWord(line)` | `npm install --save` → `npm`. Une ligne vide ne rend **aucun** mot : rien n'est inventé. |
| nom du projet | `projectNameFromPath(path)` | dernier segment, séparateurs Windows et POSIX ; chaîne vide → chaîne vide |
| repli numéroté | `nextTerminalFallbackIndex(indices)` + `terminalTabFullLabel` | « Terminal 1 / pilot », « Terminal 2 / pilot » : le numéro ne se réutilise **pas** après la fermeture d'un onglet au milieu de la série, donc aucun doublon vivant |
| commande terminée | `nextTerminalCommandWord(current, line)` | une ligne vide (Entrée au prompt, commande finie) **ne remplace pas** la commande précédente → l'onglet garde son nom |
| ordre | `terminalTabFullLabel(parts)` | commande **d'abord**, projet **ensuite**, séparateur ` / ` ; sans projet, pas de séparateur orphelin |
| troncature + infobulle | `truncateTerminalLabel(label)` + `terminalTabLabel(parts)` | `{ full, display, title }` : `display` est coupé avec « … » **proprement** (sur une fin de mot quand c'est possible, jamais de « … » après une espace), `title` est **toujours** le nom entier |
| frappe → ligne | `typedLineStep(buffer, data)` | la ligne en cours (retour arrière géré, séquences ANSI retirées, touches de contrôle ignorées) et la ligne **validée** à la touche Entrée, seule à pouvoir renommer l'onglet |
| icône | `terminalTabIcon(tab)` | 🖥️ / ▶ / π décidée **une fois** (le rendu du bouton et la mise à jour du libellé la voient pareil) |

## 3. Le branchement (deux fichiers, aucun autre)

- **`src/js/terminal.js`** : `createTerminal(container, projectPath, runDefault,
  runCommand, onCommandLine)` — 5ᵉ paramètre **optionnel**. Dans `term.onData`,
  avant l'envoi au PTY, `typedLineStep` alimente le tampon et appelle
  `onCommandLine(ligne)` **uniquement** sur une ligne validée. Rien n'est écrit
  dans le terminal, aucun nom d'onglet n'y est décidé (`terminal.js` ne connaît
  pas `tab.name`).
- **`src/js/tabs.js`** :
  - `_openTerminal` fige `tab.terminalProjectName` (le projet **du terminal**,
    lu **une fois** à la création — jamais `window._pilotProjectPath` au moment du
    rendu), `tab.terminalFallbackIndex` et `tab.terminalCommandWord` ; un terminal
    d'agent (`runDefault`, π) garde son libellé et ne reçoit aucun callback ;
  - **écrivain unique** `_refreshTerminalTabLabel(tab)` : `tab.name` = nom
    complet, `.tab-name` = version tronquée, `btn.title` = nom complet ;
  - `_renderTabButton` peint l'icône par `terminalTabIcon` et le libellé par
    `truncateTerminalLabel(tab.name)`, infobulle `btn.title = tab.name` ;
  - `openProjectCommand` (commandes du projet, #29) **garde son nom de commande**
    (« Tests », …) : c'est son comportement documenté ; il fige seulement son
    projet propriétaire.

Ce qui n'a **pas** été touché : la fermeture et la conservation des onglets
(`killTerminal` reste appelé par la fermeture d'onglet et la fermeture de projet,
`shouldCloseTab`, bascules de projet), l'affichage des images, le libellé des
autres modes d'onglet, la palette des commandes du projet.

## 4. Le verrou, et la preuve qu'il mord sur le code d'avant

`src/js/noms-onglets-terminal.test.js` — **12 tests, 64 assertions**, 6 groupes
(format et ordre, repli numéroté, commande terminée, troncature + infobulle,
libellé stable à la frappe, branchement unique). Inscrit au registre des
comportements validés : **entrée n° 38** de
`spec_registre_comportements_valides.md`, garde-fou
`src/js/registre-comportements-valides.test.js` **vert**.

Preuve mesurée **sur les sources de `HEAD`** (avant ce lot), par application des
mêmes ancres que le test — les quatre gardes rougissent :

```
✅ rougit sur le code d'avant : onglet nommé d'après la commande (plus de libellé figé « Terminal ») → libellé figé « Terminal » encore présent
✅ rougit sur le code d'avant : infobulle portant le nom complet → aucune infobulle terminal
✅ rougit sur le code d'avant : recalcul du libellé à un seul endroit → _refreshTerminalTabLabel absent
✅ rougit sur le code d'avant : le terminal transmet la ligne tapée → aucun suivi de la ligne tapée
```

## 5. Résultat réel de la suite

```
npm test
 Test Files  351 passed (351)
      Tests  6231 passed | 7 skipped (6238)
   Duration  ~15 s
```

Aucun test d'une autre mission modifié : `assistant-persona.test.js` (qui épingle
la ligne `const nomAffiche = …` du rendu) reste vert — la troncature des onglets
terminaux passe par une variable dédiée, ajoutée **à côté**, sans réécrire cette
ligne.

## 6. Documentation

- `spec_pilot.md` § Terminal intégré : la règle de nommage, le module unique, le
  verrou.
- `help/overview.md` bloc `<!-- HELP:terminal -->` : explication utilisateur
  (ordre, commande terminée, repli numéroté, infobulle) puis
  `npm run build:handbook` (50 blocs, `help/handbook.md` régénéré).

## 7. Limites assumées

- Le mot affiché est le **premier mot** de la ligne tapée : `cd sous-dossier` donne
  « cd / pilot ». C'est la règle demandée (reconnaître l'onglet), pas une
  description de la commande entière — le nom complet reste dans l'infobulle.
- Une commande lancée par la **palette du projet** (#29) garde le nom que
  l'utilisateur lui a donné : ce comportement est documenté et testé ailleurs.
- Un terminal **sans commande** affiche un repli numéroté : c'est le seul cas où
  le mot « Terminal » subsiste, et il est alors unique par projet.
