// terminal-tab-label.js — LE NOM D'UN ONGLET DE TERMINAL (décision du
// propriétaire) : « premier mot de la commande lancée / nom du projet ».
//
// CONSTAT : un onglet de terminal s'appelait « Terminal », alors que son icône
// (🖥️ / ▶ / π) dit déjà que c'en est un. Le mot n'apprenait rien et prenait la
// place qui sert à RECONNAÎTRE l'onglet.
//
// CE QUE CE MODULE DÉCIDE, ET RIEN D'AUTRE (aucun DOM, aucun import Tauri,
// aucune minuterie) :
//   1. `firstCommandWord` : le premier mot de la ligne tapée (`npm install` →
//      `npm`), jamais inventé quand la ligne est vide ;
//   2. `projectNameFromPath` : le nom du projet auquel le terminal APPARTIENT
//      (décidé à la création de l'onglet, jamais relu sur le projet actif) ;
//   3. `nextTerminalFallbackIndex` : sans aucune commande, un libellé de repli
//      NUMÉROTÉ par projet (« Terminal 1 / pilot ») pour que deux terminaux du
//      même projet ne portent jamais le même nom ;
//   4. `nextTerminalCommandWord` : une commande TERMINÉE ne renvoie pas
//      l'onglet à son libellé de repli — la dernière commande lancée reste le
//      repère stable ;
//   5. `terminalTabFullLabel` : l'ORDRE est celui du propriétaire — commande
//      d'abord, projet ensuite, jamais l'inverse ;
//   6. `truncateTerminalLabel` : si le texte dépasse la place de l'onglet, il
//      est coupé avec des points de suspension, proprement (jamais au milieu
//      d'un mot si c'est évitable) — le texte COMPLET reste dans l'infobulle
//      (`terminalTabLabel().title`), donc rien n'est perdu ;
//   7. `typedLineStep` : la ligne en cours de frappe, alimentée par ce que le
//      PTY reçoit. Le libellé ne change qu'à l'ENVOI d'une commande (touche
//      Entrée), donc il ne clignote pas à chaque frappe.
//
// Ce module ne connaît ni onglet ni bouton : il rend des chaînes. Le seul
// écrivain de l'étiquette à l'écran est `TabsManager._refreshTerminalTabLabel`.

/** Le libellé de repli quand aucune commande n'a encore été lancée. */
export const TERMINAL_LABEL_FALLBACK = "Terminal";

/** Séparateur entre la commande et le projet — l'ordre ne s'inverse jamais. */
export const TERMINAL_LABEL_SEPARATOR = " / ";

/**
 * Budget VISUEL d'un libellé d'onglet, en caractères. Au-delà, l'étiquette est
 * tronquée avec « … » ; le texte complet reste dans l'infobulle.
 */
export const TERMINAL_LABEL_MAX_CHARS = 28;

/**
 * Icone d'un onglet terminal — SOURCE UNIQUE (le rendu du bouton et la mise à
 * jour du libellé doivent la voir pareil).
 * @param {{isAgentTerminal?: boolean, projectCommandId?: string|null}} tab
 * @returns {string}
 */
export function terminalTabIcon(tab) {
  if (!tab || typeof tab !== "object") return "🖥️ ";
  if (tab.isAgentTerminal) return "π ";
  if (tab.projectCommandId) return "▶ ";
  return "🖥️ ";
}

/**
 * Nom du projet à partir du chemin du projet (dernier segment, Windows ou
 * POSIX). Chaîne vide → chaîne vide : aucun nom inventé.
 * @param {string} path
 * @returns {string}
 */
export function projectNameFromPath(path) {
  if (typeof path !== "string") return "";
  const net = path.trim().replace(/[\\/]+$/, "");
  if (!net) return "";
  const segments = net.split(/[\\/]/).filter(Boolean);
  if (!segments.length) return "";
  return segments[segments.length - 1];
}

/**
 * Premier mot d'une ligne de commande (`npm install --dev` → `npm`).
 * Une ligne vide (ou faite d'espaces) ne rend AUCUN mot : on n'invente rien.
 * @param {string} line
 * @returns {string}
 */
