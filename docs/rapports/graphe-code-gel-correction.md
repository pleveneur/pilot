# Rapport — gel de Pilot provoqué par la construction du graphe de code au lancement d'un agent

> Rapport de mission — **sections 2 à 6 complétées avec les résultats réels**
> des tests (compilation, tests Rust, preuve par mutation, Vitest).
> Correctif : `src-tauri/src/code_graph.rs` (+ garde de délai côté fenêtre
> `src/js/agent-pi.js`), verrou
> `src-tauri/src/code_graph.rs::tests::extract_markdown_links_terminent_meme_avec_ancre_et_doublons`.

---

## 1. Cause exacte trouvée

### 1.1 La boucle infinie : `extract_v1`, branche `"md"`, dans `src-tauri/src/code_graph.rs`

Code **avant** correctif :

```rust
"md" => {
    for (i, &line) in lines.iter().enumerate() {
        let line_no = (i + 1) as i64;
        let mut rest = line;
        while let Some(target) = regex_find(r"\[[^\]]*\]\(([^)]+)\)", rest) {
            let t = target.split('#').next().unwrap_or("").trim().to_string();
            if !t.is_empty() && !t.starts_with("http") && !t.starts_with("mailto:") {
                /* … création du nœud import + arête references … */
            }
            // avancer
            let pos = line.find(&t).unwrap_or(0) + t.len().max(1);
            rest = &line[pos.min(line.len())..];
        }
    }
}
```

Deux défauts dans **l'avancement** (`let pos = line.find(&t)…`) :

1. `line.find(&t)` cherche la cible dans la ligne **ENTIÈRE**, pas dans `rest`.
   Dès que la position trouvée ne dépasse pas le début du `rest` courant,
   `rest` **ne rétrécit plus** : la condition `while` reste vraie → **boucle
   infinie**.
2. Quand `t` est **vide** (lien d'ancre `[texte](#section)` → `"#section"`
   coupé sur `#` → `""`), `line.find("")` renvoie **toujours 0**, donc
   `pos = 1` à chaque tour : `rest` reste **identique** → boucle infinie.

Reproduit hors du Rust avec l'algorithme exact (même expression régulière,
même arithmétique d'avancement) :

