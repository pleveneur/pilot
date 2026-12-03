// image-taille-reelle.test.js — VERROU du défaut signalé par le propriétaire :
// « quand j'ouvre une image dans un onglet, elle ne se voit pas correctement :
// il faut zoomer pour la lire ».
//
// Ce que le comportement attendu dit (et que ce fichier tient) :
//  1. une image s'affiche à sa TAILLE RÉELLE (1 pixel de l'image = 1 pixel à
//     l'écran), jamais étirée ;
//  2. si — et seulement si — elle ne tient pas dans la zone de l'onglet, elle
//     est DÉZOOMÉE juste assez pour tenir entièrement ;
//  3. les proportions sont toujours conservées ;
//  4. une petite image n'est JAMAIS agrandie ;
//  5. la décision est rejouée quand la zone change de taille (fenêtre
//     redimensionnée, onglet affiché après avoir été masqué) ;
//  6. le zoom manuel reste disponible PAR-DESSUS ce réglage.
//
// Le fichier ÉCHOUE sur le code d'avant le correctif (l'ancien `fitToWindow`
// abandonnait quand la zone mesurait 0 × 0 — cas réel d'un onglet encore
// masqué au chargement — et posait un `transform: scale()` qui ne changeait
// pas la boîte de l'image), et passe après.
//
// REGISTRE DES COMPORTEMENTS VALIDÉS — ENTRÉE N° 36
import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Faux DOM minimal (le dépôt n'embarque ni navigateur ni jsdom) : un nœud par
// balise, un rectangle MESURABLE (ce qui manquait au cas du bug), des
// écouteurs réellement appelables et un `ResizeObserver` observable.
// ---------------------------------------------------------------------------
const H = vi.hoisted(() => {
  class FakeEl {
    constructor(tag) {
      this.tagName = String(tag || "div").toUpperCase();
      this.children = [];
      this.style = {};
      this.dataset = {};
      this.className = "";
      this.innerHTML = "";
      this.textContent = "";
      this.listeners = new Map();
      this.bySelector = new Map();
      this.rect = { width: 0, height: 0 };
      this.isConnected = true;
      this.classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    removeEventListener() {}
    appendChild(c) {
      this.children.push(c);
      return c;
    }
    remove() {}
    focus() {}
    querySelector(sel) {
      if (!this.bySelector.has(sel)) this.bySelector.set(sel, new FakeEl("span"));
      return this.bySelector.get(sel);
    }
    querySelectorAll() {
      return [];
    }
    getBoundingClientRect() {
      return this.rect;
    }
    /** Déclenche un évènement des écouteurs posés sur ce nœud. */
    dispatch(type, ev) {
      for (const fn of this.listeners.get(type) || []) fn(ev);
    }
  }

  class FakeResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.cible = null;
      this.deconnecte = false;
      FakeResizeObserver.instances.push(this);
    }
    observe(el) {
      this.cible = el;
    }
    unobserve() {
      this.cible = null;
    }
    disconnect() {
      this.deconnecte = true;
      this.cible = null;
    }
  }
  FakeResizeObserver.instances = [];

  const doc = {
    createElement: (t) => new FakeEl(t),
    getElementById: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    body: new FakeEl("body"),
  };
  doc.head = new FakeEl("head");
  doc.getElementsByTagName = () => [doc.head];
  doc.createTextNode = (t) => ({ nodeValue: String(t) });
  globalThis.document = doc;
  globalThis.window = { addEventListener() {}, innerWidth: 1024, innerHeight: 768 };
  globalThis.ResizeObserver = FakeResizeObserver;

  return { FakeEl, FakeResizeObserver, imageToBase64: vi.fn() };
});

vi.mock("./preview.js", () => ({ imageToBase64: (...a) => H.imageToBase64(...a) }));

import {
  computeDisplaySize,
  createImageViewer,
  IMAGE_VIEWER_MARGIN,
  ZOOM_STEP,
} from "./image-viewer.js";

const DATA_URI = "data:image/png;base64,AAAA";

beforeEach(() => {
  H.imageToBase64.mockReset();
});

