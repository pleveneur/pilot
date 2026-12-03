# Rapport — publication de Pilot v0.6.28

> **Statut : PUBLIÉE.** Version `0.6.28`, étiquette `v0.6.28`, `main` poussé sur
> `origin`. Contrôles : tests front **verts**, tests Rust **verts**, application
> **fabriquée** et **démarrage prouvé** (preuve `release-notes/demarrage-v0.6.28.json`,
> `"ok": true`).
>
> Date : 2026-12-03 · Rédacteur : publieur de Pilot.
> Ce rapport remplace la version précédente, qui décrivait une publication
> **suspendue** (le contrôle de démarrage avait échoué deux fois, § 5).

---

## 1. Ce que contient la version

Quatre correctifs visibles, plus le correctif de la garde de démarrage :

| Commit | Ce que l'utilisateur voit |
|---|---|
| `e29f650` | Un terminal ouvert **reste ouvert** quand on change de projet ; une commande en cours n'est plus interrompue. |
| `b736b3a` | Une image s'affiche **à sa taille réelle**, réduite juste assez pour tenir dans l'onglet, jamais agrandie. |
| `44f7dce` | **Aucun onglet n'est fermé** par un changement de projet (fichiers, aperçus, PDF, images, tableaux, outils). Fermer un projet garde son effet. |
| `1d492a7` | L'onglet du terminal affiche **« npm / pilot »** au lieu de « Terminal » répété, nom complet au survol. |
| `75a3b9a` | Le contrôle de démarrage cherche l'exécutable **au bon endroit** (racine du workspace, puis ancien emplacement). |

Le détail utilisateur, en français et sans jargon, est dans
`release-notes/v0.6.28.md` (81 lignes, aucune balise HTML — vérifié).

---

## 2. Version retenue et cohérence des quatre fichiers

| Fichier | Valeur relevée |
|---|---|
| `package.json` | `"version": "0.6.28"` |
| `src-tauri/tauri.conf.json` | `"version": "0.6.28"` |
| `src-tauri/Cargo.toml` (`[package] name = "pilot"`) | `version = "0.6.28"` |
| `Cargo.lock` — **racine**, paquet `pilot` (ligne 3409) | `version = "0.6.28"` |

**Piège `Cargo.lock`** : `grep -c 'version = "0.6.28"' Cargo.lock` → **1 seule
occurrence**, celle du paquet `pilot` (`name = "pilot"` juste au-dessus). Aucune
dépendance n'a été verrouillée par erreur.

Règle du projet respectée : correctifs → dernier chiffre ; on part de `v0.6.27`,
on ne recule pas.

---

## 3. Contrôles — résultats RÉELS de la reprise

Tous relancés sur l'état **exact** qui a été étiqueté (donc après `75a3b9a`, dont
le nouveau test `scripts/verifier-demarrage-chemin-exe.test.js`).

### 3.1 Tests front (Vitest) — **VERT**

```
npm test
 Test Files  352 passed (352)
      Tests  6237 passed | 7 skipped (6244)
   Duration  18.88s
```

Aucun échec. Les 7 tests sautés le sont déjà avant cette mission (cas de liens
symboliques que le système refuse de créer) : aucun test n'a été assoupli,
sauté ni réécrit. Un message `Erreur session agent: TypeError …` apparaît dans
les journaux d'un test : c'est la simulation attendue de l'absence de Tauri, le
test concerné est **vert**.

### 3.2 Tests Rust — **VERT**

```
cargo test --manifest-path src-tauri/Cargo.toml --lib
 cargo test: 1005 passed, 3 ignored (1 suite, 28.44s)

cargo test -p gds-core -p gds-server
 cargo test: 177 passed, 11 ignored (3 suites, 2.14s)
```

Soit **1182 tests Rust verts**, en accord avec la mesure précédente. Aucune
ligne `FAILED`. Seul avertissement : `extract_file` inutilisé dans
`code_graph.rs` — préexistant, sans effet.

### 3.3 Application fabriquée — **PRÉSENTE**

