// image-viewer.js — Prévisualisation d'image dans un onglet
//
// DIMENSIONNEMENT (décision du propriétaire, défaut « il faut zoomer pour lire
// l'image ») : une image s'affiche à sa TAILLE RÉELLE (1 pixel de l'image =
// 1 pixel à l'écran) ; si — et seulement si — elle ne tient pas dans la zone
// de l'onglet, elle est DÉZOOMÉE juste assez pour tenir entièrement, sans
// jamais casser les proportions ni agrandir une petite image. Le calcul est
// refait quand la zone change de taille (fenêtre redimensionnée, onglet
// affiché/masqué) et le zoom manuel (molette / boutons) reste PAR-DESSUS ce
// réglage : il ne peut ni l'effacer ni le figer.
//
// La décision de dimensionnement vit à UN SEUL endroit : `computeDisplaySize`
// (fonction pure, aucune lecture du DOM), et nulle part ailleurs.

import { imageToBase64 } from "./preview.js";

// Bornes de zoom (identiques aux boutons +/−)
export const ZOOM_MIN = 0.1;
export const ZOOM_MAX = 5;
export const ZOOM_STEP = 0.25;

// Marge laissée autour de l'image : les 12 px de padding de `.image-viewer`
// (`src/css/style.css`), des deux côtés.
export const IMAGE_VIEWER_MARGIN = 24;

/**
 * Calcule le nouveau zoom à partir du zoom courant et d'un delta (en pas).
 * Fonction pure, bornée entre ZOOM_MIN et ZOOM_MAX.
 * @param {number} scale - zoom courant (1 = 100%)
 * @param {number} delta - nombre de pas (+1 = zoom avant, −1 = zoom arrière)
 * @returns {number}
 */
export function computeZoom(scale, delta) {
  const next = scale + delta * ZOOM_STEP;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next));
}

/**
 * LA décision de dimensionnement d'une image dans son onglet. Fonction PURE :
 * elle ne lit ni le DOM ni le disque, elle ne fait que décider.
 *
 *  1. petite image (elle tient) → taille RÉELLE, jamais agrandie ;
 *  2. grande image → dézoomée JUSTE ASSEZ pour tenir entièrement ;
 *  3. proportions toujours conservées (un seul facteur pour les deux côtés) ;
 *  4. zone inconnue (onglet masqué, mesure non faite) → taille réelle ;
 *  5. `zoom` (facteur piloté par l'utilisateur, 1 = réglage automatique)
 *     s'applique PAR-DESSUS, sans jamais changer le calcul automatique.
 *
 * @param {object} params
 * @param {number} params.imageWidth  - largeur réelle de l'image (px)
 * @param {number} params.imageHeight - hauteur réelle de l'image (px)
 * @param {number} params.areaWidth   - largeur de la zone disponible (px)
 * @param {number} params.areaHeight  - hauteur de la zone disponible (px)
 * @param {number} [params.zoom=1]    - facteur de zoom manuel (1 = automatique)
 * @param {number} [params.margin=IMAGE_VIEWER_MARGIN] - marge autour de l'image
 * @returns {{width: number, height: number, scale: number}}
 */
export function computeDisplaySize({
  imageWidth = 0,
  imageHeight = 0,
  areaWidth = 0,
  areaHeight = 0,
  zoom = 1,
  margin = IMAGE_VIEWER_MARGIN,
} = {}) {
  const naturalWidth = Number(imageWidth) > 0 ? Number(imageWidth) : 0;
  const naturalHeight = Number(imageHeight) > 0 ? Number(imageHeight) : 0;
  const factor = Number(zoom) > 0 ? Number(zoom) : 1;

  // Taille réelle inconnue : rien à décider, aucun agrandissement inventé.
  if (!naturalWidth || !naturalHeight) return { width: 0, height: 0, scale: 1 };

  const availableWidth = Number(areaWidth) > 0 ? Number(areaWidth) - margin : 0;
  const availableHeight = Number(areaHeight) > 0 ? Number(areaHeight) - margin : 0;

  // Zone inconnue (onglet masqué) : taille réelle, jamais un étirement.
  const fit =
    availableWidth > 0 && availableHeight > 0
      ? Math.min(availableWidth / naturalWidth, availableHeight / naturalHeight, 1)
      : 1;

  const scale = fit * factor;
  return { width: naturalWidth * scale, height: naturalHeight * scale, scale };
}

// Un seul observateur de taille pour toutes les images ouvertes : la décision
// est rejouée quand la zone change de taille (fenêtre redimensionnée, onglet
// affiché après avoir été masqué). Le rendu est rangé dans une WeakMap pour
// qu'une image fermée ne retienne rien.
const rendusParElement = new WeakMap();
let observateurDeTaille = null;

function observerLaTaille(element, rendu) {
  if (typeof ResizeObserver !== "function") return false;
  if (!observateurDeTaille) {
    observateurDeTaille = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const renduCourant = rendusParElement.get(entry.target);
        if (!renduCourant) continue;
        // Élément retiré du document (onglet fermé) : on l'oublie.
        if (entry.target.isConnected === false) {
          rendusParElement.delete(entry.target);
          observateurDeTaille.unobserve(entry.target);
          continue;
        }
        renduCourant();
      }
    });
  }
  rendusParElement.set(element, rendu);
  observateurDeTaille.observe(element);
  return true;
}

