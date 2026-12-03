// sidebar.js - Barre latérale : explorateur de projet + arborescence

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open, confirm } from "@tauri-apps/plugin-dialog";
import { updateFileList } from "./file-list.js";
import { exportMarkdownToPdf } from "./pdf-export.js";
import { exportMarkdownToHtml } from "./html-export.js";
import { convertPdfToMd } from "./pdf-to-markdown.js";
import { agentDisplayLabel, agentDisplayPhrase } from "./backend-info.js";
import { openGitDiffModal } from "./diff-view.js";
import { restoreTabs, saveTabSession } from "./session-persistence.js";
import { shouldCloseTab } from "./tab-scoping.js";
import { showLoading, hideLoading } from "./loading.js";
import { refreshIcons, setIcon, setIconText } from "./icons.js";
import { loadModelAliases } from "./agent-pi.js";
import { switchToSuperAgent, isProjectAgentBusy } from "./super-agent.js";
import { projectGdsInfo } from "./gds-status.js";
import { toastError, toastSuccess, toastInfo, toastWarning } from "./toast.js";
// Verrou par projet : « Envoyer à l'agent » est une commande manuelle (elle
// peut modifier le projet) → même politique d'admission que le chat.
import { canSendManualCommandAsync, manualCommandBlockedMessage } from "./run-policy.js";
import { isRunInProgress, releaseOrphanRunLock } from "./agents-bus.js";
// REPLI AU SURVOL du bloc de menus du bas (LOT 1 de
// `RAPPORT-conception-repli-menus-bas.md`) : module pur de decision + attache des
// ecouteurs (souris, clavier, mouvement reduit). Aucun noeud de la page n'est
// ajoute ou retire : seule la HAUTEUR du cadre change.
import { initRepliMenusBas } from "./sidebar-footer-fold.js";

// Mapping extension → Lucide icon name (kebab-case) for file type icons.
// Rendu via <i data-lucide="..."> dans l'arbre (cf. icons.js / refreshIcons).
const FILE_ICONS = {
  // Markdown & prose
  '.md': 'file-text', '.mdx': 'file-text', '.markdown': 'file-text',
  '.txt': 'file-text', '.rtf': 'file-text',
  // PDF & office docs
  '.pdf': 'file-text',
  '.doc': 'file-text', '.docx': 'file-text', '.odt': 'file-text',
  '.ppt': 'file-text', '.pptx': 'file-text', '.odp': 'file-text',
  '.xls': 'file-spreadsheet', '.xlsx': 'file-spreadsheet', '.ods': 'file-spreadsheet',
  '.csv': 'file-spreadsheet', '.tsv': 'file-spreadsheet',
  // Web markup
  '.html': 'globe', '.htm': 'globe', '.xhtml': 'globe',
  // Styles / design
  '.css': 'palette', '.scss': 'palette', '.sass': 'palette', '.less': 'palette', '.styl': 'palette', '.pcss': 'palette',
  // JS / TS family
  '.js': 'file-code', '.mjs': 'file-code', '.cjs': 'file-code', '.jsx': 'file-code',
  '.ts': 'file-code-2', '.tsx': 'file-code-2', '.mts': 'file-code-2', '.cts': 'file-code-2',
  // Web frameworks
  '.vue': 'file-code', '.svelte': 'file-code', '.astro': 'file-code',
  // General-purpose programming languages (Lucide has no brand logos)
  '.py': 'file-code', '.pyw': 'file-code', '.pyi': 'file-code',
  '.rb': 'file-code', '.php': 'file-code', '.go': 'file-code', '.java': 'file-code',
  '.kt': 'file-code', '.kts': 'file-code', '.swift': 'file-code',
  '.c': 'file-code', '.cpp': 'file-code', '.cc': 'file-code', '.cxx': 'file-code',
  '.h': 'file-code', '.hpp': 'file-code', '.hh': 'file-code', '.rs': 'file-code',
  '.lua': 'file-code', '.r': 'file-code', '.dart': 'file-code', '.scala': 'file-code', '.clj': 'file-code',
  // Shell / terminal scripts
  '.sh': 'file-terminal', '.bash': 'file-terminal', '.zsh': 'file-terminal',
  '.fish': 'file-terminal', '.ps1': 'file-terminal', '.psm1': 'file-terminal',
  '.bat': 'file-terminal', '.cmd': 'file-terminal',
  // Structured data / config
  '.json': 'file-json', '.jsonc': 'file-json', '.json5': 'file-json',
  '.yaml': 'braces', '.yml': 'braces',
  '.toml': 'settings', '.ini': 'settings', '.cfg': 'settings', '.conf': 'settings', '.properties': 'settings',
  '.xml': 'file-code',
  // Git / tooling config (dotfiles with a single leading point)
  '.gitignore': 'file-cog', '.gitattributes': 'file-cog', '.gitmodules': 'file-cog', '.gitconfig': 'settings',
  '.editorconfig': 'settings',
  '.npmrc': 'settings', '.prettierrc': 'settings', '.eslintrc': 'settings',
  '.babelrc': 'settings', '.nvmrc': 'settings', '.rustfmt': 'settings',
  '.dockerignore': 'box',
  '.htaccess': 'file-cog',
  // Secrets / keys / certs
  '.env': 'file-key',
  '.pem': 'file-key', '.key': 'file-key', '.secret': 'file-key',
  '.p12': 'file-key', '.pfx': 'file-key', '.crt': 'file-key', '.cer': 'file-key', '.pub': 'file-key',
  // Images
  '.png': 'file-image', '.jpg': 'file-image', '.jpeg': 'file-image', '.gif': 'file-image',
  '.webp': 'file-image', '.bmp': 'file-image', '.ico': 'file-image',
  '.tif': 'file-image', '.tiff': 'file-image', '.avif': 'file-image',
  '.svg': 'file-image',  // vector but rendered as image
  // Audio
  '.mp3': 'file-audio', '.wav': 'file-audio', '.ogg': 'file-audio', '.flac': 'file-audio',
  '.aac': 'file-audio', '.m4a': 'file-audio', '.opus': 'file-audio', '.wma': 'file-audio',
  // Video
  '.mp4': 'file-video', '.mkv': 'file-video', '.webm': 'file-video', '.mov': 'file-video',
  '.avi': 'file-video', '.m4v': 'file-video', '.wmv': 'file-video',
  // Archives
  '.zip': 'file-archive', '.tar': 'file-archive', '.gz': 'file-archive', '.tgz': 'file-archive',
  '.rar': 'file-archive', '.7z': 'file-archive', '.bz2': 'file-archive', '.xz': 'file-archive', '.zst': 'file-archive',
  // Binaries / executables
  '.exe': 'binary', '.dll': 'binary', '.so': 'binary', '.dylib': 'binary',
  '.bin': 'binary', '.o': 'binary', '.obj': 'binary', '.class': 'binary', '.wasm': 'binary',
  // Database
  '.db': 'database', '.sqlite': 'database', '.sqlite3': 'database', '.sql': 'database', '.db3': 'database',
  // Logs / diffs / lock
  '.log': 'file-clock',
  '.diff': 'file-diff', '.patch': 'file-diff',
  '.lock': 'file-lock',
};

// Files matched by full name (no extension, or multi-dot names whose last
// segment isn't meaningful). Checked BEFORE extension lookup so that e.g.
// ".env.local" resolves to "file-key" instead of the unknown ".local".
const FILE_NAMES = {
  // Build / orchestration
  'dockerfile': 'box',
  'makefile': 'wrench', 'gnumakefile': 'wrench',
  'cmakelists.txt': 'wrench',
  // Project meta
  'readme': 'file-text', 'license': 'scroll-text', 'licence': 'scroll-text',
  'changelog': 'file-text', 'authors': 'file-text', 'contributors': 'file-text',
  'codeowners': 'settings',
  // Multi-dot env files (lastIndexOf('.') would match ".local", ".production", etc.)
  '.env.local': 'file-key', '.env.production': 'file-key', '.env.development': 'file-key',
  '.env.staging': 'file-key', '.env.test': 'file-key', '.env.example': 'file-key',
  '.env.default': 'file-key',
};

/**
 * Returns the Lucide icon name (kebab-case) for a given file name.
 * Resolution order: full name (FILE_NAMES) → extension (FILE_ICONS) → default "file".
 * @param {string} fileName
 * @returns {string} kebab-case Lucide icon name; default "file".
 */
function getFileIcon(fileName) {
  const lower = fileName.toLowerCase();
  if (FILE_NAMES[lower]) return FILE_NAMES[lower];
  const dotIdx = lower.lastIndexOf('.');
  if (dotIdx === -1) return 'file';
  const ext = lower.substring(dotIdx);
  return FILE_ICONS[ext] || 'file';
}

// Map icône Lucide -> catégorie sémantique (utilisée pour la coloration CSS).
// Les icônes non listées tombent dans la catégorie "default" (couleur neutre).
const ICON_CATEGORY = {
  'folder': 'folder', 'folder-open': 'folder',
  'file-text': 'doc',
  'scroll-text': 'doc',
  'file-code': 'code', 'file-code-2': 'code',
  'file-json': 'data', 'braces': 'data', 'file-spreadsheet': 'data',
  'file-cog': 'config', 'settings': 'config',
  'file-lock': 'secret', 'file-key': 'secret',
  'file-image': 'image',
  'file-audio': 'media', 'file-video': 'media',
  'file-archive': 'archive',
  'binary': 'binary',
  'database': 'database',
  'file-clock': 'diag', 'file-diff': 'diag',
  'globe': 'web',
  'file-terminal': 'terminal',
  'palette': 'style',
  'box': 'build', 'wrench': 'build',
};