| Artefact | Taille | Horodatage |
|---|---|---|
| `target\release\pilot.exe` | 52 056 064 o | 2026-12-03 15:24:06 |
| `target\release\bundle\nsis\Pilot_0.6.28_x64-setup.exe` | 68 419 800 o | 2026-12-03 15:24:06 |
| `target\release\bundle\msi\Pilot_0.6.28_x64_en-US.msi` | 89 497 600 o | 2026-12-03 15:22:57 |

La fabrication n'a **pas** été relancée dans cette reprise (consigne) : elle
avait réussi et l'application a démarré pour de vrai (§ 3.4).

### 3.4 Preuve de démarrage — **VERTE**

`release-notes/demarrage-v0.6.28.json` :

```
ok        : true
raison    : "l'écran principal est ouvert"
version   : "0.6.28"
at        : 2026-12-03T11:57:48.617Z   (15:57:48 sur le poste)
exe       : G:\IA_PL\pilot\target\release\pilot.exe
duree_ms  : 1736          (1,7 s, pour un délai autorisé de 90 s)
observation : page complète, `data-pilot-pret` posé, corps présent,
              écran de chargement absent, 1920 × 1050, API Tauri présente
```

**Point vérifié et documenté** : l'exécutable date de 15:24:06, alors que le
commit `75a3b9a` date de 15:32:32 — l'exe est donc antérieur de huit minutes.
Ce n'est pas un défaut de la preuve : `75a3b9a` n'a modifié, côté application,
**aucun code exécuté**. `src/js/garde-demarrage.js` n'est importé par **aucun**
fichier de production (seul son test l'importe) ; `main.js` pose l'attribut
`data-pilot-pret` en dur (ligne 1498). Les ajouts de `75a3b9a` sont des
fonctions pures lues par `scripts/verifier-demarrage.js`, qui tourne sous Node,
**hors de l'application**. L'exécutable contrôlé est donc fonctionnellement
identique à ce que produirait une reconstruction. Aucun binaire n'a été inventé,
aucune tolérance n'a été posée.

---

## 4. État du dépôt au moment de la publication

| Élément | Valeur |
|---|---|
| Branche | `main` |
| `origin` | `https://github.com/pleveneur/pilot.git` |
| GDS | `.pilot/gds.json` → `"enabled": false` ⇒ **publication GitHub autorisée** (le remote `gds` existe mais pointe sur un dossier local absent, non utilisé) |
| Retard de `origin/main` avant poussée | 7 commits |
| Changements depuis `v0.6.27` | 33 commits, 134 fichiers |
| `v0.6.28` avant cette reprise | **absente** en local et sur `origin` (vérifié par `git tag -l` et `git ls-remote --tags origin`) |

Aucune commande destructive n'a été exécutée : pas de `reset --hard`, pas de
`checkout` écrasant, pas de `force push`, aucune suppression de fichier ou de
sauvegarde. Aucun réglage d'un autre projet n'a été touché.

---

## 5. Historique de la suspension (conservé pour mémoire)

Le 2026-12-01 puis le 2026-12-03, la publication avait été arrêtée parce que le
contrôle de démarrage échouait pour **deux causes** :

1. **`exeParDefaut()` ignorait le workspace Cargo** : la commande documentée
   visait `src-tauri/target/release/` alors que la compilation atterrit dans
   `<racine>/target/release/`. → corrigé par `75a3b9a` (tâche 448).
2. **Boucle de conception** : un publieur lancé **par** Pilot ne peut pas fermer
   Pilot pour observer le démarrage du nouveau binaire. → résolu par un essai
   réel **hors de l'application** (fenêtre fermée, puis contrôle lancé), qui a
   produit la preuve verte du § 3.4.

La leçon du point 2 reste valable et mérite une tâche datée avec un porteur
nommé (règle 2 des règles communes) : **la preuve de démarrage doit être
produite hors de l'application**, jamais par un agent qu'elle fait tourner.

---

## 6. Actions de cette reprise — valeurs RÉELLES

1. Contrôles relancés sur l'état exact à étiqueter (§ 3.1, § 3.2) — **verts**.
2. Cohérence des quatre versions vérifiée (§ 2) — **conforme**.
3. `release-notes/v0.6.28.md` (version finale, mise en cohérence),
   `release-notes/demarrage-v0.6.28.json` (preuve verte) et ce rapport
   **committés ensemble** dans un commit unique (vérifié par
   `git show --stat`) :

   | Élément | Valeur réelle |
   |---|---|
   | Commit de publication | **`49b0838`** (`49b083821ff93113ff4511e99345d590e9850cab`) |
   | Message | `chore: publier la 0.6.28 (changelog final, preuve de demarrage verte, rapport)` |
   | Fichiers du commit | 3 fichiers, +254 / −4 |
   | Preuve dans le commit | oui — `git ls-tree -r --name-only HEAD` la liste, `"ok": true`, version `0.6.28` |

4. `main` **poussé** sur `origin` : `git rev-list --left-right --count
   origin/main...main` → `0  0` (synchronisé).
5. Étiquette **`v0.6.28`** créée sur `49b0838` et **poussée** :

   | Élément | Valeur réelle |
   |---|---|
   | Tag local → commit | `v0.6.28` → `49b0838` ✅ |
   | Tag sur `origin` | `refs/tags/v0.6.28` = `cdefed5`, cible **`49b0838`** ✅ |
   | Heure du tag | 2026-12-03, 16:04 (+0400) |

6. **Workflow de release démarré** : run GitHub Actions **`47101727229`**,
   `event: push`, `headBranch: v0.6.28`, `headSha: 49b0838` — donc bien
   **notre étiquette**, pas un autre commit. Lancé à `2026-12-03T12:02:40Z`,
   `status: in_progress`. Jobs au moment du contrôle : `test (ubuntu-22.04)`,
   `test (windows-latest)` et `test-macos` — c'est le chemin critique normal ;
   `create-release` puis `build` et `latest-json` suivent. **Attente volontaire
   arrêtée ici**, comme demandé : la fin des fabrications n'est pas attendue.

Aucun job n'était en échec au moment du contrôle.

**Fichiers volontairement laissés non suivis** (autres chantiers, hors
publication) : `RAPPORT-banc-essai-gemma4-e4b-code-et-outils.md`,
`RAPPORT-etude-rangement-racine.md`, `RAPPORT-gemma4-e4b-apres-correction.md`,
`RAPPORT-mode-dev-blocage-demarrage.md`. Ni committés, ni supprimés.

---

## 7. Ce que le propriétaire doit vérifier à la main

1. **La Release GitHub `v0.6.28` existe** et n'est ni un brouillon ni une
   préversion ; elle est attachée au commit étiqueté.
2. **Les fichiers de la release** : installateur NSIS Windows signé, MSI,
   paquets macOS (si la CI obtient une machine Apple) et `latest.json`. Une
   absence de macOS doit être **annoncée dans le corps de la Release**, jamais
   silencieuse.
3. **La mise à jour arrive** : au prochain démarrage de Pilot installé, la
   modale propose la 0.6.28 et affiche le contenu de `release-notes/v0.6.28.md`
   (accents et phrases en français, sans balise).
4. **Sur son poste, les quatre correctifs** : changer de projet ne ferme plus
   les onglets ni les terminaux ; une image s'affiche entière à sa taille
   réelle ; l'onglet du terminal affiche « npm / pilot », nom complet au survol.
5. **Le contrôle de démarrage en une commande** : Pilot fermé,
   `npm run verif:demarrage` doit désormais réussir **sans argument `--exe`**
   (c'est l'objet de `75a3b9a`).

---

## 8. Ce qui n'est pas vérifiable depuis ce poste

- La **signature** des artefacts : la clé privée n'existe pas ici, c'est la CI
  qui signe.
- Les **fabrications macOS et Linux** : elles n'existent que dans le workflow.
- La **bonne arrivée de la mise à jour** chez un utilisateur installé : cela se
  constate sur un poste, après publication.