/**
 * Crée un panneau de prévisualisation d'image
 * @param {HTMLElement} container
 * @param {string} filePath - chemin absolu du fichier image
 * @returns {Promise<HTMLElement>}
 */
export async function createImageViewer(container, filePath) {
  const wrapper = document.createElement("div");
  wrapper.className = "image-viewer-wrapper";
  // tabindex pour recevoir le focus clavier (nécessaire pour keydown)
  wrapper.tabIndex = 0;

  // Barre d'outils
  const toolbar = document.createElement("div");
  toolbar.className = "pdf-toolbar";
  toolbar.innerHTML = `
    <button class="pdf-btn" data-action="zoom-out" title="Zoom arrière">−</button>
    <span class="pdf-zoom-level">100%</span>
    <button class="pdf-btn" data-action="zoom-in" title="Zoom avant">+</button>
    <span class="pdf-sep">|</span>
    <button class="pdf-btn" data-action="fit" title="Ajuster à la fenêtre">⊡</button>
  `;
  wrapper.appendChild(toolbar);

  // Conteneur de l'image
  const viewer = document.createElement("div");
  viewer.className = "image-viewer";
  wrapper.appendChild(viewer);

  const img = document.createElement("img");
  viewer.appendChild(img);

  // État : le SEUL état conservé est le facteur de zoom piloté par
  // l'utilisateur (1 = « laisser l'image se régler toute seule »). La taille
  // affichée, elle, est toujours recalculée par `computeDisplaySize`.
  let userZoom = 1;
  let derniereTaille = "";

  function render() {
    const rect =
      typeof viewer.getBoundingClientRect === "function"
        ? viewer.getBoundingClientRect()
        : { width: 0, height: 0 };
    const size = computeDisplaySize({
      imageWidth: img.naturalWidth,
      imageHeight: img.naturalHeight,
      areaWidth: rect ? rect.width : 0,
      areaHeight: rect ? rect.height : 0,
      zoom: userZoom,
    });

    // Taille affichée en pixels réels : la boîte de l'image suit exactement ce
    // qui est peint (aucun `transform`), donc aucun défilement parasite.
    if (size.width > 0 && size.height > 0) {
      const cle = `${size.width}x${size.height}`;
      if (cle !== derniereTaille) {
        derniereTaille = cle;
        img.style.width = `${size.width}px`;
        img.style.height = `${size.height}px`;
      }
    }

    const niveau = toolbar.querySelector(".pdf-zoom-level");
    if (niveau) niveau.textContent = Math.round(size.scale * 100) + "%";
  }

  // Charger l'image en base64
  try {
    const dataUri = await imageToBase64(filePath);
    if (!dataUri) throw new Error("Impossible de charger l'image");
    img.onload = () => {
      render();
      wrapper.focus();
    };
    img.src = dataUri;
  } catch (err) {
    viewer.innerHTML = `<div class="pdf-error">❌ Erreur : impossible de charger l'image<br><small>${err.message || err}</small></div>`;
    // The caller never attaches the returned wrapper: attach it here so the
    // error frame is actually shown (success path attaches it further down).
    container.appendChild(wrapper);
    return wrapper;
  }

  function fitToWindow() {
    // « Ajuster » = revenir au réglage automatique (taille réelle si elle
    // tient, dézoomée juste assez sinon), puis rejouer la décision.
    userZoom = 1;
    derniereTaille = "";
    render();
  }

  // Événements toolbar
  toolbar.addEventListener("click", (e) => {
    const btn = e.target.closest(".pdf-btn");
    if (!btn) return;
    const action = btn.dataset.action;

    switch (action) {
      case "zoom-out":
        userZoom = computeZoom(userZoom, -1);
        render();
        break;
      case "zoom-in":
        userZoom = computeZoom(userZoom, 1);
        render();
        break;
      case "fit":
        fitToWindow();
        break;
    }
  });

  // Raccourcis clavier
  wrapper.addEventListener("keydown", (e) => {
    // Ctrl+0 = ajuster à la fenêtre (comportement existant)
    if (e.key === "0" && e.ctrlKey) {
      e.preventDefault();
      fitToWindow();
      return;
    }
    // + / = (Shift+=) et Ctrl+ = zoom avant ; − / _ (Shift+-) et Ctrl+- = zoom arrière
    const isZoomIn = e.key === "+" || e.key === "=";
    const isZoomOut = e.key === "-" || e.key === "_";
    if (isZoomIn) {
      e.preventDefault();
      userZoom = computeZoom(userZoom, 1);
      render();
    } else if (isZoomOut) {
      e.preventDefault();
      userZoom = computeZoom(userZoom, -1);
      render();
    }
  });

  container.appendChild(wrapper);

  // Réajustement quand la zone change de taille (fenêtre redimensionnée,
  // onglet affiché après avoir été masqué : sa taille passe de 0 à la vraie).
  if (!observerLaTaille(viewer, render) && typeof window !== "undefined" && window.addEventListener) {
    window.addEventListener("resize", render);
  }

  // L'image est peut-être déjà décodée (data URI en cache) : on rejoue la
  // décision tout de suite, puis au chargement.
  render();

  return wrapper;
}
