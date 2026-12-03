# Rapport — le contrôle de démarrage cherche l'exécutable au bon endroit (tâche 448)

> **Ce qui est corrigé** : `npm run verif:demarrage`, lancé **sans argument**,
> refusait avec « exécutable introuvable → `src-tauri\target\release\pilot.exe` »
> alors que l'exécutable **existait** — ailleurs. Il ne le trouve plus par
> hasard : l'endroit est décidé à **un seul endroit**, dans un **ordre** explicite,
> et le refus nomme **tous** les emplacements essayés.

## 1. Ce que le propriétaire a constaté (fait de référence)

Le 3/12/2026, sur sa machine :

```
npm run verif:demarrage
→ l'exécutable à lancer est introuvable (« G:\IA_PL\pilot\src-tauri\target\release\pilot.exe »)
  alors que l'exécutable 0.6.28 existe
```

et avec `--exe target/release/pilot.exe`, le contrôle **fonctionne** (il a
seulement refusé ensuite, à juste titre, parce que Pilot était déjà ouvert).

Vérification sur le disque au moment de la correction :

```
$ ls target/release/pilot.exe            → présent (52 056 064 o)
$ ls src-tauri/target/release/pilot.exe  → No such file or directory
```

## 2. La cause

Depuis que le dépôt est un **workspace Cargo à la racine** (`Cargo.toml` racine,
membres `src-tauri`, `gds-core`, `gds-server`), `npm run tauri build` dépose
l'exécutable dans **`target/release/` à la racine**. Le lanceur du garde de
démarrage, lui, avait été écrit avant ce déplacement : sa fonction
`exeParDefaut()` composait **un seul chemin en dur**, `src-tauri/target/release/…`,
pour les trois plateformes. Le contrôle ne pouvait donc plus trouver une
application pourtant construite — et son message ne nommait **qu'un** chemin,
ce qui laissait croire que l'exécutable n'existait pas.

Aucune règle de décision du garde n'était en cause (délai de 90 s, sonde de
750 ms, marqueur `data-pilot-pret`, verdict de fraîcheur, tolérance
`ALLOW_NO_STARTUP_PROOF`) : **seul** l'emplacement cherché était faux.

## 3. La correction

### 3.1 Une seule décision : `src/js/garde-demarrage.js`

Le module des décisions pures porte désormais la recherche, et rien d'autre ne
compose de chemin d'exécutable :

| Élément | Rôle |
|---|---|
| `GARDE_DEMARRAGE_EXE_DIRS` = `["target/release", "src-tauri/target/release"]` | L'**ordre** de recherche, décidé une fois pour toutes : racine du workspace d'abord (cas courant), ancien emplacement ensuite (repli) |
| `nomExecutableDemarrage(plateforme)` | Nom de l'exécutable de la plateforme (`pilot.exe` Windows, `bundle/macos/Pilot.app/Contents/MacOS/Pilot` macOS, `pilot` ailleurs) |
| `emplacementsExecutableDemarrage({racine, plateforme})` | Les chemins **essayés, dans l'ordre** — aucune I/O |
| `trouverExecutableDemarrage({racine, plateforme, existe})` | `{ exe, essais }` ; `exe` **vide** quand aucun emplacement ne tient l'exécutable (jamais un chemin inventé). `existe` est **fourni** par l'appelant : le module reste sans I/O |
| `messageExecutableIntrouvable({essais, exe})` | La phrase du refus : « l'exécutable à lancer est introuvable (emplacements essayés : « … » ; « … ») : construisez l'application (« npm run tauri build ») puis relancez » |

### 3.2 Le lanceur ne décide plus rien (`scripts/verifier-demarrage.js`)

- `exeParDefaut()` passe par `trouverExecutableDemarrage` (plus de chemin en dur) ;
- l'étape 3 (l'exécutable doit exister) appelle la **même** recherche et refuse
  par `messageExecutableIntrouvable`, donc en nommant **les deux** emplacements ;
- `--exe <chemin>` garde son sens : le chemin donné est le **seul** essayé, et le
  refus le nomme (comportement inchangé pour les cas de test existants) ;
- l'ordre des étapes ne change pas : l'absence d'exécutable est vérifiée **avant**
  la plateforme, pour nommer la cause actionnable sur tous les OS.

Ce que la correction **ne** touche pas : le délai borné, la sonde, la marque de
fin d'initialisation, le verdict de fraîcheur, la tolérance
`ALLOW_NO_STARTUP_PROOF`, l'écriture de la preuve dans `release-notes/`, et
l'entrée `verif:demarrage` de `package.json` (tenue par
`scripts/garde-demarrage-chaine.test.js`).

## 4. Le verrou — et la preuve qu'il ÉCHOUE sur le code d'avant

Nouveau fichier : `scripts/verifier-demarrage-chemin-exe.test.js` (6 tests).

1. la recherche **trouve** l'exécutable posé à la racine (`target/release`) ;
2. elle le trouve **aussi** à l'ancien emplacement (`src-tauri/target/release`) ;
3. la racine du workspace **l'emporte** quand les deux existent ;
4. sans aucun exécutable, elle ne rend **aucun chemin inventé** (`exe` vide) ;
5. le message d'échec **nomme tous** les emplacements essayés (chacun est
   vérifié), en français, avec le geste attendu (`construisez l'application`,
   `tauri build`) ;
6. le **lanceur** passe par la recherche unique (`trouverExecutableDemarrage(`,
   `messageExecutableIntrouvable(`) et ne compose plus l'ancien chemin en dur.

### 4.1 Preuve d'échec sur le code d'avant correction