/** Monte une image dans un onglet dont la zone mesure `largeur` × `hauteur`. */
async function monterImage({ imageWidth, imageHeight, areaWidth, areaHeight }) {
  H.imageToBase64.mockResolvedValue(DATA_URI);
  const container = new H.FakeEl("div");
  const wrapper = await createImageViewer(container, "/bac/photo.png");
  const viewer = wrapper.children.find((c) => c.className === "image-viewer");
  const toolbar = wrapper.children.find((c) => c.className === "pdf-toolbar");
  const img = viewer.children.find((c) => c.tagName === "IMG");
  viewer.rect = { width: areaWidth, height: areaHeight };
  img.naturalWidth = imageWidth;
  img.naturalHeight = imageHeight;
  return { container, wrapper, viewer, toolbar, img };
}

/** Rejoue la décision comme le ferait un redimensionnement de la zone. */
function redimensionner(viewer, largeur, hauteur) {
  viewer.rect = { width: largeur, height: hauteur };
  for (const o of H.FakeResizeObserver.instances) {
    if (o.cible === viewer) o.cb([{ target: viewer }]);
  }
}

/** Rejoue le chargement de l'image (data URI décodé par le navigateur). */
function imageChargee(img) {
  if (typeof img.onload === "function") img.onload();
}

const px = (valeur) => Number.parseFloat(String(valeur));

describe("1. computeDisplaySize — la décision de dimensionnement", () => {
  it("une petite image garde sa taille réelle : elle n'est JAMAIS agrandie", () => {
    const taille = computeDisplaySize({
      imageWidth: 120,
      imageHeight: 80,
      areaWidth: 1400,
      areaHeight: 900,
    });
    expect(taille.scale, "aucun étirement pour remplir l'onglet").toBe(1);
    expect(taille.width).toBe(120);
    expect(taille.height).toBe(80);
  });

  it("une grande image est dézoomée juste assez pour tenir dans l'onglet, proportions gardées", () => {
    const taille = computeDisplaySize({
      imageWidth: 4000,
      imageHeight: 2000,
      areaWidth: 1000,
      areaHeight: 700,
    });
    // Largeur limitante : 1000 − marge.
    expect(taille.width).toBeLessThanOrEqual(1000 - IMAGE_VIEWER_MARGIN);
    expect(taille.height).toBeLessThanOrEqual(700 - IMAGE_VIEWER_MARGIN);
    // Proportions exactement conservées (2:1).
    expect(taille.width / taille.height).toBeCloseTo(2, 10);
    // « Juste assez » : la dimension limitante touche la zone disponible.
    expect(taille.width).toBeCloseTo(1000 - IMAGE_VIEWER_MARGIN, 10);
    expect(taille.scale).toBeLessThan(1);
  });

  it("une image plus haute que large est limitée par la hauteur, sans déformation", () => {
    const taille = computeDisplaySize({
      imageWidth: 500,
      imageHeight: 2000,
      areaWidth: 1200,
      areaHeight: 700,
    });
    expect(taille.height).toBeCloseTo(700 - IMAGE_VIEWER_MARGIN, 10);
    expect(taille.width / taille.height).toBeCloseTo(0.25, 10);
  });

  it("une zone de taille encore inconnue (onglet masqué) ne déforme rien : taille réelle", () => {
    const taille = computeDisplaySize({
      imageWidth: 1600,
      imageHeight: 900,
      areaWidth: 0,
      areaHeight: 0,
    });
    expect(taille).toEqual({ width: 1600, height: 900, scale: 1 });
  });

  it("le zoom manuel s'applique par-dessus le réglage automatique", () => {
    const base = { imageWidth: 4000, imageHeight: 2000, areaWidth: 1000, areaHeight: 700 };
    const auto = computeDisplaySize(base);
    const double = computeDisplaySize({ ...base, zoom: 2 });
    expect(double.scale).toBeCloseTo(auto.scale * 2, 10);
    expect(double.width / double.height).toBeCloseTo(2, 10);
  });

  it("une image à la taille exacte de la zone n'est ni agrandie ni réduite", () => {
    const taille = computeDisplaySize({
      imageWidth: 1000 - IMAGE_VIEWER_MARGIN,
      imageHeight: 100,
      areaWidth: 1000,
      areaHeight: 700,
    });
    expect(taille.scale).toBe(1);
  });
});