```
cas 1 (deux liens, même cible) : BOUCLE INFINIE apres 200001 tours, rest=") et aussi [index](docs/dictionnaire-donnees.md) |"
cas 2 (ancre seule)            : BOUCLE INFINIE apres 200001 tours, rest=" [texte](#section) |"
cas 3 (cible citée avant)      : BOUCLE INFINIE apres 200001 tours, rest="` puis [lien](docs/x.md) fin"
```

**Une seule ligne de Markdown** contenant soit un lien d'ancre
(`[x](#ancre)`), soit deux liens vers la **même** cible, soit une cible déjà
citée avant le lien, suffit donc à faire tourner un fil à 100 % d'un cœur
**pour toujours**.

C'est cohérent avec le fichier déclencheur décrit (`docs/dictionnaire-donnees.md`,
74 370 octets, 1 132 lignes, 468 lignes de tableau, 2 120 backticks, aucune
anomalie d'encodage) : ce n'est ni la taille, ni les backticks, ni l'encodage
qui comptent, c'est la **forme des liens** de la ligne.

### 1.2 Ce qui transforme la lenteur en gel : les commandes tournaient sur le fil de la fenêtre

Dans `src-tauri/src/code_graph.rs`, **toutes** les commandes étaient
**synchrones** :

```rust
#[tauri::command]
pub fn query_code_graph(project_path: String, prompt: String, budget_tokens: u32) -> … { … }
#[tauri::command]
pub fn build_code_graph(app: AppHandle, project_path: String) -> … { … }
```

En Tauri v2, une commande **non `async`** s'exécute sur le **fil principal**
(celui de la boucle d'événements de la fenêtre) ; seules les commandes `async`
(ou celles qui délèguent à `spawn_blocking`) en sont déportées. Le commentaire
en tête du module (« Les commandes Tauri sync s'exécutent sur le threadpool →
ne figent pas l'UI ») était donc **faux** : c'est exactement l'inverse.

Chaîne complète du gel observé :

```
lancement d'agent (agent-pi.js / agents-bus.js)
  → buildGraphBlock()                       (src/js/code-graph.js)
    → invoke("query_code_graph")            → fil PRINCIPAL de la fenêtre
      → incremental_refresh()               → index_file_graph()
        → extract_file() → extract_v1()  → branche "md" → BOUCLE INFINIE
```

Conséquences mesurées sur l'autre poste, toutes expliquées par cette chaîne :

- `pilot.exe` à 100 % d'un cœur, fenêtre « ne répond pas » ;
- **aucune** ligne dans `agent-ops.log` (`op=spawn`) : le lancement de l'agent
  est une **autre** commande Tauri, qui n'a jamais pu être exécutée puisque le
  fil principal ne rendait pas la main ;
- `Responding=False` et un fil `Running` avec plusieurs minutes de CPU ;
- après passage de `code_graph_enabled` à `false` (aucun appel graphe), tout
  redevient normal — y compris `op=spawn` : la purée de l'agent jetable était
  bien une **conséquence** ;
- `context-index.db-shm/-wal` restaient ouverts au lancement : la connexion
  SQLite du refresh n'était jamais refermée (le thread ne terminait pas).

Second point d'amplification : `query_code_graph`, `build_code_graph` et le
refresh du watcher partagent le verrou `GRAPH_DB_LOCK`. Un refresh bloqué en
boucle infinie **tenait ce verrou pour toujours**, donc chaque nouvelle query
(au premier prompt de chaque agent) restait à son tour bloquée sur le mutex —
sur le fil principal de surcroît.

---

## 2. Ce qui a été corrigé, pour chacun des cinq attendus

### 2.1 Attendu 1 — l'extraction Markdown TERMINE (la boucle infinie disparaît)

La boucle `while let Some(target) = regex_find(.., rest)` de la branche `"md"`
est **remplacée** par une itération sur **toutes** les correspondances de la ligne,
dans l'ordre de la machine à états de `regex` (toujours strictement croissante) :

```rust
let links = regex_all(r"\[[^\]]*\]\(([^)]+)\)", line);
for target in links.into_iter().take(MAX_LINKS_PER_LINE) { … }
```

L'avancement par `line.find(&t)` (la cause exacte du § 1.1) **n'existe plus** :
plus de `rest`, plus de `find`, donc plus aucun tour de boucle qui puisse
rester sur place. Les trois formes déclenchantes sont couvertes :

| Forme | Avant | Après |
|---|---|---|
| `[x](#ancre)` (cible vide) | `line.find("") == 0` → `pos = 1` à chaque tour → boucle infinie | cible vide → `continue` (aucun nœud inventé) |
| deux liens vers la même cible | `find` renvoie la 1ʳᵉ occurrence, déjà derrière `rest` → boucle infinie | deux passages, deux arêtes, un seul nœud `import` (déduplication) |
| cible citée en clair avant le lien | idem | deux passages, comportement normal |

**Correction d'une erreur réelle de l'arbre de travail** (le code laissé par la
session interrompue ne compilait pas) :

- `extract_v1` rendait directement le 3-uplet de `extract_v1_bounded` alors que
  son type de retour est un 2-uplet → `error[E0308]: mismatched types`
  (`src-tauri/src/code_graph.rs:482`). Corrigé par
  `let (nodes, edges, _truncated) = extract_v1_bounded(…)`.
- `let mut skipped = 0usize` était toujours réécrit avant lecture
  (`warning: value assigned to `skipped` is never read`) → initialisation
  supprimée, la valeur est calculée là où elle sert.
- `extract_file`, `extract_v1` et `extract_v2` (variantes **sans** échéance) ne
  sont plus appelées que par les tests → `#[cfg(test)]` + un commentaire qui dit
  pourquoi (aucune extraction sans borne dans un binaire livré). Plus aucun
avertissement `dead_code` dans le module.

Aucun test existant n'a été modifié ni assoupli : `extract_markdown_links` (le
test d'origine) est **intact** et passe ; le nouveau test s'ajoute à côté.

### 2.2 Attendu 2 — plus aucun travail du graphe sur le fil de la fenêtre

Les **huit** commandes du module (`graph_status`, `build_code_graph`,
`query_code_graph`, `graph_explain`, `graph_affected`, `graph_path`,
`build_graph_wiki`, `graph_export`) sont désormais `pub async fn` et délèguent
tout le travail bloquant (rusqlite, lecture disque, regex, tree-sitter) à
`tauri::async_runtime::spawn_blocking`. Une extraction lente ne peut plus geler
la fenêtre **ni** empêcher l'exécution d'une autre commande (dont le lancement
d'un agent). Les noms de commandes sont inchangés → aucun appel côté fenêtre
(`src/js/code-graph.js`) n'a été touché.

Une jointure qui échoue (fil paniqué) rend un message français explicite
(`code-graph: <quoi> interrompu: …`), jamais une panique remontée à l'écran.

### 2.3 Attendu 3 — budget de temps PAR FICHIER (`FILE_INDEX_BUDGET_MS`)

Chaque fichier reçoit une échéance (`Deadline::after_ms(800)`, bornée par
l'échéance globale). L'extraction consulte l'horloge tous les 32 tours
(`BUDGET_CHECK_INTERVAL`, y compris dans la boucle par ligne et dans le parcours
d'AST de `walk_v2`). Si l'échéance tombe :

- l'extraction rend la main en marquant `truncated = true` ;
- `index_file_graph` **refuse** alors le fichier (`Err("ignoré : budget
d'extraction de 800 ms dépassé")`) : un fichier à moitié extrait n'est jamais
présenté comme complet ;
- la ligne est **tracée** et l'indexation **continue** avec le fichier suivant.

### 2.4 Attendu 4 — budget GLOBAL de la passe + limites de taille

- `build_graph_blocking_inner` et `incremental_refresh` posent une échéance
globale (`TOTAL_INDEX_BUDGET_MS` = 8 000 ms). Au-delà, la passe **s'arrête
proprement** sur ce qui est déjà indexé (le graphe partiel reste interrogeable)
et la trace dit combien de fichiers ont été laissés de côté.
- `index_file_graph` vérifie la **taille AVANT de lire** (`fs::metadata`) :
  - `MAX_FILE_BYTES` = 512 Kio → `ignoré : N octets > 524288` ;
  - `MAX_FILE_LINES` = 20 000 lignes → `ignoré : N lignes > 20000`.
- Un fichier illisible ou binaire rend `Ok((0, 0))` (rien à indexer) au lieu de
  faire échouer la passe.

### 2.5 Attendu 5 — la trace, et la ceinture côté fenêtre

- **Rust** : `graph_log(project_path, message)` écrit sur `stderr` **et** dans
  `<projet>/.pilot/code-graph.log` ; il est appelé pour chaque fichier ignoré
  (taille, budget d'extraction, refresh) et pour l'arrêt sur budget global.
- **Fenêtre** : l'attente du bloc de graphe au lancement d'un agent est bornée à
  **8 s** par `Promise.race` dans `src/js/agent-pi.js` (même motif que l'attente
  du contexte projet juste au-dessus). Au-delà, le prompt part **sans** graphe,
  un `console.warn` est écrit, et l'agent **démarre toujours**.
- **Cache de regex** (`regex_cache` / `cached_regex`) : la compilation de
  `regex::Regex::new` était refaite **à chaque ligne et par motif** ; elle est
  désormais faite une fois par motif (clé = le littéral `&'static str`).

---

## 3. Limites retenues (valeurs exactes)

| Constante | Valeur | Effet |
|---|---|---|
| `MAX_FILE_BYTES` | `512 * 1024` (524 288 o) | fichier non lu/indexé, tracé |
| `MAX_FILE_LINES` | `20 000` lignes | fichier ignoré, tracé |
| `FILE_INDEX_BUDGET_MS` | `800` ms | extraction d'un fichier interrompue → fichier ignoré, tracé |
| `TOTAL_INDEX_BUDGET_MS` | `8 000` ms | passe arrêtée sur ce qui est déjà indexé, tracé |
| `BUDGET_CHECK_INTERVAL` | `32` tours | granularité de la lecture d'horloge (coût de `Instant::now` évité) |
| `MAX_LINKS_PER_LINE` | `64` liens | borne le coût d'une ligne Markdown pathologique |
| `MAX_REFRESH_FILES_PER_QUERY` | `30` fichiers | inchangé (borne déjà existante du refresh à la demande) |
| `GRAPH_LOG_MAX_BYTES` | `512 * 1024` (512 Kio) | au-delà, le journal est supprimé puis recréé (rotation simple) |
| garde de délai fenêtre | `8 000` ms | au-delà, le prompt part sans graphe |

Aucune de ces limites ne **désactive** quoi que ce soit :
`code_graph_enabled` n'est pas touché, aucun défaut n'est changé, le graphe
reste construit et interrogé comme avant sur un projet sain.

---

## 4. Où la trace est écrite

1. `stderr` du processus Pilot : ligne préfixée `[code-graph] …`.
2. **`<projet>/.pilot/code-graph.log`** : une ligne par évènement, horodatée
   `%Y-%m-%d %H:%M:%S` (heure locale dérivée de `SystemTime`), ajoutée en fin de
   fichier, créée au besoin (le dossier `.pilot` aussi). Au-delà de 512 Kio le
   fichier est supprimé puis recréé : il ne grossit pas indéfiniment.
   Écriture **fail-open** : toute erreur d'E/S est ignorée, rien ne lève.
3. **Console de la fenêtre** (mode développement) :
   `[agent] graphe de code abandonné (délai dépassé): …` quand la ceinture de 8 s
   se déclenche.

Ce que la trace ne contient **jamais** : le contenu des fichiers, ni un chemin
absolu hors du projet.

---

## 5. Résultats réels des tests

Toutes les commandes ont été lancées dans `G:\IA_PL\pilot`, une seule à la fois
(consigne de la mission : pas de build complet, pas de longue suite).

### 5.1 Compilation

```
cargo check --manifest-path src-tauri/Cargo.toml --lib
… Finished `dev` profile [unoptimized + debuginfo] target(s) in 0.68s
```

Zéro erreur. Aucun avertissement dans `code_graph.rs` (les 31 avertissements
restants sont préexistants et hors module : imports inutilisés de
`super_agent.rs`).

### 5.2 Tests Rust du module

```
cargo test --manifest-path src-tauri/Cargo.toml --lib code_graph::
… test result: ok. 21 passed; 0 failed; 0 ignored; 0 measured; 987 filtered out; finished in 0.04s
```

Dont le nouveau verrou
`code_graph::tests::extract_markdown_links_terminent_meme_avec_ancre_et_doublons`
(**`ok`**) et l'ancien `extract_markdown_links` (**`ok`**, inchangé).

### 5.3 Le nouveau test ÉCHOUE sur l'ancien code (preuve par mutation)

La branche `"md"` a été restaurée **temporairement** à l'identique (boucle
`while` + `line.find(&t)`), puis :

```
cargo test --manifest-path src-tauri/Cargo.toml --lib extract_markdown_links_terminent
…
thread 'code_graph::tests::extract_markdown_links_terminent_meme_avec_ancre_et_doublons' panicked at src-tauri\src\code_graph.rs:
extraction Markdown INFINIE (aucun retour) : lien d'ancre
…
test result: FAILED. 0 passed; 1 failed; 0 ignored; 0 measured; 1007 filtered out; finished in 5.00s
```

Puis le correctif a été remis en place (fichier restauré à l'octet près) et le
test repasse `ok`. Le test lance l'extraction dans un fil séparé avec une borne
(`recv_timeout` 5 s + assertion `elapsed < 1 s`) : sur l'ancien code il échoue
en **5 s** au lieu de laisser `cargo test` tourner indéfiniment.

### 5.4 Mesure sur un fichier à la forme du déclencheur

Le fichier d'origine (`docs/dictionnaire-donnees.md`) **n'est pas dans ce
dépôt** : il a été reconstitué à sa forme décrite (74 370 octets, ~1 132 lignes,
468 lignes de tableau, liens d'ancre et cibles répétées dans chaque ligne de
tableau), puis mesuré sur le code corrigé (build `dev`) :

```
MESURE bytes=74604 lignes=1047 nodes=2 edges=570 duree=87.8735ms
```

Autrement dit : **≈ 88 ms** pour les 1 047 lignes, contre une boucle infinie
avant le correctif. La même mesure sur l'ancien code ne rendait jamais la main
(§ 5.3).

### 5.5 Tests de la fenêtre (Vitest)

```
npx vitest run src/js/code-graph.test.js src/js/commandes-agent-non-bloquantes.test.js src/js/graphe-infobulles-texte.test.js
 Test Files  3 passed (3)
      Tests  13 passed (13)
```

Le `ReferenceError: window is not defined` qui apparaît dans la sortie est le
bruit **attendu** d'un test de repli (aucun Tauri simulé) : il ne fait échouer
aucun cas.

---

## 6. Ce qui reste à vérifier à la main par le propriétaire

1. **Le lancement d'agent ne gèle plus** : ouvrir le projet qui contient
   `docs/dictionnaire-donnees.md`, lancer un agent, et vérifier que la fenêtre
   répond pendant l'indexation (le voyant d'activité tourne, le chat s'ouvre).
2. **La trace dit la vérité** : après ce lancement, ouvrir
   `<projet>/.pilot/code-graph.log` — il ne doit contenir que des lignes
   `budget … dépassé` / `ignoré : …` pour les fichiers réellement laissés de côté
   (sur un projet sain, le fichier peut rester absent : c'est normal).
3. **Le cas extrême assumé** : si un fichier légitime dépasse 800 ms
d'extraction, il est **ignoré** (et nommé dans la trace). Si cela se produit sur
   un fichier important du projet, il faut relever `FILE_INDEX_BUDGET_MS` —
   décision du propriétaire, non prise ici.
4. **Le prompt part sans graphe** : couper volontairement le budget (ou indexer
   un très gros projet) et vérifier dans la console qu'on voit
   `[agent] graphe de code abandonné (délai dépassé)` **et** que l'agent
   démarre quand même.
5. **Non traité (hors mission, assumé)** : les deux anomalies secondaires
   signalées (compte rendu attribué au mauvais projet, motif d'arrêt `turn-cap`
   non transmis) ne sont **pas** corrigées ici.