export function firstCommandWord(line) {
  if (typeof line !== "string") return "";
  const propre = line.trim();
  if (!propre) return "";
  const premier = propre.split(/\s+/)[0];
  // Guillemets éventuels autour du mot (`"C:\Program Files\x.exe"`) : l'onglet
  // ne montre pas des guillemets qui ne veulent rien dire à l'écran.
  return premier.replace(/^["'`]+|["'`]+$/g, "");
}

/**
 * Numéro du prochain libellé de repli pour un projet : le plus grand numéro
 * déjà porté par un terminal de ce projet, plus un. Aucun doublon, même après
 * la fermeture d'un onglet au milieu de la série.
 * @param {Array<number|undefined|null>} indices numéros déjà attribués
 * @returns {number} numéro à donner au nouveau terminal (1 au premier)
 */
export function nextTerminalFallbackIndex(indices) {
  const liste = Array.isArray(indices) ? indices : [];
  let max = 0;
  for (const valeur of liste) {
    const n = Math.floor(Number(valeur));
    if (Number.isFinite(n) && n > max) max = n;
  }
  return max + 1;
}

/**
 * Mot de commande retenu après l'envoi d'une ligne : une ligne vide (Entrée
 * seule, ou retour au prompt) NE remplace PAS la commande précédente. C'est ce
 * qui garde un repère stable quand la commande se termine.
 * @param {string} current mot actuellement affiché
 * @param {string} line ligne qui vient d'être envoyée au PTY
 * @returns {string}
 */
export function nextTerminalCommandWord(current, line) {
  const mot = firstCommandWord(line);
  if (mot) return mot;
  return typeof current === "string" ? current : "";
}

/**
 * Libellé COMPLET (jamais tronqué) : `<commande> / <projet>`, ou le repli
 * numéroté quand aucune commande n'a été lancée. Sans nom de projet, la partie
 * projet est simplement absente — on n'écrit pas un séparateur orphelin.
 * @param {{commandWord?: string, projectName?: string, fallbackIndex?: number}} parts
 * @returns {string}
 */
export function terminalTabFullLabel(parts) {
  const p = parts || {};
  const mot = typeof p.commandWord === "string" ? p.commandWord.trim() : "";
  const projet = typeof p.projectName === "string" ? p.projectName.trim() : "";
  let tete;
  if (mot) {
    tete = mot;
  } else {
    const brut = Math.floor(Number(p.fallbackIndex));
    const index = Number.isFinite(brut) && brut > 0 ? brut : 1;
    tete = `${TERMINAL_LABEL_FALLBACK} ${index}`;
  }
  return projet ? `${tete}${TERMINAL_LABEL_SEPARATOR}${projet}` : tete;
}

/**
 * Tronque un libellé pour la place de l'onglet, avec « … ». La coupure tombe
 * sur une fin de mot quand c'est possible (dernier espace de la zone), sinon
 * au dernier caractère disponible — jamais de « … » collé à un espace.
 * @param {string} label libellé complet
 * @param {number} [maxChars]
 * @returns {string} ce qui s'affiche dans l'onglet
 */
export function truncateTerminalLabel(label, maxChars = TERMINAL_LABEL_MAX_CHARS) {
  if (typeof label !== "string") return "";
  const max = Number.isFinite(Number(maxChars)) ? Math.max(2, Math.floor(Number(maxChars))) : TERMINAL_LABEL_MAX_CHARS;
  if (label.length <= max) return label;
  const budget = max - 1; // une place pour « … »
  const zone = label.slice(0, budget);
  const dernierEspace = zone.lastIndexOf(" ");
  // Couper au milieu d'un mot est évité SI c'est possible : il faut qu'il
  // reste assez de texte pour que la coupure veuille encore dire quelque chose.
  if (dernierEspace > 0 && dernierEspace >= Math.floor(budget / 2)) {
    const coupe = zone.slice(0, dernierEspace).replace(/\s+$/, "");
    if (coupe) return `${coupe}…`;
  }
  return `${zone.replace(/\s+$/, "")}…`;
}

/**
 * LA décision de libellé d'un onglet terminal, en une seule fonction :
 * @param {{commandWord?: string, projectName?: string, fallbackIndex?: number, maxChars?: number}} parts
 * @returns {{full: string, display: string, title: string}}
 *   `full`   : le nom entier (« npm / pilot ») ;
 *   `display`: ce qui tient dans l'onglet (tronqué avec « … » si besoin) ;
 *   `title`  : le texte de l'infobulle — TOUJOURS le nom entier.
 */
export function terminalTabLabel(parts) {
  const full = terminalTabFullLabel(parts);
  const display = truncateTerminalLabel(full, parts && parts.maxChars);
  return { full, display, title: full };
}

/**
 * Un pas de la ligne en cours de frappe dans un terminal.
 *
 * `data` est ce que xterm.js envoie au PTY (ce que l'utilisateur tape, colle ou
 * valide). On en retire les séquences d'échappement (flèches, couleurs), on
 * gère le retour arrière, et on rend la ligne VALIDÉE quand la touche Entrée
 * est pressée. Une ligne vide (Entrée seule) ne rend rien : aucune commande
 * inventée, aucun clignotement du libellé.
 * @param {string} buffer ligne en cours (état précédent)
 * @param {string} data données reçues du clavier / du collage
 * @returns {{buffer: string, submitted: string|null}}
 */
export function typedLineStep(buffer, data) {
  let ligne = typeof buffer === "string" ? buffer : "";
  let validee = null;
  // Séquences ANSI (CSI) : elles ne composent jamais une commande.
  const texte = String(data == null ? "" : data).replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "");
  for (const ch of texte) {
    if (ch === "\r" || ch === "\n") {
      if (ligne.trim()) validee = ligne;
      ligne = "";
    } else if (ch === "\x7f" || ch === "\b") {
      ligne = ligne.slice(0, -1);
    } else if (ch < " ") {
      // Autres touches de contrôle (Ctrl+C, Tab, Échap…) : elles ne font pas
      // partie du nom de la commande.
      continue;
    } else {
      ligne += ch;
    }
  }
  return { buffer: ligne, submitted: validee };
}