describe("2. le lecteur d'image applique cette décision", () => {
  it("une grande image est affichée dézoomée dès le chargement, sans transform", async () => {
    const { viewer, img, toolbar } = await monterImage({
      imageWidth: 4000,
      imageHeight: 2000,
      areaWidth: 1000,
      areaHeight: 700,
    });
    imageChargee(img);

    expect(px(img.style.width)).toBeCloseTo(1000 - IMAGE_VIEWER_MARGIN, 6);
    expect(px(img.style.width) / px(img.style.height)).toBeCloseTo(2, 6);
    // La boîte de l'image EST la taille peinte : plus de `transform` qui
    // laissait une zone de défilement à la taille réelle.
    expect(img.style.transform).toBeFalsy();
    expect(toolbar.querySelector(".pdf-zoom-level").textContent).not.toBe("100%");
    expect(viewer.children.length).toBe(1);
  });

  it("une petite image reste à sa taille réelle (1 pixel de l'image = 1 pixel)", async () => {
    const { img, toolbar } = await monterImage({
      imageWidth: 64,
      imageHeight: 48,
      areaWidth: 1000,
      areaHeight: 700,
    });
    imageChargee(img);
    expect(img.style.width).toBe("64px");
    expect(img.style.height).toBe("48px");
    expect(toolbar.querySelector(".pdf-zoom-level").textContent).toBe("100%");
  });

  it("l'image se réajuste quand l'onglet, masqué au chargement, s'affiche enfin", async () => {
    // Cas réel du défaut : au chargement la zone mesure 0 × 0.
    const { viewer, img, toolbar } = await monterImage({
      imageWidth: 2400,
      imageHeight: 1600,
      areaWidth: 0,
      areaHeight: 0,
    });
    imageChargee(img);
    // Rien n'est inventé tant que la zone est inconnue : taille réelle.
    expect(img.style.width).toBe("2400px");

    // L'onglet s'affiche : la zone devient mesurable.
    redimensionner(viewer, 1000, 700);
    expect(px(img.style.width)).toBeCloseTo(1000 - IMAGE_VIEWER_MARGIN, 6);
    expect(px(img.style.width) / px(img.style.height)).toBeCloseTo(1.5, 6);
    expect(toolbar.querySelector(".pdf-zoom-level").textContent).not.toBe("100%");

    // Fenêtre agrandie : l'image redevient sa taille réelle, jamais étirée.
    redimensionner(viewer, 3000, 2000);
    expect(img.style.width).toBe("2400px");
  });

  it("le zoom manuel survit au redimensionnement (il ne casse pas le réglage auto)", async () => {
    const { viewer, img, toolbar } = await monterImage({
      imageWidth: 4000,
      imageHeight: 2000,
      areaWidth: 1000,
      areaHeight: 700,
    });
    imageChargee(img);
    const auto = px(img.style.width);

    // Zoom avant par le bouton existant : un seul pas, par-dessus l'auto.
    const bouton = { dataset: { action: "zoom-in" }, closest: () => bouton };
    toolbar.dispatch("click", { target: bouton });
    const zoomee = px(img.style.width);
    expect(zoomee).toBeGreaterThan(auto);
    expect(zoomee / auto).toBeCloseTo(1 + ZOOM_STEP, 10);
    expect(px(img.style.width) / px(img.style.height)).toBeCloseTo(2, 6);

    // Redimensionnement : le réglage automatique est rejoué, le zoom reste.
    redimensionner(viewer, 2000, 1300);
    const attendu = (2000 - IMAGE_VIEWER_MARGIN) * (1 + ZOOM_STEP);
    expect(px(img.style.width)).toBeCloseTo(attendu, 6);

    // « Ajuster » (⊡) revient au réglage automatique.
    const ajuster = { dataset: { action: "fit" }, closest: () => ajuster };
    toolbar.dispatch("click", { target: ajuster });
    expect(px(img.style.width)).toBeCloseTo(2000 - IMAGE_VIEWER_MARGIN, 6);
  });
});
