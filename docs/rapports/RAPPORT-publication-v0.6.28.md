# Rapport — publication de Pilot v0.6.28 : PRÉPARÉE, NON PUBLIÉE

> Mission : publier une version contenant le correctif `5a3e0f9` (« l'extraction
> Markdown ne peut plus geler Pilot »).
> **Résultat : la version est prête et fabriquée, mais elle n'est NI étiquetée NI
> publiée.** Le contrôle de démarrage du projet (`npm run verif:demarrage`), exigé
> par la porte 0 bis de `scripts/create-release.js`, n'a pas pu rendre un verdict
> favorable sur cette machine. Aucun tag n'a été poussé, aucune release n'a été
> créée, `main` n'a pas été poussé. Toutes les valeurs ci-dessous ont été
> **relevées** (sortie réelle des commandes), jamais déduites.

---

## 1. État du dépôt au départ

| Élément | Valeur réelle |
|---|---|
| Branche | `main`, en avance de **1** commit sur `origin/main` (`fec8cbf`) |
| `HEAD` de départ | `5a3e0f9` « fix(code-graph): l'extraction Markdown ne peut plus geler Pilot » |
| Dernière étiquette publiée | `v0.6.27` → `c3cf34a`, **déjà poussée** et déjà publiée (vérifié par `git ls-remote`) |
| Version du dépôt au départ | `0.6.27` dans les 4 fichiers |
| GDS | `.pilot/gds.json` → `"enabled": false` : la publication GitHub est **autorisée** |
| Fichiers non suivis | 4 rapports de missions précédentes, **laissés non suivis** et **non committés** : `RAPPORT-banc-essai-gemma4-e4b-code-et-outils.md`, `RAPPORT-etude-rangement-racine.md`, `RAPPORT-gemma4-e4b-apres-correction.md`, `RAPPORT-mode-dev-blocage-demarrage.md` |

Changements depuis `v0.6.27` : **20 commits, 111 fichiers**. Aucun réglage
utilisateur (`code_graph_enabled` ou autre) n'a été touché.

---

## 2. Contrôles relancés ici (sorties réelles)

### 2.1 Tests front (Vitest) — **VERT**

```
npm test
 Test Files  6192 passed | 7 skipped (6199)
 Duration    16.99s
 EXIT=0
```

### 2.2 Tests Rust, espace de travail complet — **VERT**

```
cargo test --workspace
 pilot (lib)      1005 passed; 0 failed; 3 ignored
 gds-server       142 passed; 0 failed; 11 ignored
 gds-core          35 passed; 0 failed
 EXIT=0
```

Aucun test n'a été assoupli, sauté ni ignoré pour faire passer la publication.

**Relancés après le bump de version, mêmes résultats** : Vitest `347 fichiers,
6192 passed | 7 skipped`, `EXIT=0` ; `cargo test --workspace` `EXIT=0`, aucune
ligne `FAILED`.

### 2.3 Fabrication de l'application — **PAQUETS PRODUITS**, arrêt à la signature

```
npm run tauri build -- --features whisper
```

| Artefact | Taille |
|---|---|
| `G:\IA_PL\pilot\target\release\pilot.exe` (VersionInfo `0.6.28`) | 49,6 Mo |
| `G:\IA_PL\pilot\target\release\bundle\nsis\Pilot_0.6.28_x64-setup.exe` | 65,3 Mo |
| `G:\IA_PL\pilot\target\release\bundle\msi\Pilot_0.6.28_x64_en-US.msi` | 85,4 Mo |

La commande s'arrête **uniquement** à la signature — « A public key has been
found, but no private key » — exactement comme pour `v0.6.27` : la clé privée de
signature n'existe pas sur ce poste, c'est la CI qui signe (`EXIT=1`).

### 2.4 Contrôle de démarrage (porte 0 bis) — **ÉCHEC, publication arrêtée**

```
node scripts/verifier-demarrage.js --exe target/release/pilot.exe --version 0.6.28
```
```
ÉCHEC DU CONTRÔLE DE DÉMARRAGE : Pilot est déjà ouvert (processus « pilot.exe »)
… fermez Pilot puis relancez le contrôle.
La mission est DÉCLARÉE RATÉE — rien n'est annoncé testable.
CODE=2
```
(preuve écrite volontairement dans `.pilot/tmp/demarrage-essai-0.6.28.json` pour ne
**pas** fabriquer une preuve officielle ratée dans `release-notes/`.)

**Pourquoi c'est un vrai blocage, et pas un détail.** Pilot est ouvert — c'est
l'installation `C:\Users\pldistance\AppData\Local\Pilot\pilot.exe` (PID 12760),
c'est-à-dire **l'application dans laquelle tourne cette session d'agent**. Le
verrou d'instance unique de Tauri v2 est Windows par identifiant
(`tauri-plugin-single-instance` 2.4.3, `platform_impl/windows.rs` : mutex nommé
sur `config.identifier`), donc le binaire 0.6.28 fraîchement fabriqué **sort
immédiatement**. Vérifié réellement : lancé avec son protocole de débogage ouvert,
il ne reste **aucun** second processus `pilot` et **aucune** cible CDP ne répond :

```
Get-Process pilot     →  un seul : 12760 (AppData\Local\Pilot\pilot.exe)
curl 127.0.0.1:9333   →  aucune réponse
```

