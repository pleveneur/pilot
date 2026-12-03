# Spec — Multi-projets (gestionnaire de projets)

> Une seule instance de Pilot, capable d'ouvrir **plusieurs projets simultanément**,
> chacun piloté par son propre agent pi/plh. Vision produit « Pilot = gestionnaire
> de projets » — pilier V1 (voir section Vision de `plan_dev.md`).

## 1. Objectif

L'état actuel de Pilot est **mono-projet** : une seule instance manipule un seul
projet à la fois (`AppState.project_path` unique, une seule session RPC agent).
Cette spec décrit la migration vers un **gestionnaire multi-projets** :

- Une seule instance Pilot.
- **N projets ouverts simultanément**, chacun avec **son propre agent** et **ses
  propres onglets** (dont son onglet agent).
- **Un seul projet actif à la fois** — le panneau principal (explorateur, onglets,
  éditeur) affiche le projet actif, sélectionnable dans un afficheur.
- Le **web-remote** liste les projets ouverts et permet d'en sélectionner un.

## 2. Comportement

### Afficheur de projets (UI desktop)
- **Bandeau horizontal au-dessus de l'explorateur de fichiers** listant les projets
  ouverts (nom = dernier segment du chemin). Le projet **actif** est mis en
  surbrillance (fond accent + coche ✓) — c'est l'unique indicateur du projet courant
  (pas de bandeau titre rouge redondant).
- Actions : **« + Ouvrir un projet »** (dialogue natif existant), **« ✕ Fermer »**
  sur le projet actif, clic sur un projet → devient **actif**.
- Au changement de projet actif, l'UI (arborescence, onglets, état agent) se
  recharge pour afficher ce projet.

### Un agent par projet
- Chaque projet ouvert possède **sa propre session d'agent** (processus pi/plh
  dédié, `ProjectState.rpc`).
- **Un onglet « π » par projet**, lié au projet actif. L'état de l'agent
  (`agent-pi.js`) est instancié **par projet**, pas global.
- Les onglets d'édition et l'état agent sont **persistés par projet** (réutilise
  la persistance existante `restoreTabs` / historique sessions).

### Fermeture d'un projet
- Fermer un projet **ne tue pas son agent** : l'agent de chat est **parké**
  (`close_project` → `pause` ; processus pi vivant, session conservée) et reprend
  à la réouverture. Seules les sessions **oisives** du projet sont libérées
  (`stop_idle_project_sessions`) ; un agent qui **travaille** continue.
- Un **changement de projet** ne ferme plus l'onglet 🎭 des agents multi-rôles
  (onglet transverse) et n'émet plus d'**arrêt global** : les agents des autres
  projets ouverts continuent en arrière-plan (règle propriétaire 2026-10-21,
  détail : `spec_gestion_agents.md` § 7).
- Le watcher est supprimé et le projet est retiré de la collection. Ne ferme pas
  l'app.

### Web-remote
- Nouvelle route `GET /api/projects` → liste des projets ouverts (et lequel est
  actif).
- Les routes agent/fichier existantes gagnent un paramètre **`project`** (défaut =
  projet actif) pour cibler l'agent / l'arborescence du bon projet.
- Sélection d'un projet sur le remote → bascule la vue distante sur ce projet
  (équivalent `set_active_project`, notifié au desktop via `project_changed`).

## 3. Architecture backend (Rust — `lib.rs`)

### État actuel (mono-projet)
```rust
struct AppState {
    project_path: Mutex<Option<String>>,          // UN seul projet
    watch_state: Mutex<Option<(Arc<AtomicBool>, JoinHandle)>>, // un watcher
    rpc_state: Mutex<Option<RpcSession>>,         // UNE session agent
    ...
}
```

### État cible (multi-projets)
```rust
struct ProjectState {
    path: String,                                 // clé = chemin normalisé
    rpc: Option<rpc_manager::RpcSession>,         // agent de CE projet (parké en arrière-plan)
    watcher: Option<(Arc<AtomicBool>, JoinHandle<()>)>, // watcher de CE projet (réservé, V2)
}

struct AppState {
    projects: Mutex<HashMap<String, ProjectState>>, // projets ouverts
    active_project: Mutex<Option<String>>,          // projet affiché/actif
    config: Mutex<AppConfig>,
    ... // rpc_reviewer, agent_sessions, event_tx, auth, guard, audit, web_shutdown restent globaux
}
```