Le verrou a été **écrit d'abord**, puis lancé sur le code **non corrigé** :

```
$ npx vitest run scripts/verifier-demarrage-chemin-exe.test.js --reporter=verbose
...
 - failed | la recherche trouve l'exécutable posé à la racine du workspace (target/release)
      TypeError: __vite_ssr_import_4__.nomExecutableDemarrage is not a function
 - failed | la recherche trouve l'exécutable resté à l'ancien emplacement (src-tauri/target/release)
      TypeError: __vite_ssr_import_4__.nomExecutableDemarrage is not a function
 - failed | la racine du workspace l'emporte quand les deux emplacements existent
      TypeError: __vite_ssr_import_4__.nomExecutableDemarrage is not a function
 - failed | sans aucun exécutable, la recherche ne rend AUCUN chemin inventé
      TypeError: __vite_ssr_import_4__.trouverExecutableDemarrage is not a function
 - failed | le message d'échec nomme TOUS les emplacements essayés, en français, et le geste attendu
      TypeError: __vite_ssr_import_4__.trouverExecutableDemarrage is not a function
 - failed | le lanceur passe par la recherche unique, il ne fixe plus un seul chemin en dur
      AssertionError: expected '#!/usr/bin/env node\n// verifier-dema…' to contain 'trouverExecutableDemarrage('
```

**6 tests sur 6 en échec** sur le code d'avant (5 remontées « fonction absente »
et 1 assertion sur le source du lanceur : il ne contenait pas la recherche
unique). Le verrou prouve donc bien un changement réel.

### 4.2 Après correction

```
$ npx vitest run scripts/verifier-demarrage-chemin-exe.test.js \
                 scripts/verifier-demarrage.test.js \
                 scripts/garde-demarrage-chaine.test.js \
                 src/js/garde-demarrage.test.js
PASS (37) FAIL (0)
```

Les quatre suites du garde (dont le verrou de chaîne de publication et
l'ENTRÉE N° 34 du registre des comportements validés) restent vertes : aucun test
existant n'a été modifié, assoupli ni sauté.

## 5. Sur la machine du propriétaire, la recherche trouve (sans rien lancer)

La recherche réelle a été interrogée **sans lancer l'application** (Pilot était
ouvert — le contrôle complet aurait refusé, et il est interdit de contourner ce
refus) :

```
$ node -e '<appel direct à trouverExecutableDemarrage sur G:\IA_PL\pilot>'
essais :
  - G:\IA_PL\pilot\target\release\pilot.exe [trouvé]
  - G:\IA_PL\pilot\src-tauri\target\release\pilot.exe [absent]
exe retenu : G:\IA_PL\pilot\target\release\pilot.exe
message si aucun : l'exécutable à lancer est introuvable (emplacements essayés :
« G:\IA_PL\pilot\target\release\pilot.exe » ;
« G:\IA_PL\pilot\src-tauri\target\release\pilot.exe ») :
construisez l'application (« npm run tauri build ») puis relancez
```

C'est très exactement le chemin qui échouait avant la correction, et il est
maintenant retenu **en premier**.

## 6. Documentation mise à jour

| Fichier | Ce qui change |
|---|---|
| `src/js/garde-demarrage.js` | En-tête + les cinq fonctions/constantes de la recherche (source unique) |
| `scripts/verifier-demarrage.js` | En-tête d'usage (`--exe`) et étape 3 : plus aucun chemin en dur |
| `spec_pilot.md` | Garde de démarrage : l'ordre de recherche, et le refus qui nomme tous les emplacements |
| `AGENTS.md` | Ligne d'arborescence du lanceur (ordre + message), nouvelle ligne du verrou, descripteur de `garde-demarrage.js`, et le commentaire de l'étape « fabriquer la preuve » (`target/release/` à la racine, ancien emplacement en repli) |
| `help/overview.md` (bloc `HELP:dev-mode`) | Comment construire puis vérifier une version avant de la livrer, et ce que dit le message quand l'exécutable manque |
| `help/handbook.md` | **Régénéré** par `npm run build:handbook` (50 blocs, 362 297 octets) — jamais édité à la main |
| `docs/rapports/RAPPORT-garde-demarrage-424.md` | § 3 : l'exécutable est déposé à la racine du workspace |

## 7. Tests réels

```
$ npm test
 Test Files  352 passed (352)
      Tests  6237 passed | 7 skipped (6244)

$ cargo test --workspace
cargo test: 1182 passed, 14 ignored (6 suites, 29.31s)
```

(Aucun test Rust n'est touché par cette correction — elle ne change que du
JavaScript de lanceur, des décisions pures et de la documentation ; la suite
complète de l'espace de travail est lancée quand même, comme anti-régression.)

## 8. Ce qui reste à faire par le propriétaire

Rien d'obligatoire. Le geste complet, quand il voudra fabriquer une version :

```bash
npm run tauri build        # exécutable dans target/release/ (racine)
# fermer Pilot (une seule instance)
npm run verif:demarrage    # sans argument : il trouve maintenant l'exécutable
```

## 9. Commit

Voir le message de commit de cette correction (fichiers : `src/js/garde-demarrage.js`,
`scripts/verifier-demarrage.js`, `scripts/verifier-demarrage-chemin-exe.test.js`,
`spec_pilot.md`, `AGENTS.md`, `help/overview.md`, `help/handbook.md`,
`docs/rapports/RAPPORT-garde-demarrage-424.md`, ce rapport). Ni la version, ni le
changelog `release-notes/v0.6.28.md` (modifié avant cette mission) n'ont été
touchés ; rien n'a été poussé, aucun tag posé.