/**
 * Returns the semantic category for a Lucide icon name (kebab-case).
 * Used to apply a colored class ("icon-cat-<cat>") on the icon wrapper span.
 * @param {string} iconName
 * @returns {string} category slug; default "default".
 */
function iconCategory(iconName) {
  return ICON_CATEGORY[iconName] || 'default';
}

class Sidebar {
  constructor(tabsManager) {
    this.tabs = tabsManager;
    this.treeContainer = document.getElementById("file-tree");

    this.btnOpen = document.getElementById("btn-open-project");
    this.dropdown = document.getElementById("projects-dropdown");
    this.ddNewProject = document.getElementById("dd-new-project");
    this.ddAddGdsProject = document.getElementById("dd-add-gds-project");
    this.ddRecentList = document.getElementById("dd-recent-list");
    this.openProjectsBar = document.getElementById("open-projects-bar");
    this.ddCloseProject = document.getElementById("dd-close-project");
    this.ddCloseSeparator = document.getElementById("dd-close-separator");
    this.contextMenu = document.getElementById("context-menu");
    this.ctxPreview = document.getElementById("ctx-preview");
    this.ctxPreviewCsv = document.getElementById("ctx-preview-csv");
    this.ctxExportPdf = document.getElementById("ctx-export-pdf");
    this.ctxExportHtml = document.getElementById("ctx-export-html");
    this.ctxOpenBrowser = document.getElementById("ctx-open-browser");
    this.ctxSendAgent = document.getElementById("ctx-send-agent");
    this.ctxAddPromptBuilder = document.getElementById("ctx-add-prompt-builder");
    this.ctxCreateFile = document.getElementById("ctx-create-file");
    this.ctxRename = document.getElementById("ctx-rename");
    this.ctxDelete = document.getElementById("ctx-delete");
    this.ctxCreateFolder = document.getElementById("ctx-create-folder");
    this.ctxCreateMd = document.getElementById("ctx-create-md");
    this.ctxGitDiff = document.getElementById("ctx-git-diff");
    this.contextMenuPath = null;
    this.contextMenuIsDir = false;
    this.treeData = null; // FileNode racine
    this.filterInput = document.getElementById("tree-filter");
    this.filterWrapper = document.getElementById("tree-filter-wrapper");
    this.filterQuery = "";
    this.unlistenFileChange = null;
    this._forceExpandPaths = new Set();
    this._rebuildTimer = null; // Timer de debounce pour _rebuildTree
    this._rebuildPending = false; // Un rebuild est-il déjà en cours ?
    this.favoritesSection = document.getElementById("favorites-section");
    this.favorites = [];
    // ── Git intégré (C1) : statut par fichier + dossiers « dirty » ──
    this.gitStatus = null; // { is_repo, entries }
    this.gitByAbs = new Map(); // absPath -> { letter, cls, code }
    this.gitDirtyDirs = new Set(); // absPath de dossiers contenant un fichier modifié


    // Filtre de l'arborescence
    this.filterInput.addEventListener("input", () => {
      this.filterQuery = this.filterInput.value.trim();
      this._renderTree();
    });

    // Raccourci Ctrl+P pour focus le filtre
    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "p" && !this.filterWrapper.classList.contains("hidden")) {
        e.preventDefault();
        this.filterInput.focus();
        this.filterInput.select();
      }
    });

    // Issue #13 : indicateur d'activité par projet (barre « Projets en cours »).
    // SUPPRIMÉ (T6) : l'indicateur d'activité est désormais l'UNIQUE cercle en
    // haut à droite (agent-activity.js). Le poll 2s de get_agent_supervision est
    // géré par ce module.

    // Une action GDS sur un projet (activation, retrait, configuration,
    // vérification de liaison) change le suffixe affiché dans la barre « Projets
    // en cours » : on la redessine à la demande. Aucun état n'est mémorisé, le
    // suffixe reste recalculé depuis `gds_connection_status`.
    document.addEventListener("pilot-gds-changed", () => {
      this._renderOpenProjectsBar();
    });
  }

  async init() {
    // Séparateur sidebar draggable + persistance
    this._initSidebarResize();

    // LOT 3 de la presentation : le menu « Autres outils » du bas de la colonne
    // (les trois sous-onglets Projet / Vues / Assistant ont disparu : les quatre
    // lignes du bloc sont toujours visibles et le menu porte le reste).
    this._initProjectFooterMenu();

    // REPLI AU SURVOL des menus du bas (LOT 1 de
    // `RAPPORT-conception-repli-menus-bas.md`) : branche APRES le menu, dont il
    // utilise la reference de fermeture (§ 5.4) pour ne jamais rogner un menu
    // ouvert.
    this._repliMenusBas = initRepliMenusBas({
      fermerMenuAutresEcrans: this._fermerMenuAutresEcrans,
    });

    // Bouton Projets → toggle dropdown
    this.btnOpen.addEventListener("click", (e) => {
      e.stopPropagation();
      this._toggleProjectsDropdown();
    });

    // Dropdown : Nouveau projet
    this.ddNewProject.addEventListener("click", () => {
      this._hideProjectsDropdown();
      this.openProject();
    });

    // Dropdown : Ajouter un projet depuis le GDS (modale chargée à la demande)
    this.ddAddGdsProject.addEventListener("click", async () => {
      this._hideProjectsDropdown();
      try {
        const { openProjectFromGds } = await import("./gds-menu.js");
        await openProjectFromGds(this);
      } catch (e) {
        console.error("Erreur ouverture modale « Ajouter un projet depuis le GDS » :", e);
      }
    });

    // Dropdown : Fermer le projet
    this.ddCloseProject.addEventListener("click", () => {
      this._hideProjectsDropdown();
      this.closeProject();
    });

    // Fermer le dropdown au clic extérieur
    document.addEventListener("click", (e) => {
      if (!this.dropdown.classList.contains("hidden")) {
        this._hideProjectsDropdown();
      }
      this.hideContextMenu();
    });

    // Menu contextuel
    this.ctxPreviewCsv.addEventListener("click", () => {
      if (this.contextMenuPath && !this.contextMenuIsDir) {
        this.tabs.openFile(this.contextMenuPath, "csv");
      }
      this.hideContextMenu();
    });

    this.ctxPreview.addEventListener("click", () => {
      if (this.contextMenuPath && !this.contextMenuIsDir) {
        this.tabs.openFile(this.contextMenuPath, "preview");
      }
      this.hideContextMenu();
    });

    this.ctxExportPdf.addEventListener("click", async () => {
      if (!this.contextMenuPath || this.contextMenuIsDir) return;
      const mdPath = this.contextMenuPath;
      this.hideContextMenu();
      await exportMarkdownToPdf(mdPath);
    });

    this.ctxExportHtml.addEventListener("click", async () => {
      if (!this.contextMenuPath || this.contextMenuIsDir) return;
      const mdPath = this.contextMenuPath;
      this.hideContextMenu();
      await exportMarkdownToHtml(mdPath);
    });

    this.ctxOpenBrowser.addEventListener("click", async () => {
      if (!this.contextMenuPath || this.contextMenuIsDir) return;
      try {
        await invoke("open_in_browser", { path: this.contextMenuPath });
      } catch (err) {
        toastError("Erreur : " + err);
      }
      this.hideContextMenu();
    });

    this.ctxSendAgent.addEventListener("click", async () => {
      if (!this.contextMenuPath || this.contextMenuIsDir) return;
      const targetPath = this.contextMenuPath;
      const isDir = this.contextMenuIsDir;
      this.hideContextMenu();
      // POINT B1 : ce chemin appelait `invoke("send_agent_prompt")` en direct,
      // sans consulter la politique d'admission → il contournait le verrou par
      // projet. Refus VISIBLE (toast), envoi bloqué (rien n'est envoyé).
      // Mission 380bis : la levée ciblée d'un verrou ORPHELIN est tentée AVANT le
      // refus (même rappel que le chat et le Prompt Builder).
      if (!(await canSendManualCommandAsync(window._pilotProjectPath || ".", isRunInProgress, isProjectAgentBusy, releaseOrphanRunLock))) {
        toastWarning(manualCommandBlockedMessage());
        return;
      }
      try {
        await this.tabs.openFile(agentDisplayLabel(), "agent");
        await new Promise((resolve) => setTimeout(resolve, 500));
        const message = isDir
          ? `Analyse le contenu du dossier \`${targetPath}\` et donne-moi un résumé.`
          : `Regarde le fichier \`${targetPath}\` et dis-moi ce que tu en penses.`;
        await invoke("send_agent_prompt", { message });
      } catch (err) {
        toastError(`Erreur ${agentDisplayPhrase()} : ` + err);
      }
    });

    this.ctxAddPromptBuilder.addEventListener("click", async () => {
      if (!this.contextMenuPath || this.contextMenuIsDir) return;
      const path = this.contextMenuPath;
      this.hideContextMenu();

      // Ouvrir le Prompt Builder s'il n'est pas déjà ouvert
      if (window._pilotTabs) {
        const existing = window._pilotTabs.tabs.find(t => t.mode === "prompt-builder");
        if (!existing) {
          await window._pilotTabs.openFile("Prompt Builder", "prompt-builder");
          // Attendre l'initialisation pour que l'écouteur d'événement soit en place
          await new Promise(r => setTimeout(r, 300));
        } else {
          window._pilotTabs.switchTab(existing.id);
        }
      }

      // Émettre un événement pour que le Prompt Builder ajoute ce fichier
      document.dispatchEvent(new CustomEvent("prompt-builder-add-file", { detail: { path } }));
    });

    this.ctxRename.addEventListener("click", () => {
      this._handleRename();
      this.hideContextMenu();
    });

    this.ctxCreateFile.addEventListener("click", () => {
      this._handleCreateFile();
      this.hideContextMenu();
    });

    this.ctxDelete.addEventListener("click", () => {
      this._handleDelete();
      this.hideContextMenu();
    });

    this.ctxCreateFolder.addEventListener("click", () => {
      this._handleCreateFolder();
      this.hideContextMenu();
    });

    this.ctxCreateMd.addEventListener("click", async () => {
      if (!this.contextMenuPath || this.contextMenuIsDir) return;
      const pdfPath = this.contextMenuPath;
      this.hideContextMenu();
      try {
        const mdPath = await convertPdfToMd(pdfPath);
        // Le watcher détectera la création du fichier et rafraîchira l'arbre
      } catch (err) {
        toastError("Erreur conversion PDF \u2192 Markdown : " + err);
      }
    });

    this.ctxFavorite = document.getElementById("ctx-favorite");
    this.ctxFavorite.addEventListener("click", () => {
      if (this.contextMenuPath) {
        this.toggleFavorite(this.contextMenuPath);
      }
      this.hideContextMenu();
    });

    // Git diff (C1) : ouvre la modale de diff visuel vs version commitée.
    if (this.ctxGitDiff) {
      this.ctxGitDiff.addEventListener("click", async () => {
        const path = this.contextMenuPath;
        this.hideContextMenu();
        if (!path) return;
        try {
          const res = await invoke("git_diff_file", { path });
          const name = path.replace(/\\/g, "/").split("/").pop() || path;
          openGitDiffModal({
            before: res.before,
            after: res.after,
            title: name,
            subtitle: res.tracked ? "vs HEAD" : "fichier non suivi (nouveau)",
          });
        } catch (e) {
          toastError("Diff Git indisponible : " + e);
        }
      });
    }

    document.addEventListener("click", () => this.hideContextMenu());

    // Écouter les changements de fichiers
    this.unlistenFileChange = await listen("file-change", (event) => {
      this._handleFileChange(event.payload);
    });
  }

  async openProjectByPath(folderPath) {
    // Sauvegarder la session du projet courant AVANT de fermer ses onglets :
    // contrairement à _activateProject, ce chemin (📁 nouveau dossier / liste des
    // récents) ne la sauvait pas → un projet quitté ici gardait un flag `hadAgent`
    // obsolète et son onglet agent n'était pas restauré au retour.
    const cur = window._pilotProjectPath;
    if (cur && cur !== folderPath) {
      await saveTabSession(this.tabs, cur);
    }
    // Fermer les onglets du projet précédent (sans confirmation pour l'agent).
    // Multi-projets (T2) : keepAgents=true → AUCUN onglet n'est fermé à la bascule
    // (décision 579) : les onglets agents restent ouverts (scopés par projet), et
    // les fichiers, PDF, images, CSV et terminaux ouverts traversent la bascule
    // (décision unique `shouldCloseTab`).
    await this._closeAllTabs(false, true);

    // Stocker le chemin du projet pour la résolution des images
    window._pilotProjectPath = folderPath;
    // Notifier le badge 🔒 (H7 : projet sensible) — agent-pi.js écoute cet événement
    document.dispatchEvent(new CustomEvent("pilot-project-sensitivity", { detail: { path: folderPath } }));

    // Synchronisation automatique à l'ouverture d'un projet GDS (Évol 3) :
    // fetch/pull sans écrasement. RÈGLE fail-open : feu-et-oubli NON bloquant —
    // si la sync échoue (GDS indisponible), on NOTIFIE mais on n'empêche jamais
    // l'ouverture ni la lecture (on évite uniquement d'écraser). Le verrou global
    // projet a été supprimé (refonte GDS, L6) : l'ouverture ne verrouille plus.
    (async () => {
      let gstate;
      try {
        gstate = await isProjectGds(folderPath);
      } catch (_) {
        gstate = "not_configured";
      }
      if (gstate !== "connected") return; // non-GDS : rien à synchroniser
      try {
        await invoke("gds_sync_project", { project: folderPath });
      } catch (e) {
        // Fail-open impératif : signaler sans jamais bloquer l'ouverture.
        toastError("Synchronisation GDS non bloquante : " + String(e));
      }
    })();

    // Recharger les alias de modèles (model-switch.json)
    loadModelAliases();

    showLoading("Chargement du projet…");
    try {
      const [tree, gitStatus] = await Promise.all([
        invoke("open_project_path", { path: folderPath }),
        invoke("git_status").catch(() => null),
      ]);
      this.treeData = tree;
      this.gitStatus = gitStatus || { is_repo: false, entries: {} };
      this._rebuildGitMaps();
      const name = folderPath.replace(/\\/g, "/").split("/").pop() || folderPath;
      this._renderTree();
      this._loadFavorites();
      this._showProjectButtons();
      this._renderOpenProjectsBar();
      // Nom donne au systeme (Q2 du document de la barre de fenetre) :
      // exactement « Pilot », sans le chemin du projet. Le nom du dossier
      // reste lisible dans la barre « Projets en cours ».
      invoke("set_window_title", { title: "Pilot" }).catch(() => {});

      // Restaurer les onglets de la session précédente (restoreTabs rouvre aussi
      // l'onglet agent de CE projet si la session persistée en avait un).
      restoreTabs(this.tabs, folderPath);
      toastSuccess("Projet ouvert : " + name);
      // Issue #46 : une fois le projet entièrement chargé, basculer sur l'onglet
      // Assistant (🧭) si celui-ci est ouvert (assistant activé). Ne force rien
      // si l'utilisateur n'utilise pas l'assistant.
      switchToSuperAgent();
    } catch (e) {
      toastError("Erreur ouverture projet : " + e);
    } finally {
      hideLoading();
    }
  }

  /// Resync visuel suite à un changement de projet initié à distance (web). Le
  /// backend a déjà mis à jour project_path + watcher et (depuis le web) redémarré
  /// pi sur le nouveau cwd ; on recharge l'UI (arborescence, titre, favoris, alias
  /// modèles) sans rappeler open_project_path (réemmettrait project_changed →
  /// boucle) et sans toucher à pi ni aux onglets.
  async resyncProjectFromRemote(path) {
    window._pilotProjectPath = path;
    try {
      const [tree, gitStatus] = await Promise.all([
        invoke("refresh_tree"),
        invoke("git_status").catch(() => null),
      ]);
      this.treeData = tree;
      this.gitStatus = gitStatus || { is_repo: false, entries: {} };
      this._rebuildGitMaps();
      this._renderTree();
      this._loadFavorites();
      this._showProjectButtons();
      await this._renderOpenProjectsBar();
      loadModelAliases();
      // Meme nom qu'apres une ouverture locale (Q2) : jamais le chemin.
      invoke("set_window_title", { title: "Pilot" }).catch(() => {});
    } catch (e) {
      console.warn("[remote] resync projet distant échoué :", e);
    }
  }

  async openProject() {
    try {
      const folder = await open({ directory: true, multiple: false });
      if (!folder) return; // Annulé
      await this.openProjectByPath(folder);
    } catch (e) {
      console.error("Erreur ouverture projet:", e);
    }
  }

  // ── Git intégré (C1) ──
  // Charge le statut Git du projet (CLI `git status --porcelain`). Résultat mis
  // en cache dans `this.gitStatus` ; les maps `gitByAbs`/`gitDirtyDirs` sont
  // reconstruites pour le rendu. À appeler après chaque rebuild de l'arbre.
  async _loadGitStatus() {
    try {
      this.gitStatus = await invoke("git_status");
    } catch (e) {
      this.gitStatus = { is_repo: false, entries: {} };
    }
    this._rebuildGitMaps();
  }

  // Reconstruit `gitByAbs` (absPath -> badge) et `gitDirtyDirs` (Set absPath
  // dossier) depuis `this.gitStatus.entries` (chemins relatifs au cwd projet).
  _rebuildGitMaps() {
    this.gitByAbs = new Map();
    this.gitDirtyDirs = new Set();
    const root = this.treeData ? this.treeData.path : window._pilotProjectPath;
    if (!this.gitStatus || !this.gitStatus.is_repo || !root) return;
    const entries = this.gitStatus.entries || {};
    const normSep = (p) => p.replace(/\\/g, "/");
    const joinNorm = (base, rel) => {
      const r = normSep(rel);
      // Le relPath Git utilise '/'. On reconstitue l'absolu via le root.
      let abs = normSep(base) + "/" + r;
      // Nettoyer les doubles slash éventuels.
      abs = abs.replace(/\/+/g, "/");
      return abs;
    };
    for (const [relPath, code] of Object.entries(entries)) {
      const abs = joinNorm(root, relPath);
      this.gitByAbs.set(abs, this._gitBadgeFor(code));
      // Marquer chaque dossier ancêtre comme « dirty ».
      const parts = normSep(relPath).split("/");
      parts.pop(); // retirer le nom de fichier
      let acc = normSep(root);
      for (const seg of parts) {
        acc = acc + "/" + seg;
        this.gitDirtyDirs.add(acc.replace(/\/+/g, "/"));
      }
    }
  }

  // Déduit le badge (lettre + classe CSS) depuis un code porcelain v1 `XY`.
  _gitBadgeFor(code) {
    if (!code || code === "??") return { letter: "?", cls: "git-badge-untracked", code };
    const x = code[0];
    const y = code[1];
    if (x === "D" || y === "D") return { letter: "D", cls: "git-badge-deleted", code };
    if (x === "A") return { letter: "A", cls: "git-badge-staged", code };
    if (x === "R" || x === "C") return { letter: x, cls: "git-badge-staged", code };
    if (x !== " " && x !== "?") return { letter: "M", cls: "git-badge-staged", code };
    return { letter: "M", cls: "git-badge-modified", code };
  }

  _renderTree() {
    this.treeContainer.innerHTML = "";
    if (!this.treeData) return;

    // Afficher le filtre
    this.filterWrapper.classList.remove("hidden");

    // Filtrer l'arbre si une query est active
    let children = this.treeData.children || [];
    const filtering = !!this.filterQuery;
    if (filtering) {
      children = children
        .map(c => this._filterNode(c, this.filterQuery.toLowerCase()))
        .filter(c => c !== null);
    }

    if (children.length > 0) {
      // Correctif V2 (démarrage lent) : rendu LAZY. Sans filtre, on ne rend que
      // le niveau racine ; les sous-dossiers sont rendus à l'expansion au clic
      // (_populateChildren). En mode filtre, on rend tout (résultats de recherche).
      const lazy = !filtering;
      for (const child of children) {
        this._renderNode(this.treeContainer, child, 0, lazy);
      }
    } else if (filtering) {
      this.treeContainer.innerHTML = '<p class="empty-message">Aucun résultat</p>';
    } else {
      this.treeContainer.innerHTML = '<p class="empty-message">Dossier vide</p>';
    }

    // Clic droit sur la zone vide de l'arbre → créer à la racine du projet
    this.treeContainer.addEventListener("contextmenu", (e) => {
      // Ne pas interférer avec le contextmenu des rows (fichiers/dossiers)
      if (e.target.closest(".tree-row")) return;
      e.preventDefault();
      // Utiliser le chemin du projet comme parent
      const rootPath = this.treeData ? this.treeData.path : null;
      this._showContextMenu(e.clientX, e.clientY, null, false);
    });

    // Rendre les icônes Lucide des fichiers/dossiers nouvellement insérés
    refreshIcons(this.treeContainer);
    // Mettre à jour la liste des fichiers pour l'auto-complétion
    updateFileList(this.treeData.children || []);
  }

  _renderNode(container, node, level, lazy = true) {
    const nodeDiv = document.createElement("div");
    nodeDiv.className = "tree-node";

    const row = document.createElement("div");
    row.className = "tree-row";
    row.style.paddingLeft = 8 + level * 16 + "px";
    row.dataset.path = node.path;
    row.dataset.isDir = String(node.is_dir);
    row.dataset.level = String(level);

    if (node.is_dir) {
      const hasChildren = node.children && node.children.length > 0;
      const arrow = hasChildren ? "▶" : "";
      const dirDirty = this.gitDirtyDirs.has(node.path.replace(/\\/g, "/"));
      const dirBadge = dirDirty ? ` <span class="git-badge git-badge-dir" title="Contient des modifications Git">•</span>` : "";
      row.innerHTML = `<span class="arrow">${arrow}</span><span class="icon icon-cat-folder"><i data-lucide="folder" class="icon-sm"></i></span><span class="name">${this._esc(node.name)}</span>${dirBadge}`;
      row.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!hasChildren) return;
        const children = nodeDiv.querySelector(":scope > .tree-children");
        if (children) {
          const willExpand = !children.classList.contains("expanded");
          // Correctif V2 (démarrage lent) : peupler les enfants à la première
          // expansion (rendu lazy) au lieu de matérialiser tout le DOM d'emblée.
          if (willExpand && !children.dataset.populated) {
            this._populateChildren(children, node, level + 1, lazy);
          }
          children.classList.toggle("expanded");
          const icon = row.querySelector(".icon");
          setIcon(icon, children.classList.contains("expanded") ? "folder-open" : "folder");
          const arrowEl = row.querySelector(".arrow");
          arrowEl.textContent = children.classList.contains("expanded")
            ? "▼"
            : "▶";
        }
      });
      // Clic droit sur un dossier → "Créer un fichier"
      row.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this._showContextMenu(e.clientX, e.clientY, node.path, true);
      });
    } else {
      const icon = getFileIcon(node.name);
      const gitBadge = this.gitByAbs.get(node.path.replace(/\\/g, "/"));
      const badgeHtml = gitBadge ? ` <span class="git-badge ${gitBadge.cls}" title="Git ${gitBadge.code}">${gitBadge.letter}</span>` : "";
      row.innerHTML = `<span class="icon icon-cat-${iconCategory(icon)}"><i data-lucide="${icon}" class="icon-sm"></i></span><span class="name">${this._esc(node.name)}</span>${badgeHtml}`;

      row.addEventListener("click", () => {
        this._notifyFileSelected(node.path);
        this.tabs.openFile(node.path, "edit");
      });

      // Clic droit sur tous les fichiers → "Supprimer" (+ "Prévisualiser" si .md)
      row.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this._showContextMenu(e.clientX, e.clientY, node.path, false);
      });
    }

    nodeDiv.appendChild(row);

    if (node.is_dir && node.children && node.children.length > 0) {
      const childrenDiv = document.createElement("div");
      childrenDiv.className = "tree-children";
      if (!lazy) {
        // Mode filtre : rendu complet immédiat (résultats de recherche).
        this._populateChildren(childrenDiv, node, level + 1, lazy);
      }
      nodeDiv.appendChild(childrenDiv);
    }

    container.appendChild(nodeDiv);
  }

  /**
   * Peuple un conteneur `.tree-children` avec les enfants d'un dossier (rendu
   * lazy, correctif V2). Marque le conteneur `dataset.populated` pour ne le
   * remplir qu'une seule fois. Rafraîchit les icônes Lucide des nœuds insérés.
   * @param {HTMLElement} childrenDiv
   * @param {object} node Dossier parent (avec `.children`)
   * @param {number} level Niveau de profondeur des enfants
   * @param {boolean} lazy Rendu lazy (sous-dossiers rendus à l'expansion)
   */
  _populateChildren(childrenDiv, node, level, lazy) {
    childrenDiv.innerHTML = "";
    for (const child of node.children) {
      this._renderNode(childrenDiv, child, level, lazy);
    }
    childrenDiv.dataset.populated = "1";
    refreshIcons(childrenDiv);
  }

  /**
   * Retrouve un nœud de l'arborescence par son chemin absolu (recherche
   * récursive dans `this.treeData`). Retourne null si introuvable.
   * @param {object|null} node
   * @param {string} path
   * @returns {object|null}
   */
  _findNodeByPath(node, path) {
    if (!node) return null;
    if (node.path === path) return node;
    if (node.children) {
      for (const child of node.children) {
        const found = this._findNodeByPath(child, path);
        if (found) return found;
      }
    }
    return null;
  }

  /**
   * Filtre récursivement un nœud de l'arborescence.
   * Retourne le nœud filtré (avec enfants filtrés) ou null si aucun match.
   */
  _filterNode(node, query) {
    // Si c'est un dossier, filtrer récursivement les enfants
    if (node.is_dir && node.children && node.children.length > 0) {
      const filteredChildren = node.children
        .map(c => this._filterNode(c, query))
        .filter(c => c !== null);
      // On garde le dossier s'il a au moins un enfant qui match, ou si son nom contient la query
      if (filteredChildren.length > 0 || node.name.toLowerCase().includes(query)) {
        return { ...node, children: filteredChildren };
      }
      return null;
    }
    // Pour un fichier, on garde si le nom contient la query
    if (node.name.toLowerCase().includes(query)) {
      return node;
    }
    return null;
  }

  async _handleCreateFolder() {
    let parentDir = this.contextMenuPath || this.treeData?.path;
    if (!parentDir) return;
    if (!this.contextMenuIsDir && this.contextMenuPath) {
      const parts = parentDir.replace(/\\/g, "/").split("/");
      parts.pop();
      parentDir = parts.join("/") || parentDir;
    }

    const name = prompt("Nom du dossier à créer :");
    if (!name || !name.trim()) return;

    const sep = parentDir.includes("\\") ? "\\" : "/";
    const folderPath = parentDir + sep + name.trim();

    try {
      this._forceExpandPaths.add(parentDir);
      await invoke("create_folder", { path: folderPath });
      toastSuccess("Dossier créé");
    } catch (e) {
      toastError("Erreur : " + e);
    }
  }

  async _handleRename() {
    const target = this.contextMenuPath;
    if (!target) return;
    const oldName = target.replace(/\\/g, "/").split("/").pop();
    const newName = prompt(`Renommer "${oldName}" en :`, oldName);
    if (!newName || newName.trim() === "" || newName.trim() === oldName) return;

    try {
      const newPath = await invoke("rename_file_or_dir", {
        sourcePath: target,
        newName: newName.trim(),
      });
      // Mettre à jour les onglets ouverts correspondants
      if (this.contextMenuIsDir) {
        this.tabs.renameFolderTabs(target, newPath);
      } else {
        this.tabs.renameTabPath(target, newPath);
      }
      // Rafraîchir l'arbre
      await this._rebuildTree();
      toastSuccess("Renommé en " + newName.trim());
    } catch (e) {
      toastError("Erreur : " + e);
    }
  }

  async _handleDelete() {
    const target = this.contextMenuPath;
    if (!target) return;
    const name = target.replace(/\\/g, "/").split("/").pop();
    const isDir = this.contextMenuIsDir;
    const msg = isDir
      ? `Supprimer le dossier "${name}" et tout son contenu ?`
      : `Supprimer le fichier "${name}" ?`;
    if (!await confirm(msg, { title: "Pilot", kind: "warning" })) return;

    try {
      await invoke("delete_file_or_dir", { path: target });
      // Fermer les onglets concernés (le fichier lui-même + tous les fichiers du dossier)
      if (isDir) {
        const prefix = target.replace(/\\/g, "/").replace(/\/?$/, "/");
        for (const tab of [...this.tabs.tabs]) {
          if (tab.path.replace(/\\/g, "/").startsWith(prefix)) {
            this.tabs.closeTabByPath(tab.path);
          }
        }
      } else {
        this.tabs.closeTabByPath(target);
      }
      // Rafraîchir l'arbre
      await this._rebuildTree();
      toastSuccess(isDir ? "Dossier supprimé" : "Fichier supprimé");
    } catch (e) {
      toastError("Erreur : " + e);
    }
  }

  async _handleCreateFile() {
    // Déterminer le dossier parent
    let parentDir = this.contextMenuPath || this.treeData?.path;
    if (!parentDir) return;
    if (!this.contextMenuIsDir && this.contextMenuPath) {
      // Si on a fait clic droit sur un fichier, utiliser son dossier parent
      const parts = parentDir.replace(/\\/g, "/").split("/");
      parts.pop();
      parentDir = parts.join("/") || parentDir;
    }

    const name = prompt("Nom du fichier à créer :");
    if (!name || !name.trim()) return;

    const sep = parentDir.includes("\\") ? "\\" : "/";
    const filePath = parentDir + sep + name.trim();

    try {
      this._forceExpandPaths.add(parentDir);
      await invoke("create_file", { path: filePath });
      // Le watcher va détecter la création et rafraîchir l'arbre.
      // On ouvre le fichier directement dans l'éditeur.
      this._notifyFileSelected(filePath);
      this.tabs.openFile(filePath, "edit");
      toastSuccess("Fichier créé");
    } catch (e) {
      toastError("Erreur : " + e);
    }
  }

  _showContextMenu(x, y, path, isDir = false) {
    this.contextMenuPath = path;
    this.contextMenuIsDir = isDir;

    // Afficher/masquer les boutons selon le contexte
    if (isDir) {
      // Dossier → "Créer un fichier" + "Créer un dossier" + "Renommer" + "Supprimer"
      this.ctxPreview.style.display = "none";
      this.ctxPreviewCsv.style.display = "none";
      this.ctxExportPdf.style.display = "none";
      this.ctxExportHtml.style.display = "none";
      this.ctxOpenBrowser.style.display = "none";
      this.ctxSendAgent.style.display = "";
      setIconText(this.ctxSendAgent, "send", "Analyser ce dossier");
      this.ctxAddPromptBuilder.style.display = "none";
      this.ctxCreateFile.style.display = "";
      this.ctxCreateFolder.style.display = "";
      this.ctxRename.style.display = "";
      this.ctxDelete.style.display = "";
      this.ctxCreateMd.style.display = "none";
      this.ctxFavorite.style.display = "";
      setIconText(this.ctxFavorite, "star", this.isFavorite(path) ? "Retirer des favoris" : "Ajouter aux favoris");
      if (this.ctxGitDiff) this.ctxGitDiff.style.display = "none";
    } else if (!path) {
      // Zone vide → "Créer un fichier" + "Créer un dossier"
      this.ctxPreview.style.display = "none";
      this.ctxPreviewCsv.style.display = "none";
      this.ctxExportPdf.style.display = "none";
      this.ctxExportHtml.style.display = "none";
      this.ctxOpenBrowser.style.display = "none";
      this.ctxSendAgent.style.display = "none";
      this.ctxAddPromptBuilder.style.display = "none";
      this.ctxCreateFile.style.display = "";
      this.ctxCreateFolder.style.display = "";
      this.ctxRename.style.display = "none";
      this.ctxDelete.style.display = "none";
      this.ctxCreateMd.style.display = "none";
      this.ctxFavorite.style.display = "none";
      if (this.ctxGitDiff) this.ctxGitDiff.style.display = "none";
    } else {
      // Fichier → "Prévisualiser" (.md/.pdf) + "Prévisualiser le CSV" (.csv) + "PDF" (si .md) + "🌐" (si .html) + "📤 Agent Pi" + "Renommer" + "Supprimer"
      const isMd = path.endsWith(".md");
      const isPdf = path.endsWith(".pdf");
      const isCsv = path.endsWith(".csv");
      const isHtml = path.endsWith(".html") || path.endsWith(".htm");
      this.ctxPreview.style.display = (isMd || isPdf) ? "" : "none";
      this.ctxPreviewCsv.style.display = isCsv ? "" : "none";
      if (isPdf) {
        setIconText(this.ctxPreview, "file-text", "Prévisualiser le PDF");
      } else {
        setIconText(this.ctxPreview, "eye", "Prévisualiser");
      }
      this.ctxExportPdf.style.display = isMd ? "" : "none";
      this.ctxExportHtml.style.display = isMd ? "" : "none";
      this.ctxOpenBrowser.style.display = isHtml ? "" : "none";
      this.ctxSendAgent.style.display = "";
      setIconText(this.ctxSendAgent, "send", `Envoyer à ${agentDisplayPhrase()}`);
      this.ctxAddPromptBuilder.style.display = "";
      this.ctxCreateFile.style.display = "none";
      this.ctxCreateFolder.style.display = "none";
      this.ctxRename.style.display = "";
      this.ctxDelete.style.display = "";
      this.ctxCreateMd.style.display = isPdf ? "" : "none";
      this.ctxFavorite.style.display = "";
      setIconText(this.ctxFavorite, "star", this.isFavorite(path) ? "Retirer des favoris" : "Ajouter aux favoris");
      // Git diff (C1) : visible seulement si le projet est un repo Git et que le
      // fichier a un statut (modifié/staged/non suivi). Sinon masqué.
      const gitBadge = this.gitStatus && this.gitStatus.is_repo ? this.gitByAbs.get(path.replace(/\\/g, "/")) : null;
      if (this.ctxGitDiff) this.ctxGitDiff.style.display = gitBadge ? "" : "none";
    }

    this.contextMenu.classList.remove("hidden");
    // Masquer les séparateurs orphelins (pas de bouton visible de part et d'autre)
    this._syncMenuSeparators();
    // Positionnement avec clamp : si le clic est près du bord droit ou bas de
    // la fenêtre (ex: fichier en bas de l'arborescence), on décale le menu pour
    // qu'il ne soit pas coupé. Le menu est position:fixed (enfant du body),
    // donc on borne par le viewport (issue #1 — menu contextuel coupé).
    const menu = this.contextMenu;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = x;
    let top = y;
    if (left + menu.offsetWidth > vw - 4) left = Math.max(4, vw - menu.offsetWidth - 4);
    if (top + menu.offsetHeight > vh - 4) top = Math.max(4, vh - menu.offsetHeight - 4);
    menu.style.left = left + "px";
    menu.style.top = top + "px";
  }

  /**
   * Sauvegarde les dossiers actuellement dépliés dans l'arbre
   */
  _saveExpandedState() {
    const expanded = new Set();
    this.treeContainer.querySelectorAll(".tree-children.expanded").forEach((el) => {
      const row = el.previousElementSibling;
      if (row && row.dataset.path) {
        expanded.add(row.dataset.path);
      }
    });
    return expanded;
  }

  /**
   * Restaure l'état d'expansion après un rebuild.
   *
   * Correctif V2 (rendu lazy) : seuls les dossiers racine sont matérialisés au
   * départ ; les sous-dossiers sont peuplés à la première expansion via
   * _populateChildren. Une NodeList statique (querySelectorAll) ne contient que
   * les rows présentes au moment de l'appel → les dossiers imbriqués créés
   * pendant _populateChildren seraient ignorés. On parcourt donc l'arbre de
   * façon itérative : on étend un dossier, puis on re-requête les rows de son
   * conteneur d'enfants (fraîchement matérialisées) pour restaurer l'expansion
   * profonde (ex: src → src/js → src/js/foo).
   */
  _restoreExpandedState(expandedPaths) {
    if (!expandedPaths || expandedPaths.size === 0) return;
    // File d'attente des conteneurs à parcourir (racine puis enfants étendus).
    const queue = [this.treeContainer];
    while (queue.length > 0) {
      const container = queue.shift();
      container.querySelectorAll(":scope > .tree-node > .tree-row").forEach((row) => {
        if (!expandedPaths.has(row.dataset.path)) return;
        const nodeDiv = row.parentElement;
        if (!nodeDiv) return;
        const children = nodeDiv.querySelector(":scope > .tree-children");
        if (!children) return;
        // Correctif V2 (rendu lazy) : peupler les enfants avant d'étendre,
        // sinon le dossier restauré serait vide (enfants non matérialisés).
        if (!children.dataset.populated) {
          const node = this._findNodeByPath(this.treeData, row.dataset.path);
          const level = parseInt(row.dataset.level || "0", 10);
          if (node) this._populateChildren(children, node, level + 1, true);
        }
        children.classList.add("expanded");
        const icon = row.querySelector(".icon");
        if (icon) setIcon(icon, "folder-open");
        const arrowEl = row.querySelector(".arrow");
        if (arrowEl) arrowEl.textContent = "▼";
        // Les enfants viennent d'être matérialisés (ou l'étaient déjà) : les
        // traiter à leur tour pour restaurer l'expansion imbriquée.
        queue.push(children);
      });
    }
  }



  hideContextMenu() {
    this.contextMenu.classList.add("hidden");
    this.contextMenuPath = null;
  }

  /**
   * Masque les séparateurs du menu contextuel qui n'ont pas de bouton visible
   * de part et d'autre (évite les lignes orphelines quand des boutons sont
   * masqués selon le contexte : dossier, zone vide, type de fichier).
   */
  _syncMenuSeparators() {
    const items = Array.from(this.contextMenu.children);
    items.forEach((el, i) => {
      if (!el.classList.contains("menu-separator")) return;
      let prevVisible = false;
      for (let j = i - 1; j >= 0; j--) {
        const sib = items[j];
        if (sib.classList.contains("menu-separator")) break;
        if (sib.style.display !== "none") { prevVisible = true; break; }
      }
      let nextVisible = false;
      for (let j = i + 1; j < items.length; j++) {
        const sib = items[j];
        if (sib.classList.contains("menu-separator")) break;
        if (sib.style.display !== "none") { nextVisible = true; break; }
      }
      el.style.display = (prevVisible && nextVisible) ? "" : "none";
    });
  }

  _handleFileChange(payload) {
    // On ignore les événements si aucun projet n'est ouvert
    if (!this.treeData) return;

    const path = payload.path;
    const kind = payload.kind;

    // Recharger le fichier dans l'onglet si ouvert
    if (kind === "modify") {
      this.tabs.refreshFile(path);
    }

    // Debounce : attendre 500ms d'inactivité avant de reconstruire l'arbre.
    // Cela évite de lancer 50 rebuilds quand un agent IA modifie 50 fichiers.
    clearTimeout(this._rebuildTimer);
    this._rebuildTimer = setTimeout(() => {
      this._rebuildTree();
    }, 500);
  }

  async _rebuildTree() {
    // Éviter les rebuilds concurrents : si un rebuild est déjà en cours,
    // on planifie un nouveau rebuild après la fin du précédent.
    if (this._rebuildPending) {
      // Reprogrammer pour dans 300ms
      clearTimeout(this._rebuildTimer);
      this._rebuildTimer = setTimeout(() => this._rebuildTree(), 300);
      return;
    }
    this._rebuildPending = true;

    try {
      // Sauvegarder l'état d'expansion avant rebuild
      const expanded = this._saveExpandedState();
      // Ajouter les chemins à forcer
      for (const p of this._forceExpandPaths) {
        expanded.add(p);
      }
      // Ne pas vider immédiatement : une création déclenche plusieurs
      // événements watcher (fichier + dossier parent), tous doivent
      // bénéficier des mêmes chemins forcés.
      if (this._forceExpandTimer) clearTimeout(this._forceExpandTimer);
      this._forceExpandTimer = setTimeout(() => {
        this._forceExpandPaths.clear();
      }, 3000);

      const [tree, gitStatus] = await Promise.all([
        invoke("refresh_tree"),
        invoke("git_status").catch(() => null),
      ]);
      if (tree) {
        this.treeData = tree;
        this.gitStatus = gitStatus || { is_repo: false, entries: {} };
        this._rebuildGitMaps();
        this._renderTree();
        // Restaurer l'état d'expansion
        this._restoreExpandedState(expanded);
      }
    } catch (_) {
      // Pas grave si la commande n'existe pas encore
    } finally {
      this._rebuildPending = false;
    }
  }

  _esc(str) {
    const div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
  }

  // Notifie l'ouverture d'un fichier (pour l'onglet Graphe : sous-graphe contextuel).
  _notifyFileSelected(path) {
    if (!path) return;
    document.dispatchEvent(new CustomEvent("pilot-file-selected", { detail: { path } }));
  }

  // ── Favoris / Bookmarks ──

  async _loadFavorites() {
    try {
      const config = await invoke("get_config");
      this.favorites = config.favorites || [];
    } catch (_) {
      this.favorites = [];
    }
    this._renderFavorites();
  }

  _renderFavorites() {
    const section = this.favoritesSection;
    if (!section) return;

    const projectPath = window._pilotProjectPath;
    if (!projectPath || this.favorites.length === 0) {
      section.classList.add("hidden");
      section.innerHTML = "";
      return;
    }

    // Filter favorites for current project
    const prefix = projectPath.replace(/\\/g, "/").replace(/\/?$/, "/");
    const projectFavorites = this.favorites.filter(f => {
      const normalized = f.replace(/\\/g, "/");
      return normalized.startsWith(prefix);
    });

    if (projectFavorites.length === 0) {
      section.classList.add("hidden");
      section.innerHTML = "";
      return;
    }

    section.classList.remove("hidden");

    let html = `<div class="favorites-header" data-expanded="true">
      <span class="favorites-arrow">▼</span>
      <span class="favorites-icon"><i data-lucide="star" class="icon-sm"></i></span>
      <span class="favorites-title">Favoris</span>
      <span class="favorites-count">${projectFavorites.length}</span>
    </div>`;
    html += '<div class="favorites-list">';

    for (const favPath of projectFavorites) {
      const fileName = favPath.replace(/\\/g, "/").split("/").pop();
      const icon = getFileIcon(fileName);
      const relPath = favPath.replace(/\\/g, "/").substring(prefix.length);
      html += `<div class="favorite-row" data-path="${this._esc(favPath)}" title="${this._esc(relPath)}">
        <span class="icon icon-cat-${iconCategory(icon)}"><i data-lucide="${icon}" class="icon-sm"></i></span>
        <span class="name">${this._esc(fileName)}</span>
      </div>`;
    }

    html += '</div>';
    section.innerHTML = html;
    refreshIcons(section);

    // Click handlers for favorite rows
    section.querySelectorAll(".favorite-row").forEach(row => {
      row.addEventListener("click", () => {
        this._notifyFileSelected(row.dataset.path);
        this.tabs.openFile(row.dataset.path, "edit");
      });
      row.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const path = row.dataset.path;
        // Determine if directory by checking the tree
        const isDir = this._isDirectoryInTree(path) === true;
        this._showContextMenu(e.clientX, e.clientY, path, isDir);
      });
    });

    // Toggle collapse for favorites header
    const header = section.querySelector(".favorites-header");
    if (header) {
      header.addEventListener("click", () => {
        const list = section.querySelector(".favorites-list");
        const isExpanded = header.dataset.expanded === "true";
        if (isExpanded) {
          list.style.display = "none";
          header.querySelector(".favorites-arrow").textContent = "▶";
          header.dataset.expanded = "false";
        } else {
          list.style.display = "";
          header.querySelector(".favorites-arrow").textContent = "▼";
          header.dataset.expanded = "true";
        }
      });
    }
  }

  async toggleFavorite(path) {
    if (this.isFavorite(path)) {
      try {
        await invoke("remove_favorite", { path });
        this.favorites = this.favorites.filter(f => f !== path);
        toastInfo("Retiré des favoris");
      } catch (err) {
        toastError("Erreur : " + err);
      }
    } else {
      try {
        await invoke("add_favorite", { path });
        this.favorites.push(path);
        toastSuccess("Ajouté aux favoris");
      } catch (err) {
        toastError("Erreur : " + err);
      }
    }
    this._renderFavorites();
  }

  isFavorite(path) {
    return this.favorites.includes(path);
  }

  _isDirectoryInTree(path, node) {
    if (!node) {
      node = this.treeData;
    }
    if (!node) return null;
    if (node.path === path) return node.is_dir;
    if (node.children) {
      for (const child of node.children) {
        const result = this._isDirectoryInTree(path, child);
        if (result !== null) return result;
      }
    }
    return null;
  }

  // ── Dropdown Projets ──

  async _toggleProjectsDropdown() {
    if (this.dropdown.classList.contains("hidden")) {
      await this._loadRecentProjects();
      this._renderOpenProjectsBar();
      this.dropdown.classList.remove("hidden");
      // LOT 2 : l'etat OUVERT du bouton nomme « Projets » (fond accent, chevron
      // retourne de 180°) suit exactement l'affichage du menu. Un seul point de
      // verite : ici et dans `_hideProjectsDropdown`.
      this.btnOpen?.classList.add("open");
      this.btnOpen?.setAttribute("aria-expanded", "true");
    } else {
      this._hideProjectsDropdown();
    }
  }

  // Barre « Projets en cours » sous le bouton Projets : liste toujours visible
  // des projets ouverts (avec titre), bascule du projet actif (clic) et
  // fermeture (✕). Le titre est inséré en tête du conteneur à chaque rendu.
  async _renderOpenProjectsBar() {
    try {
      const [open, active] = await Promise.all([
        invoke("list_open_projects"),
        invoke("get_active_project"),
      ]);
      const bar = this.openProjectsBar;
      bar.innerHTML = "";
      if (!open || open.length === 0) {
        bar.classList.add("hidden");
        return;
      }
      bar.classList.remove("hidden");
      const label = document.createElement("div");
      label.className = "open-projects-label";
      label.textContent = "Projets en cours";
      bar.appendChild(label);
      // Affichage : le projet actif en dernier (juste au-dessus de son
      // arborescence) ; les autres conservent leur ordre (tri stable).
      const ordered = [...open].sort((a, b) => (a === active) - (b === active));
      for (const p of ordered) {
        const name = p.replace(/\\/g, "/").split("/").pop();
        const isActive = p === active;
        const item = document.createElement("div");
        item.className = "open-project-item" + (isActive ? " active" : "");
        item.title = p;
        // Indicateur de connexion GDS (Évolution 3) : affiché après le nom selon
        // l'état honnête rendu par gds_connection_status. Deux libellés
        // EXPLICITES, jamais un signe muet : « - (GDS — liaison établie) » quand
        // tout est vert, « - (GDS — liaison à vérifier) » sinon. L'infobulle ne
        // peut affirmer l'inscription sur le serveur que quand `on_server` est
        // vrai (`error` couvre aussi un projet ABSENT du serveur). Rien si le
        // projet n'est pas branché sur un GDS. Fail-open.
        const gdsInfo = await projectGdsInfo(p);
        const gdsState = gdsInfo.status;
        let gdsSuffix = "";
        if (gdsState === "connected") gdsSuffix = " - (GDS — liaison établie)";
        else if (gdsState === "error") {
          gdsSuffix = " - (GDS — liaison à vérifier)";
          item.title = gdsInfo.onServer
            ? `${p} — projet enregistré sur le serveur, liaison de ce poste à vérifier`
            : `${p} — projet non enregistré sur le serveur, liaison de ce poste à vérifier`;
        }
        item.innerHTML =
          `<span class="open-project-name">${this._esc(name)}${this._esc(gdsSuffix)}</span>` +
          `<span class="open-project-close" title="Fermer ce projet">✕</span>`;
        // Clic sur la ligne → bascule vers ce projet (sauf sur fermer)
        item.addEventListener("click", (e) => {
          if (e.target.closest(".open-project-close")) return;
          if (!isActive) this._activateProject(p);
        });
        // Bouton fermer → ferme ce projet précis
        const closeBtn = item.querySelector(".open-project-close");
        closeBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          this.closeProject(p);
        });
        bar.appendChild(item);
      }
    } catch (_) {
      this.openProjectsBar.classList.add("hidden");
    }
  }

  // Multi-projets : bascule le projet actif côté backend, puis recharge l'UI.
  async _activateProject(path) {
    try {
      showLoading("Bascule du projet…");
      // Sauvegarder la session du projet courant (et ne FERMER aucun de ses
      // onglets : décision 579 — ils restent à l'écran pendant la bascule)
      const cur = window._pilotProjectPath;
      if (cur && cur !== path) {
        await saveTabSession(this.tabs, cur);
        // Multi-projets : « parker » la session de l'agent du projet courant
        // (garder le processus pi vivant en arrière-plan) avant de basculer.
        // Le parking évite que la fermeture ultérieure d'un onglet agent ne
        // stoppe réellement la session (elle est déjà parkée, donc inactive).
        const hasAgent = this.tabs.tabs.some((t) => t.mode === "agent");
        if (hasAgent) {
          await invoke("park_agent_session").catch(() => {});
        }
        // `parked=true` : ne pas émettre stop_agent_session pour l'agent (il est
        // parké, pas arrêté) — évite toute course avec start_agent_session.
        // `keepAgents=true` : AUCUN onglet n'est fermé à la bascule (décision 579)
        // — les onglets agents restent ouverts (scopés par projet) et les fichiers,
        // PDF, images, CSV et TERMINAUX ouverts traversent la bascule (session
        // vivante, décision unique dans `shouldCloseTab`).
        await this._closeAllTabs(true, true);
      }
      // Prélixer le projet cible AVANT l'invoke pour que le listener
      // `project_changed` ignore cet event (il ferait une double resync).
      window._pilotProjectPath = path;
      await invoke("set_active_project", { path });
      await this.resyncProjectFromRemote(path);
      // Restaurer les onglets de CE projet — restoreTabs rouvre aussi son onglet
      // agent si la session persistée en avait un (la session parkée est alors
      // reprise et la conversation réaffichée).
      restoreTabs(this.tabs, path);
      toastSuccess("Projet actif : " + path.split(/[\\/]/).pop());
    } catch (e) {
      toastError("Bascule projet : " + e);
    } finally {
      hideLoading();
    }
  }

  // Issue #13 : met à jour les pastilles d'activité des agents des projets ouverts.
  // SUPPRIMÉ (T6) : l'indicateur d'activité est désormais l'UNIQUE cercle en haut
  // à droite (agent-activity.js). Cette méthode et son poll 2s ont été retirés.

  _hideProjectsDropdown() {
    this.dropdown.classList.add("hidden");
    // LOT 2 : le bouton nomme « Projets » reprend son etat ferme (chevron a 0°,
    // `aria-expanded="false"`), quel que soit le chemin de fermeture.
    if (this.btnOpen) {
      this.btnOpen.classList.remove("open");
      this.btnOpen.setAttribute("aria-expanded", "false");
    }
  }

  async _loadRecentProjects() {
    try {
      const projects = await invoke("get_recent_projects");
      // Multi-projets : exclure de la liste « Récents » du dropdown les projets
      // déjà affichés dans la barre « Projets en cours » (au-dessus de
      // l'explorateur) pour éviter le doublon.
      let open = [];
      try {
        open = (await invoke("list_open_projects")) || [];
      } catch (_) {
        /* ignore : dropdown sans filtre */
      }
      const norm = (p) => p.replace(/\\/g, "/").toLowerCase();
      const openSet = new Set(open.map(norm));
      const recents = projects.filter((p) => !openSet.has(norm(p)));
      this.ddRecentList.innerHTML = "";
      if (recents.length === 0) {
        this.ddRecentList.innerHTML =
          '<div class="dd-empty">Aucun projet récent</div>';
        return;
      }
      for (const p of recents) {
        const name = p.replace(/\\/g, "/").split("/").pop();
        const btn = document.createElement("button");
        btn.className = "dd-recent-item";
        btn.innerHTML = `<span class="dd-recent-icon icon-cat-folder"><i data-lucide="folder-open" class="icon-sm"></i></span><span class="dd-recent-name">${this._esc(name)}</span><span class="dd-recent-path">${this._esc(p)}</span>`;
        btn.addEventListener("click", () => {
          this._hideProjectsDropdown();
          this.openProjectByPath(p);
        });
        this.ddRecentList.appendChild(btn);
        refreshIcons(btn);
      }
    } catch (_) {
      // Ignorer
    }
  }

  _showProjectButtons() {
    document.querySelectorAll(".project-only").forEach((b) =>
      b.classList.remove("hidden")
    );
    this.ddCloseProject.classList.remove("hidden");
    this.ddCloseSeparator.classList.remove("hidden");
  }

  /**
   * Ferme tous les onglets ouverts (utilisé lors du changement/fermeture de projet).
   * Retourne true si un onglet agent était ouvert (pour le rouvrir ensuite).
   * Multi-projets (T2) : `keepAgents=true` (changement de projet) ne ferme PLUS
   * AUCUN onglet — décision du propriétaire n° 579 (02/12/2026) : « tous les
   * onglets ouverts survivent au changement de projet, tels quels », y compris un
   * fichier de l'ancien projet, un PDF, une image, un CSV… et les TERMINAUX
   * (session vivante). `close_project` garde `keepAgents=false` : là, tout se
   * ferme et les PTY sont tués (aucun processus orphelin).
   * La décision est prise une seule fois, par `shouldCloseTab`
   * (src/js/tab-scoping.js) : aucun test de mode n'est refait ici.
   */
  async _closeAllTabs(parked = false, keepAgents = false) {
    const hadAgentTab = this.tabs.tabs.some((t) => t.mode === "agent");
      // ATTEND la fin de la fermeture de CHAQUE onglet : `closeTab` est async et
      // retarde le retrait de `this.tabs` (await de confirmation/sauvegarde/stop).
      // Sans `await`, la bascule de projet lançait `restoreTabs` (qui rouvre l'onglet
      // agent du projet entrant via `_openAgent`) AVANT que l'onglet agent du projet
      // sortant soit réellement retiré de `this.tabs` → `_openAgent` trouvait cet
      // onglet résiduel (le projet sortant) et faisait `switchTab` au lieu d'en créer
      // un neuf → au retour sur un projet, son onglet agent « disparaissait ».
      // L'`await` garantit aussi que, si `stop_agent_session` est émis (cas non parké),
      // il l'est AVANT `start_agent_session` du projet entrant. En cas de bascule
      // (`parked=true`), `skipAgentStop` évite même d'émettre stop_agent_session :
      // l'agent parké ne doit pas être arrêté.
      // L'onglet Super-agent (🧭) est GLOBAL (multi-projets) : il n'est PAS fermé ici,
      // il persiste à travers les bascules et fermetures de projets.
      // L'onglet Tableau de bord (📊) est aussi conservé : il devient la « page
      // d'accueil » et reste affiché même quand aucun projet n'est ouvert (volet
      // Assistant uniquement). Il se rafraîchit au changement de projet via
      // `dashboardRefresh` (appelé dans switchTab).
      await Promise.all(
        this.tabs.tabs
          .filter((t) => shouldCloseTab(t, keepAgents))
          .map((tab) =>
            this.tabs.closeTab(tab.id, { skipConfirm: true, skipAgentStop: !!parked }).catch(() => {})
          )
      );
    return hadAgentTab;
  }

  /**
   * Gère le drop de fichiers sur l'arborescence : copie les fichiers dans le projet
   * @param {string[]} paths - Chemins absolus des fichiers dropés
   * @param {{x:number,y:number}|null} position - Position du curseur
   */
  async handleDropOnTree(paths, position) {
    const projectPath = window._pilotProjectPath;
    if (!projectPath || !paths || paths.length === 0) return;

    // Déterminer le dossier cible (racine du projet par défaut)
    let targetDir = projectPath;
    if (position) {
      const el = document.elementFromPoint(position.x, position.y);
      if (el) {
        const row = el.closest('.tree-row[data-is-dir="true"]');
        if (row && row.dataset.path) {
          targetDir = row.dataset.path;
        }
      }
    }

    const sep = targetDir.includes('\\') ? '\\' : '/';

    for (const filePath of paths) {
      const fileName = filePath.split(/[/\\]/).pop();
      let destPath = targetDir + sep + fileName;

      // Gérer les doublons : suffixe _1, _2, etc.
      let counter = 1;
      while (await invoke("file_exists", { path: destPath })) {
        const dotIndex = fileName.lastIndexOf('.');
        if (dotIndex > 0) {
          const stem = fileName.substring(0, dotIndex);
          const ext = fileName.substring(dotIndex);
          destPath = targetDir + sep + stem + '_' + counter + ext;
        } else {
          destPath = targetDir + sep + fileName + '_' + counter;
        }
        counter++;
      }

      try {
        const data = await invoke("read_file_binary", { path: filePath });
        await invoke("write_file_binary", { path: destPath, data });
      } catch (err) {
        toastError("Erreur copie fichier : " + (err.message || err));
      }
    }
    // L'arborescence se rafraîchit automatiquement via le file watcher
  }

  async closeProject(pathArg) {
    // Multi-projets : si un chemin précis est donné, on ferme ce projet ; sinon
    // on ferme le projet actif (rétro-compat).
    const target = pathArg || window._pilotProjectPath;
    const closingActive = !pathArg || target === window._pilotProjectPath;
    if (!target) return;

    // Sauvegarder la session avant de fermer
    const currentPath = target;
    if (currentPath) {
      // Forcer une sauvegarde immédiate (annule le debounce)
      await saveTabSession(this.tabs, currentPath);
    }
    try {
      await invoke("close_project", { path: currentPath });
    } catch (_) {}

    // Si on ne ferme pas le projet actif, on rafraîchit juste le dropdown.
    if (!closingActive) {
      this._renderOpenProjectsBar();
      toastSuccess("Projet fermé : " + currentPath.split(/[\\/]/).pop());
      return;
    }

    this.treeData = null;
    this.filterQuery = "";
    this.filterInput.value = "";
    this.filterWrapper.classList.add("hidden");
    this.favorites = [];
    this.gitStatus = null;
    this.gitByAbs = new Map();
    this.gitDirtyDirs = new Set();
    this._renderFavorites();
    this.treeContainer.innerHTML = '<p class="empty-message">Aucun projet ouvert</p>';
    document.querySelectorAll(".project-only").forEach((b) =>
      b.classList.add("hidden")
    );
    this.ddCloseProject.classList.add("hidden");
    this.ddCloseSeparator.classList.add("hidden");
    this._renderOpenProjectsBar();
    // Fermer les onglets ouverts SANS arrêter les agents (règle propriétaire
    // 2026-10-21) : l'agent de chat du projet est PARKÉ côté Rust
    // (`close_project` appelle `pause`, le processus pi reste vivant et la
    // session reprend à la réouverture) et `parked=true` → `skipAgentStop` :
    // aucun arrêt n'est émis depuis un geste d'interface.
    await this._closeAllTabs(true, false);
    // Réinitialiser le chemin du projet
    window._pilotProjectPath = null;
    // Notifier la fermeture du projet (badge 🔒 H7)
    document.dispatchEvent(new CustomEvent("pilot-project-sensitivity", { detail: { path: "" } }));
    // Vider les alias de modèles (loadModelAliases détecte l'absence de projet)
    loadModelAliases();
  }

  destroy() {
    if (this.unlistenFileChange) {
      this.unlistenFileChange();
    }
  }

  /**
   * LOT 3 de la presentation : le MENU « Autres outils » du bas de la colonne
   * (docs/proposition-presentation-ui.md §3.3 et lot 3 du §6).
   *
   * Le declencheur `#btn-more-screens` ouvre VERS LE HAUT le panneau
   * `#pj-more-menu`, qui accueille les ecrans consultes occasionnellement.
   * Regles tenues ici, et nulle part ailleurs :
   *   - etat ouvert = la seule classe `hidden` du panneau ; `aria-expanded` et
   *     la classe `open` (chevron retourne, declencheur efface) n'en sont que
   *     le reflet ;
   *   - fermeture a Echap (focus rendu au declencheur), au clic exterieur et
   *     apres le choix d'une ligne ;
   *   - aucune ligne n'est interceptee : chacune garde SON gestionnaire
   *     (`main.js`, `project-commands.js`, `interproject.js`), qui s'execute
   *     avant la fermeture. Le menu ne decide donc jamais a la place d'un ecran.
   */
  _initProjectFooterMenu() {
    const btn = document.getElementById("btn-more-screens");
    const menu = document.getElementById("pj-more-menu");
    if (!btn || !menu) return;

    const estOuvert = () => !menu.classList.contains("hidden");
    // `setOuvert` est le SEUL endroit qui ecrit l'etat du menu : il pose et
    // retire la classe `open` du declencheur, que `style.css`
    // (`#btn-more-screens.open`) utilise pour EFFACER la ligne « Outils » tant
    // que le menu est affiche. Aucun second etat, aucun JS de plus : le bouton
    // revient de lui-meme a chaque fermeture (Echap, clic exterieur, ligne
    // choisie), puisque la classe tombe avec l'etat.
    const setOuvert = (ouvert) => {
      menu.classList.toggle("hidden", !ouvert);
      btn.classList.toggle("open", ouvert);
      btn.setAttribute("aria-expanded", ouvert ? "true" : "false");
    };
    const fermer = () => {
      if (estOuvert()) setOuvert(false);
    };

    btn.addEventListener("click", () => setOuvert(!estOuvert()));

    // Ligne choisie : le gestionnaire de la ligne s'execute d'abord (c'est lui
    // qui ouvre l'ecran), puis le menu se referme.
    menu.addEventListener("click", (e) => {
      if (e.target.closest(".pj-more-item")) fermer();
    });

    // Clic exterieur : en phase de CAPTURE, le menu se referme sans jamais
    // empecher le clic de faire son travail.
    document.addEventListener(
      "click",
      (e) => {
        if (!estOuvert()) return;
        if (menu.contains(e.target) || btn.contains(e.target)) return;
        fermer();
      },
      true
    );

    // Echap : referme et rend le focus au declencheur (jamais l'inverse).
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || !estOuvert()) return;
      fermer();
      btn.focus();
    });

    // REPLI AU SURVOL (§ 5.4 du document de conception) : le repli doit pouvoir
    // refermer le menu AVANT de rogner. Une SEULE reference est exposee, ici,
    // APRES l'ecouteur `keydown` — les cinq chaines que le verrou du bas de
    // colonne exige ne sont pas touchees.
    this._fermerMenuAutresEcrans = fermer;
  }

  // LOT 3 de la presentation : la methode `_initProjectTabs` (bascule des trois
  // sous-onglets Projet / Vues / Assistant) est supprimee avec les sous-onglets.
  // Les lignes du bloc du bas sont toujours visibles et le menu « Autres outils »
  // porte le reste (cf. `_initProjectFooterMenu` ci-dessus). Le bloc compte
  // SEPT lignes : les DEUX portes globales « Brouillon » et « Options »
  // (`RAPPORT-design-colonne-entrees.md` § 2.2) ne portent ni `project-only` ni
  // `hidden` : elles restent donc affichees sans projet ouvert (deux lignes a
  // l'ecran), alors que les lignes de projet, elles, sont pilotees par
  // `_showProjectButtons` et `closeProject` (`querySelectorAll(".project-only")`)
  // sans changement.
  // Le cablage des ecrans, lui, n'a pas change d'une ligne.

  /** Initialise le drag du séparateur sidebar avec persistance */
  _initSidebarResize() {
    const sidebar = document.getElementById("sidebar");
    const sep = document.getElementById("sidebar-separator");
    if (!sidebar || !sep) return;

    // Restaurer la largeur sauvegardée
    invoke("get_config").then((config) => {
      if (config.sidebar_width && config.sidebar_width >= 280) {
        sidebar.style.width = config.sidebar_width + "px";
      }
    }).catch(() => {});

    let isDragging = false;
    let startX = 0;
    let startWidth = 0;
    let saveTimer = null;

    const onMouseDown = (e) => {
      isDragging = true;
      startX = e.clientX;
      startWidth = sidebar.offsetWidth;
      sep.classList.add("dragging");
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
      e.preventDefault();
    };

    const onMouseMove = (e) => {
      if (!isDragging) return;
      const delta = e.clientX - startX;
      const newWidth = Math.max(280, Math.min(600, startWidth + delta));
      sidebar.style.width = newWidth + "px";
    };

    const onMouseUp = () => {
      if (!isDragging) return;
      isDragging = false;
      sep.classList.remove("dragging");
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      // Sauvegarder la largeur (debounce)
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        invoke("set_sidebar_width", { width: sidebar.offsetWidth }).catch(() => {});
      }, 500);
    };

    sep.addEventListener("mousedown", onMouseDown);
    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", onMouseUp);

    // Double-clic = revenir à la largeur par défaut (280px)
    sep.addEventListener("dblclick", () => {
      sidebar.style.width = "280px";
      invoke("set_sidebar_width", { width: 280 }).catch(() => {});
    });
  }
}

let instance = null;

export function initSidebar(tabsManager) {
  instance = new Sidebar(tabsManager);
  window._pilotGetSidebar = getSidebar;
  return instance;
}

export function getSidebar() {
  return instance;
}