Conséquence directe : la preuve `release-notes/demarrage-v0.6.28.json` **ne peut
pas être produite pendant que Pilot tourne**, et arrêter Pilot tuerait la session
qui publie (et le travail en cours du propriétaire — interdit).

**Deuxième obstacle, indépendant :** le chemin d'exécutable par défaut du
lanceur est faux dans ce dépôt. Lancé sans `--exe`, il refuse :

```
l'exécutable à lancer est introuvable (« G:\IA_PL\pilot\src-tauri\target\release\pilot.exe »)
```

Or le `Cargo.toml` racine est un **workspace** : la compilation atterrit dans
`G:\IA_PL\pilot\target\release\`. `exeParDefaut()` (`scripts/verifier-demarrage.js`)
pointe donc vers un dossier qui n'existe pas — `npm run verif:demarrage`, tel
qu'il est écrit dans `AGENTS.md`, **ne peut pas réussir** sur ce poste. Ce défaut
est un fichier de code : **il n'a pas été corrigé par la présente mission**, qui
n'est pas le codeur.

**Pourquoi la publication s'arrête ici.** Le workflow appelle
`scripts/create-release.js` **sans** `ALLOW_NO_STARTUP_PROOF` : sans preuve
committée, la porte 0 bis refuse (code 2) et aucune release ne serait créée.
Pousser `v0.6.28` produirait donc un tag **sans release**, définitif et non
réparable. Je n'ai pas contourné la garde (ni `ALLOW_NO_STARTUP_PROOF=1`, ni
`--cdp` sur une fenêtre qui n'est pas celle du binaire livré : l'identifiant
dev est différent, la preuve aurait été fausse).

---

## 3. Ce qui a été préparé (commité **localement**, non poussé)

| Fichier | Contenu |
|---|---|
| `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `Cargo.lock` | version `0.6.28` (une seule occurrence `0.6.28` dans `Cargo.lock`, celle du paquet `pilot`) |
| `release-notes/v0.6.28.md` | changelog en français, accents compris, orienté utilisateur |
| `docs/rapports/RAPPORT-publication-v0.6.28.md` | ce rapport |

`help/handbook.md` était déjà à jour (`npm run build:handbook` : 50 blocs,
« fichier non touché »).

### Contenu du changelog (résumé)

- **Pilot ne gèle plus au lancement d'un agent** : lecture du graphe en
  arrière-plan, budget de temps, fichiers écartés nommés dans
  `.pilot/code-graph.log`.
- Une file de travail ne reste plus bloquée après l'arrêt d'un agent.
- Plus de caractères cassés (accents, émojis) dans les longues réponses.
- La conversion PDF → Markdown ne reste plus sans fin si l'outil ne répond pas.
- Coffre-fort et `mcp.json` ne peuvent plus être tronqués par une coupure.
- L'Assistant n'écrit plus hors de son dossier réservé (liens et chemins
  détournés refusés).
- Noms de fichiers / projets / branches affichés tels quels (tableau de bord,
  coffre, historique, graphe) ; un texte non fiable n'exécute plus de HTML.
- Mode distant en lecture seule : les modifications sont réellement refusées.
- GDS : un compte désactivé perd immédiatement l'accès aux dépôts.
- Amélioration : aucune version n'est mise à disposition sans avoir été vue
  démarrer.

---

## 4. Ce que le propriétaire doit faire à la main

Dans l'ordre, **après avoir fermé Pilot** (une seule instance) :

```bash
cd G:\IA_PL\pilot
node scripts/verifier-demarrage.js --exe target/release/pilot.exe --version 0.6.28 --json
# attendu : succès + release-notes/demarrage-v0.6.28.json avec "ok": true
git add release-notes/demarrage-v0.6.28.json
git commit -m "chore: preuve de demarrage de la 0.6.28"
git push origin main
git tag v0.6.28 && git push origin v0.6.28
```

`npm run verif:demarrage` seul échouera (« exécutable introuvable ») tant que
`exeParDefaut()` n'est pas corrigé pour le workspace : d'où le `--exe` ci-dessus.

À vérifier ensuite de son côté :
1. la Release GitHub `v0.6.28` existe et n'est ni brouillon ni préversion ;
2. elle porte les installateurs Windows + macOS signés et `latest.json` ;
3. la modale de mise à jour annonce bien le contenu de `release-notes/v0.6.28.md`.

---

## 5. Ce qui n'a pas pu être vérifié

- **Le démarrage réel de la 0.6.28** (seul contrôle bloquant) : impossible tant
  que Pilot tourne, pour la raison d'instance unique exposée au § 2.4.
- **La signature des artefacts** : pas de clé privée sur ce poste ; elle est
  faite par la CI (comportement identique à `v0.6.27`).
- **Les fabrications macOS et Linux** : elles n'existent que dans le workflow.

## 6. Signes à traiter (proposés, non traités ici — hors rôle du publieur)

1. **`exeParDefaut()` ignore le workspace Cargo** (`src-tauri/target/…` au lieu de
   `target/…`) : le contrôle de démarrage documenté ne peut pas réussir.
2. **Boucle de conception** : le publieur est un agent *lancé par Pilot* ; fermer
   Pilot pour produire la preuve tue la session qui publie. Tant que la preuve
   n'est pas produite par un poste/processus hors de l'application, aucune
   publication pilotée par un agent ne pourra aboutir.

Les deux méritent une tâche **datée** avec un porteur nommé (règle 2 des règles
communes) : ils ne doivent pas rester dans ce rapport seuls.