- **Clé** = chemin normalisé (même canonicalisation que le code actuel).
- `rpc_state`/`watch_state`/`project_path` restent l'état du **projet actif**
  (adaptateur progressif). `ProjectState.rpc` stocke la session **parkée** d'un
  projet inactif.

### Commandes Tauri
| Commande | Rôle |
|---|---|
| `open_project(path)` | Ajoute le projet (s'il n'existe pas) et le rend actif. Compatible avec le flux existant |
| `close_project(path?)` | Arrête proprement l'agent (actif + parké de CE projet), supprime watcher, retire de la collection |
| `set_active_project(path)` | Bascule `active_project` (+ relance le watcher) |
| `list_open_projects()` | Projets ouverts (pour l'afficheur UI et le web-remote) |
| `get_active_project()` | Chemin du projet actif |
| `restore_open_projects()` | Restaure au démarrage les projets ouverts persistés (collection, sans watcher) |
| `park_agent_session()` | « Parke » la session de l'agent du projet actif (processus pi vivant) dans `ProjectState.rpc` |
| `get_agent_event_channel()` | Canal d'événements Tauri dédié au projet actif (`rpc-event-<hash>`) |

### Sessions par projet (parking — vrai multi-agent)
- **Un seul agent « actif » à la fois** (celui du projet affiché, dans `rpc_state`).
- À la bascule, le frontend **parke** la session courante (`park_agent_session` :
  le processus pi **reste vivant** en arrière-plan, rangé dans `ProjectState.rpc`)
  puis bascule. Au retour, `start_agent_session` **reprend** la session parkée
  (retourne `true`) au lieu d'en relancer une → l'agent reprend exactement là où
  il en était (contexte, historique, processus).
- Chaque projet émet sur son **propre canal d'événements** (`rpc-event-<hash>`),
  calculé par `project_event_channel` (FNV-1a, cohérent avec le hash JS). Le
  frontend écoute le canal du projet actif → aucun chevauchement entre agents.
- À la fermeture d'un projet, sa session parkée est **tuée** proprement
  (`close_project`), sinon fuite de processus pi.

### Sécurité remote
- La logique existante (`open_project_shared`, validation canonicalize + starts_with
  root) est **réutilisée**. Le remote sélectionne un projet via
  `POST /api/project/select` (équivalent `set_active_project`, redémarre l'agent).
  La sélection distante bascule le projet actif partagé.

## 4. Frontend

### Fichiers impactés
| Fichier | Rôle |
|---|---|
| `src/js/sidebar.js` | Afficheur de projets (dropdown) + logique open/close/set-active/park |
| `src/js/main.js` | Orchestration : gestion du projet actif, restauration au démarrage |
| `src/js/agent-pi.js` | Onglet π lié au projet actif (canal d'événements par projet) |
| `src/js/tabs.js` | Persistance/restauration des onglets par projet, reprise de session |
| `index.html`, `src/css/style.css` | UI de l'afficheur (dropdown projets ouverts) |

### UI de l'afficheur
- **Barre « Projets en cours »** (toujours visible) sous le bouton Projets de la
  sidebar : liste des projets ouverts, projet actif en surbrillance, bascule au
  clic, fermeture par bouton ✕. (Divergence assumée vs la 1re esquisse « bandeau
  horizontal » : la barre est intégrée au sélecteur existant, sous le bouton.)
  Depuis le 2026-11-02 (demande du propriétaire), la liste est **encadrée** du
  même cadre que les options du bas de la colonne : le cadre accent est écrit
  **une seule fois**, dans la règle partagée `#project-footer, #open-projects-bar`
  de `src/css/style.css` (bordure accent, fond léger, rayon — jetons de thème,
  aucun cadre dupliqué). Verrou : `src/js/cadre-liste-projets-en-cours.test.js`.
- Le **dropdown** Projets affiche les récents **sans dupliquer** les projets déjà
  ouverts : les projets en cours sont **exclus** de la liste « Récents » (ils ne
  sont visibles que dans la barre « Projets en cours »).

### État agent par projet
- **Parking de sessions** : au basculement, le frontend **parke** la session du
  projet sortant (`park_agent_session`, processus pi vivant) puis invoque
  `set_active_project`. Au retour, `start_agent_session` **reprend** la session
  parkée (`resumed=true` → `createAgentPi(container, true)` n'envoie pas
  `new_session`, donc l'historique est préservé). Le chat est re-rendu via
  `renderMessageHistory`.
- Chaque projet émet sur son **propre canal** (`rpc-event-<hash>` via
  `get_agent_event_channel`) → les événements d'un agent inactif ne polluent pas
  le chat du projet affiché.
- Au basculement (desktop), `_activateProject` : sauvegarde la session onglets,
  parke l'agent, **ne ferme aucun onglet** (décision 579), invoque
  `set_active_project`, restaure les onglets du projet, rouvre l'onglet agent si
  le projet en avait un.
- **Onglets agents scopés par projet (T1, 2026-08)** : chaque onglet agent porte
  `tab.projectPath` (le projet auquel il appartient). La recherche d'onglet
  existant se fait par `(projectPath, agentId)` (`findAgentTab`, logique pure
  extraite dans `src/js/tab-scoping.js`) → deux projets peuvent avoir chacun leur
  onglet agent du même id. `_openAgent` accepte un `projectPath` explicite (5e
  argument) pour ouvrir l'onglet d'un projet non actif sans basculer le projet
  actif (restauration multi-projets T4).
- **Changement de projet ne ferme plus les agents (T2, 2026-08)** :
  `_closeAllTabs(parked, keepAgents)` — `_activateProject` et `openProjectByPath`
  passent `keepAgents=true`. `close_project` garde `keepAgents=false` : là, tout
  se ferme. Le parking explicite de l'agent sortant est conservé.
  `saveTabSession` ne persiste que les vues agents du projet sauvegardé
  (`t.projectPath === projectPath`).
- **TOUS les onglets ouverts traversent une bascule (décision 579, 02/12/2026)** :
  `shouldCloseTab(tab, projectSwitch)` de `src/js/tab-scoping.js` — **seul point
  de décision** — ne ferme **plus rien** quand `projectSwitch=true` : fichier
  texte/code, aperçu, PDF, image, CSV et onglets d'outils (review, coffre,
  feedback, graphe, historique, kanban) **de l'ancien projet compris** restent à
  l'écran, tels quels. Rien n'est fermé, tué ni recréé en silence : seule une
  action de l'utilisateur ferme un onglet (croix, menu de fermeture). Les deux
  premiers rescapés le restent (`PROJECT_SWITCH_SURVIVORS` : `agent` et
  `terminal`, ce dernier gardant sa session — PTY, dossier de travail, contenu
  affiché). **Distinction nette** : la FERMETURE d'un projet (`close_project`,
  `keepAgents=false`) ferme bien ses onglets et tue ses PTY — aucun processus
  orphelin, aucun onglet fantôme. Rien n'est persisté ni recréé pour autant : le
  comportement est « ça reste à l'écran », pas « ça revient après un
  redémarrage ». Verrous :
  `src/js/tous-les-onglets-restent-ouverts-au-changement-de-projet.test.js`
  (entrée n° 37 du registre) +
  `src/js/terminaux-restent-ouverts-au-changement-de-projet.test.js` (entrée n° 35)
  → [`docs/rapports/RAPPORT-tous-les-onglets-conserves.md`](docs/rapports/RAPPORT-tous-les-onglets-conserves.md).
- **Activation d'un onglet agent d'un autre projet (T3, 2026-08)** : au clic sur
  un onglet agent d'un projet non actif, `_activateTab` bascule d'abord le projet
  actif (`_activateProject` → `set_active_project` + resync), puis re-rend le chat
  (`renderMessageHistory`) et ré-écoute le canal RPC du projet cible
  (`tab.relistenRpc` → `bindRpcChannel(projectPath)`, le canal étant scopé par
  projet). Les boucles de resync sont évitées : `_activateProject` prélixe
  `window._pilotProjectPath` avant l'invoke, donc le listener `project_changed`
  (main.js) l'ignore. La délégation headless (A13) et `run_agents` ne sont pas
  affectées (elles passent par `_openAgent` avec le projet actif).
- **Restauration multi-projets (T4, 2026-08)** : `restoreTabs` restaure les vues
  agents (`list_agent_views`) de TOUS les projets ouverts (`list_open_projects`),
  pas seulement le projet actif — les onglets des projets non actifs sont créés
  scopés à leur projet (`switchTo=false`, `projectPath` explicite) sans basculer
  le projet actif. Respecte `agent_start_on_launch` et l'ordre persisté
  (`order_index`). Aucun onglet dupliqué (idempotence de `_openAgent`).
- **Réouverture de l'onglet agent par projet (corrigé 2026-08)** : la décision de
  rouvrir l'onglet agent au retour sur un projet était basée sur les onglets du
  projet **sortant** (bug `hadAgentTab = _closeAllTabs()`), pas sur le projet
  **cible** → un chat lancé sur un projet puis quitté n'était plus affiché au
  retour (le process pi parké continuait en arrière-plan, mais l'UI ne le
  rouvrait pas, d'où l'impression que l'agent « s'était arrêté »). Correctif :
  `saveTabSession` persiste désormais un flag `hadAgent` (l'onglet agent n'a pas
  de path et était exclu de `serializable`), et `restoreTabs` rouvre l'onglet
  agent de CE projet via `tabs.openFile(agentDisplayLabel(), "agent")` si ce
  flag est posé → la session parkée est reprise (`start_agent_session` →
  `resumed=true`) et la conversation réaffichée (`renderMessageHistory`).
  Corrige aussi la réouverture de l'agent au démarrage (`openProjectByPath`).

## 5. Points de vigilance / décisions

- **Adaptateur progressif (choisi)** : `project_path`/`watch_state`/`rpc_state`
  restent l'état du **projet actif** (les ~15 fonctions RPC et le watcher ne sont
  pas modifiées). `ProjectState.rpc` stocke les sessions **parkées** des projets
  inactifs (processus pi vivant). Pas de régression sur le cœur RPC.
- **Parking (vrai multi-agent)** : chaque projet ouvert garde son processus pi
  **vivant** en arrière-plan (parké). Un seul agent est « actif » (affiché) à la
  fois. Le coût en mémoire/CPU est proportionnel au nombre de projets ouverts.
  La session d'un projet fermé est tuée proprement.
- **Watcher** : un seul watcher actif (projet actif), relancé à chaque bascule.
  `ProjectState.watcher` est réservé (V2) pour N watchers simultanés.
- **Persistance** : la liste des projets ouverts + le projet actif sont sauvegardés
  dans la config et restaurés au démarrage (`restore_open_projects`).
- **Compatibilité** : le cas « 1 seul projet ouvert » se comporte exactement comme
  avant (rétro-compatibilité totale — `close_project` sans arg = fermer l'actif).
- `agent_sessions` (H2 V2) et `rpc_reviewer` restent globaux.

## 6. Mise en œuvre (implémentée)

1. **Backend** : `AppState` avec `projects: HashMap<String, ProjectState>` +
   `active_project` ; commandes `set_active_project`/`list_open_projects`/
   `get_active_project`/`restore_open_projects`/`park_agent_session`/
   `get_agent_event_channel` + `close_project(path?)` ; `open_project_shared`
   enregistre le projet et le rend actif. Helper `do_set_active_project` (réutilisé
   par le web).
2. **Persistance** : `open_projects` + `active_open_project` dans `AppConfig`,
   maintenus à l'ouverture/fermeture/bascule, restaurés au démarrage (`main.js`).
3. **Parking** : `park_agent_session` (processus pi vivant rangé dans `ProjectState.rpc`),
   reprise dans `start_agent_session` (sans `new_session`), canaux d'événements par
   projet (`project_event_channel`/`get_agent_event_channel`).
4. **Frontend afficheur** : barre « Projets en cours » toujours visible sous le
   bouton Projets de la sidebar (bascule au clic, fermeture ✕, projet actif en
   surbrillance) ; le dropdown « Récents » exclut les projets ouverts.
5. **État agent par projet** : parking de sessions (processus pi vivant par projet)
   + restauration des onglets par projet + re-rendu de l'historique
   (`renderMessageHistory`).
6. **Web-remote** : `GET /api/project` expose `open`/`active` ; nouvelle route
   `POST /api/project/select` (bascule le projet actif + redémarre l'agent si actif) ;
   UI web liste les projets ouverts avec sélection.
7. **Indicateur d'activité par projet (issue #13)** : chaque session projet est
   branchée sur un observateur d'événements RPC qui maintient une map d'activité
   (`AppState.agent_activity`, `agent_start` → occupé, `agent_settled` → libre) dans
   `rpc_manager.rs` (paramètre `observer` de `spawn_and_start`). La commande
   `get_project_agent_states()` retourne l'état de chaque projet ouvert ; la barre
   « Projets en cours » affiche une **pastille animée** par projet (frontend
   `_pollProjectActivities`, polling léger 2 s). Un agent **parké** (projet inactif)
   qui travaille en arrière-plan est donc visible. L'activité n'est remise à zéro
   que lorsqu'une session est **réellement arrêtée** (`do_stop_agent_session` ne
   reset que si `rpc_state` contenait une session) — jamais lors d'un simple
   **parking** (bascule de projet), sinon la pastille d'un agent qui travaille en
   arrière-plan s'éteindrait à tort. L'entrée est retirée à la fermeture du projet.
   - **Fenêtre de grâce anti-flicker** : en orchestration, chaque sous-tâche
     termine par un `agent_settled` (fin d'exécution) alors que le plan global
     continue. Pour éviter que la pastille n'oscille en « en attente » entre deux
     sous-tâches, un projet reste **occupé** tant que `busy` (non périmé) OU
     qu'une activité RPC récente (fenêtre de `ACTIVITY_GRACE_SECS`=15 s, basée sur
     `SessionActivity.updated`, rafraîchie par `ACTIVITY_EVENTS`) OU qu'un **outil
     est en cours** (`SessionActivity.tool_in_progress`, posé sur
     `tool_execution_start`, levé sur `tool_execution_end` et à l'arrêt) — voir
     l'observateur combiné (`anomaly::make_observer`, qui remplace l'ancien
     `make_project_activity_observer`) et `get_project_agent_states`. Un build ou
     une campagne de tests **silencieuse** garde donc la pastille allumée,
     **sans borne de temps** : sans cette règle, le projet passait « en attente »
     alors que l'agent travaillait encore. `reset_project_activity`
     (arrêt/fermeture) recule `updated` dans le passé et efface `tool_in_progress`
     pour sortir immédiatement de la grâce → « en attente ».
8. **Fuite de processus `plh.exe` à la fermeture de projet (issue #14)** :
   - `close_project` arrête désormais **aussi** la session reviewer (`rpc_reviewer`,
     `pi`/`plh.exe` séparé `--no-session`) en plus de la session principale et des
     sessions parkées — sinon un reviewer lancé en orchestration restait en mémoire.
   - **Invariant « pas de session orpheline dans `rpc_state` »** : `open_project_shared`
     et `do_set_active_project` parkent défensivement la session active du projet
     précédent (helper `park_previous_active_if_switching`) avant de changer le
     projet actif. Cela couvre le cas où le parking frontend échoue ou où un chemin
     backend (ex: web-remote) bascule sans parker — sinon la session d'un projet
     restait vivante hors de tout slot traçable et n'était jamais tuée à la fermeture
     de son projet. Le web-remote capture `was_active` **avant** la bascule pour
     conserver son redémarrage d'agent.
9. **Réouverture de l'onglet agent au retour sur un projet (corrigé 2026-08)** :
   l'onglet agent est désormais suivi par un flag `hadAgent` dans la session d'onglets
   persistée par projet (`saveTabSession`), et `restoreTabs` le rouvre automatiquement
   (`tabs.openFile(agentDisplayLabel(), "agent")`) → la session parkée est reprise et
   la conversation réaffichée au retour, garantissant un vrai fonctionnement parallèle
   multi-agents visible côté UI. Trois points étaient à corriger :
   - **`hadAgent` non persisté** : l'onglet agent n'ayant pas de path, il était exclu
     de `serializable` → ajout d'un flag `hadAgent` dans la session.
   - **Retour anticipé de `restoreTabs`** : la garde `if (tabs.length === 0) return`
     empêchait d'atteindre le bloc de réouverture quand le projet n'avait QUE son
     onglet agent (aucun onglet d'édition). `restoreTabs` gère désormais `hasTabs` et
     `hasAgent` indépendamment.
   - **Debounce global `scheduleSave` (course multi-projets)** : le timeout de
     sauvegarde capturait le `projectPath` à la planification. Si l'utilisateur ouvrait
     l'onglet agent de A puis basculait sur B (< 300 ms), le timeout réécrivait la
     session de A avec les onglets de B (et le `hadAgent` de B) → l'onglet agent de A
     disparaissait au retour. Le debounce sauvegarde désormais le projet ACTIF au
     moment du déclenchement (`window._pilotProjectPath`) ; la session d'un projet
     quitté reste celle écrite par `saveTabSession` lors de la bascule.
   - **Course async `_closeAllTabs` (cause racine immédiate)** : `closeTab` est async
     et retire l'onglet de `this.tabs` seulement à la fin de ses `await`. Sans attendre,
     la bascule lançait `restoreTabs` (qui rouvre l'onglet agent du projet entrant via
     `_openAgent`) AVANT que l'onglet agent du projet sortant soit réellement retiré →
     `_openAgent` trouvait cet onglet résiduel (le projet sortant) et faisait `switchTab`
     au lieu d'en créer un neuf → au retour, l'onglet agent « disparaissait ». `_closeAllTabs`
     est désormais `async` et attend `Promise.all` des `closeTab` (aux 3 appels :
     `openProjectByPath`, `_activateProject`, `closeProject`). En cas de bascule parkée,
     on passe `skipAgentStop` à la fermeture de l'onglet agent : l'agent parké n'est PAS
     arrêté (plus aucune commande `stop_agent_session` en vol qui pourrait, traitée après
     le `start_agent_session` du projet suivant, tuer la session parkée venue d'être
     reprise).

## 7. Verrou par projet (lecture partagée / modification exclusive)

Règle de coordination des missions sur un **même projet** — **jamais un verrou
global** : des projets différents ne se bloquent pas. Sur un même projet, les
missions de **lecture** peuvent tourner ensemble ; toute mission qui **modifie**
est **exclusive** (elle ne démarre pas tant que quelque chose tourne sur ce projet,
et rien ne démarre pendant qu'elle tourne). La nature se lit dans le drapeau
`readonly` du registre des agents (`run-policy.js` : `missionNature`,
`canStartMission`) ; le cadrage par projet est fait par l'appelant (`agents-bus.js`,
file d'exclusivité `exclusivity-queue.js`). Ce chantier a fermé les
**contournements** du verrou :

- **Porte Rust (prompts directs)** : `agents::ensure_agent_not_busy`
  (`AgentService::agent_process_busy`) refuse un prompt envoyé **directement** à
  une session `AgentProcess` vivante et occupée (`do_send_agent_process_prompt`),
  avec un **refus nommé et visible** (« l'agent … est déjà en train de travailler »)
  au lieu d'une seconde exécution concurrente. Les relances légitimes du bus
  (après `agent_end`, correction de boucle, reprise de troncature) passent : `busy`
  est retombé à `false` **avant** l'émission de l'événement au frontend. Un `busy`
  périmé (process figé au-delà de la grâce busy-stale) n'est pas exclusif.
- **Dépôt inter-projets différé (honnête)** : si le projet **cible** a déjà un
  agent qui travaille réellement (`anomaly::project_has_working_agent`, chemins
  brut et normalisé testés), `interproject_handoff` **écrit quand même** le fichier
  de handoff (jamais perdu) mais **ne lance aucune exécution** : la réponse porte
  `deferred: true` + un message explicite, affiché en **avertissement** (« tâche
  déposée mais non lancée ») au lieu d'un faux succès. Le message **dit ce qu'il
  faut faire pour reprendre** : demander à l'agent du projet cible de lire le
  fichier déposé, ou relancer le dépôt quand le projet est libre.
- **Rejeu périodique de la file (demande jamais perdue tant que l'application tourne)** :
  à chaque mise en file d'une demande de délégation (`super-agent.js`), un
  déclencheur de rejeu est armé (`armDelegationQueueReplay`, sonde périodique 15 s).
  `replayDelegationQueueForProject` sonde l'**activité réelle** de l'agent cible
  (`isRunStillActive`, pas l'état local `busy` qui peut être périmé) et transmet la
  tête de file seulement si l'agent est réellement libre ; sonde en échec →
  **fail-closed**, la demande reste en file. Le rejeu se réarme dès qu'il **reste**
  une demande (succès ou échec), pas seulement en cas d'échec : une passe réussie
  ne retire qu'une demande, les suivantes gardent donc un déclencheur. Les files
  (missions et délégations) vivent **en mémoire** : un redémarrage de l'application
  les vide.
- **Fin de run (ne jamais annoncer une fin qui peut reprendre)** : `agent_end`
  n'est pas forcément terminal. `shouldFinalizeOnAgentEnd` (`agent-hardening.js`)
  n'accepte de clôturer le suivi d'un agent délégué que si l'événement est terminal
  (`isTerminal` ≠ false) **et** sans relance (`willRetry !== true`) ; sinon les
  buffers sont réarmés et le suivi attend le prochain `agent_end` ou l'`agent_settled`
  final (run totalement terminée — filet « zéro perte », idempotent). Sans cette
  règle, un faux « terminé » était annoncé pendant que l'agent relançait (erreur
  transitoire, troncature, compaction, continuation).

---

## 7 bis. Verrou orphelin : libération autonome et levée à la demande (mission 380)

Le verrou de run (`busState.runs[clé].runState`) vit **en mémoire** (aucun
fichier). Sa libération ne dépend plus d'un déclencheur extérieur :

- **Balayage périodique auto-réparant** : `sweepOrphanRunLocks()`
  (`agents-bus.js`, toutes les `RUN_LOCK_SWEEP_MS = 30 s`, armé à
  `initAgentsBus`, désarmé à `destroyAgentsBus`) applique le chien de garde
  existant `releaseStuckRunLockForKey` aux runs du projet — ses portes restent la
  seule autorité (`noActive`, `residualParallel`, `ghosts`, `orphanQueue`), avec
  son **plancher d'inactivité** et sa **double mesure**. Une run plus jeune que
  `RUN_LOCK_SWEEP_START_GRACE_MS` (60 s) n'est jamais examinée. Une run restée
  en `stopping` au-delà de cette grâce ne porte plus de travail utile, mais
  deux garde-fous passent **avant** toute libération : des **demandes en file**
  ne sont jamais abandonnées (la run est réarmée puis drainée, le verrou est
  conservé tant que la file vit) et une **session du projet qui travaille
  encore** conserve le verrou (borne « busy-stale » de 25 min : aucun blocage à
  vie).
- **Diagnostic et levée manuels** : `getProjectRunLockInfo(project)` et
  `forceReleaseProjectRunLock(project)`, exposés dans la discussion de l'agent
  par `/verrou` et `/verrou libere` (jamais transmis au moteur). La levée forcée
  résout le sink de chaque mission suivie et purge les réservations du projet.
- **Commande manuelle jamais condamnée par un orphelin** :
  `canSendManualCommandAsync(project, isRunInProgress, isAgentBusy,
  releaseStaleLock)` tente une levée ciblée **avant** de refuser, puis
  re-décide ; le refus n'est affiché que si le blocage est réel. Le rappel
  `releaseOrphanRunLock` est **exporté par le bus** (définition unique) et passé
  par **les cinq** points d'entrée de commande manuelle (`agent-pi.js` ×3,
  `sidebar.js`, `prompt-builder.js`) — un test de source (PREUVE 7) échoue si un
  site repasse trois arguments.
- **Côté Rust, garde de vivacité** : `get_project_agent_states` croise `busy`
  avec `AgentService::project_has_alive_session` (règle pure
  `project_busy_with_liveness`). Une activité marquée occupée **sans aucune
  session vivante** du projet est un orphelin (agent mort silencieusement) : elle
  ne bloque plus ni la commande manuelle ni la file. Le moniteur d'anomalie
  purgeait les états fantômes du registre et de la carte d'anomalie, pas
  `agent_activity` — ce croisement ferme ce trou.

Non-régressions : `src/js/verrou-orphelin.test.js` (agent mort, arrêt
utilisateur, agent sain jamais coupé, commande manuelle, voir/lever, armement
réel du balayage — PREUVE 6 —, les cinq points d'entrée — PREUVE 7 —, arrêt
jamais terminé avec file et travail vivant — PREUVE 8) et, côté Rust,
`project_busy_with_liveness_requires_a_live_session` plus les trois cas de
`AgentService::project_has_alive_session` (aucune session, session morte,
session vivante).

---

<!-- HELP:multiprojets -->
## Projets multiples (multi-projets)

Pilot peut ouvrir **plusieurs projets en même temps** dans la même fenêtre et
basculer entre eux sans fermer l'application. Chaque projet garde **son agent
(pi/plh) actif en arrière-plan**, ses onglets et sa discussion.

- **Ouvrir** : sélecteur de projet en haut de la barre latérale → « Projets en cours ».
  La liste des projets ouverts est **conservée au redémarrage** (rouverte
automatiquement avec le projet actif).
- **Voir / basculer** : les projets ouverts sont listés **sous le bouton Projets**
  (toujours visibles, **projet actif en surbrillance avec une coche ✓**). Cliquer sur
  un projet → Pilot
  bascule l'affichage et **aucun onglet ne se ferme** : ceux que vous aviez
  ouverts (fichier, PDF, image, terminal, chat…) restent à l'écran, tels quels,
  et les onglets propres au projet ciblé sont **rouverts en plus**. Seule la
  fermeture d'un onglet (sa croix) le ferme ; fermer le **projet**, lui, ferme
  bien ses onglets.
- **Fermer** : bouton ✕ à droite d'un projet → son agent est **mis en pause**
  (il n'est **pas tué**) et reprend en revenant sur le projet. Fermer un projet,
  basculer ou en ouvrir un autre **n'arrête jamais un agent en cours** — y compris
  les agents des autres projets ouverts (qui continuent en arrière-plan).
- **Agent par projet** : chaque projet a **sa propre session d'agent** (processus
pi/plh dédié, vivant en arrière-plan). En revenant sur un projet, l'agent reprend
exactement là où il en était (contexte et historique préservés).
- **Indicateur d'activité** : une pastille à côté de chaque projet de la barre
« Projets en cours » indique si **son agent travaille** (animée) ou **est en
attente**. Un projet inactif dont l'agent réfléchit en arrière-plan est donc visible.
- **Accès distant** : depuis le mode remote, la liste des projets ouverts est
visible et on peut basculer de projet (route `/api/project/select`).

**Un verrou de projet n'est jamais laissé fermé** : si un agent meurt sans
signaler sa fin (plantage, processus tué), si une tâche échoue ou est arrêtée,
le projet redevient **libre de lui-même** — au plus tard deux à trois minutes —
sans redémarrer Pilot. Une mission dont l'agent travaille réellement n'est
**jamais** interrompue au passage, et le message « ⏳ Une tâche d'agents est déjà
en cours sur ce projet » ne s'affiche que si du travail est vraiment en cours.
Si un blocage persiste, tapez **`/verrou`** dans la discussion de l'agent pour
voir l'état du verrou du projet, puis **`/verrou libere`** pour le lever. Ces
deux commandes ne sont pas envoyées au moteur.
<!-- /HELP:multiprojets -->
