# Rapport — une image s'affiche à sa taille réelle (défaut « il faut zoomer pour la lire »)

Date : 2026-12-02 · Projet : Pilot · Commit de départ : `e29f650`

## 1. Symptôme constaté (le propriétaire)

> « Quand on ouvre une image dans un onglet, l'image ne se voit pas correctement :
> il faut zoomer pour la lire. »

Comportement attendu (décision du propriétaire, ferme) : une image s'affiche à
**sa taille réelle** (1 pixel de l'image = 1 pixel à l'écran) ; **si et seulement
si** elle dépasse la zone de l'onglet, elle est **dézoomée juste assez** pour
tenir entièrement ; **proportions toujours conservées** ; une **petite image
n'est jamais agrandie** ; le calcul est **refait** quand la fenêtre ou l'onglet
change de taille ; le **zoom manuel** reste disponible **par-dessus**.

## 2. Cause (deux défauts dans `src/js/image-viewer.js`)

1. **La mesure de la zone valait 0 × 0 au chargement.** `tabs.js` crée l'onglet
   avec `tab.wrapper.style.display = "none"` ; `createImageViewer` était appelé
   **avant** l'affichage, et `fitToWindow()` lisait
   `viewer.getBoundingClientRect()` : un élément masqué mesure `0 × 0`. La
   fonction avait une garde `if (containerRect.width && containerRect.height)` :
   elle **abandonnait silencieusement**, laissant le zoom à `1` → l'image
   s'affichait à sa taille réelle brute (une photo de 4000 px de large dans un
   onglet de 1000 px) → il fallait zoomer **arrière** plusieurs fois pour la lire.
   Aucun réajustement n'était prévu après coup : même une fois l'onglet affiché,
   la décision n'était jamais rejouée.
2. **Le zoom passait par `transform: scale()`.** Une transformation ne change
   pas la **boîte** de l'élément : l'image peinte était réduite, mais la zone
   défilante gardait la taille réelle (barres de défilement inutiles, image
   peinte en haut à gauche d'une boîte centrée de 4000 px). Le résultat à
   l'écran ne correspondait donc pas au calcul.

## 3. Correction

**Une seule décision de dimensionnement, à un seul endroit** : nouvelle
fonction **pure** `computeDisplaySize({ imageWidth, imageHeight, areaWidth,
areaHeight, zoom, margin })` → `{ width, height, scale }`, dans
`src/js/image-viewer.js` :

- image inconnue (pas encore décodée) → `{ 0, 0, 1 }` ;
- petite image qui tient → **taille réelle** (`scale = 1`, jamais agrandie) ;
- grande image → `min((zone − marge) / largeur, (zone − marge) / hauteur, 1)` :
  **un seul facteur pour les deux côtés** (proportions conservées, dézoom « juste
  assez ») ;
- **zone inconnue (0 × 0)** → taille réelle, aucune taille inventée ;
- `zoom` (facteur manuel, `1` = automatique) s'applique **par-dessus** le
  facteur automatique sans le modifier.

Dans le lecteur :

- la taille affichée est écrite en **pixels réels** (`img.style.width/height`) et
  **plus aucun `transform`** : la boîte de l'image EST ce qui est peint, donc
  aucun défilement parasite, aucun clignotement ;
- l'état conservé est **uniquement le facteur manuel** `userZoom` : boutons `−`
  `+`, touches `+`/`-`, `⊡` et `Ctrl+0` restent en place et « ajuster » revient au
  réglage automatique (`userZoom = 1`) ;
- un **seul observateur de taille partagé** (`ResizeObserver` + `WeakMap`, avec
  oubli automatique d'un élément détaché, repli `window.resize`) rejoue la
  décision quand la zone change de taille — c'est ce qui règle le cas « onglet
  masqué au chargement » : dès qu'il s'affiche, la taille passe de 0 à la vraie
  et l'image se réajuste ;
- un garde (`derniereTaille`) évite toute réécriture inutile (pas de boucle
  observateur → rendu → observateur).

Aucun format d'image retiré (`.png`, `.jpg/.jpeg`, `.gif`, `.webp`, `.svg`,
`.bmp` : rien n'a changé dans la détection de type), et **la logique des onglets
n'a pas été touchée** (conservation au changement de projet : `tabs.js`,
`tab-scoping.js` intacts — autre mission).

## 4. Test de verrouillage

`src/js/image-taille-reelle.test.js` — **REGISTRE DES COMPORTEMENTS VALIDÉS —
ENTRÉE N° 36** (10 tests) :

| Cas | Ce qui est vérifié |
|---|---|
| petite image 120 × 80 dans 1400 × 900 | `scale === 1`, `120 × 80` → **jamais agrandie** |
| grande image 4000 × 2000 dans 1000 × 700 | largeur = `1000 − 24`, hauteur ≤ `700 − 24`, ratio 2:1 exact, `scale < 1` |
| image 500 × 2000 dans 1200 × 700 | limitée par la **hauteur**, ratio 0,25 exact |
| zone inconnue 0 × 0 | `{ 1600, 900, 1 }` — aucune déformation inventée |
| `zoom: 2` | double exactement, ratio conservé |
| image à la taille exacte de la zone | `scale === 1` |
| lecteur, grande image chargée | `img.style.width` = `976 px`, ratio 2, **aucun `transform`**, libellé ≠ 100 % |
| lecteur, petite image chargée | `width: 64px`, `height: 48px`, libellé `100%` |
| **onglet masqué au chargement** puis affiché | taille réelle tant que la zone est 0 × 0, puis réajustée à `976 px` au premier affichage, puis retour à `2400 px` quand la fenêtre s'agrandit |
| zoom manuel `+` puis redimensionnement | l'image grandit d'un pas (`× 1,25`), le redimensionnement rejoue l'automatique **en gardant** le zoom, `⊡` revient à l'automatique |

**Preuve « échoue avant, passe après »** : avec `src/js/image-viewer.js`
restauré depuis `HEAD`, la suite donne **PASS (0) / FAIL (10)** — les dix cas
échouent (module sans `computeDisplaySize`, `fitToWindow` qui abandonne sur une
zone de 0 × 0, `transform` au lieu de la taille réelle). Avec la correction :
**10/10**.

## 5. Résultats réels des tests

```
npx vitest run src/js/image-taille-reelle.test.js   → PASS (10) FAIL (0)
npx vitest run src/js/image-taille-reelle.test.js   (code d'avant) → PASS (0) FAIL (10)
npx vitest run src/js/registre-comportements-valides.test.js → PASS (10) FAIL (0)
npm test → Test Files 349 passed (349)
           Tests 6208 passed | 7 skipped (6215), 0 échec
```

Aucun test assoupli, aucun test sauté (les 7 `skipped` sont antérieurs à cette
mission).

**Note honnête sur une exécution intermédiaire** : un passage de la suite
complète a fait échouer `scripts/verifier-demarrage.test.js` :: « refuse quand la
fenêtre reste sur l'écran de chargement (délai borné épuisé) ». Ce test ne lit ni
`image-viewer.js` ni aucun fichier de cette mission ; il passe **seul** (PASS 5 /
FAIL 0) et il est repassé **vert sur les deux exécutions complètes suivantes**
(6208 passés, 0 échec). C'est une dépendance de minutage sous charge parallèle,
antérieure et sans rapport avec ce correctif.

## 6. Documentation mise à jour

| Fichier | Modification |
|---|---|
| `README.md` | § Prévisualisations → **Images** : taille réelle, dézoom juste assez, jamais agrandie, réajustement automatique, zoom manuel par-dessus |
| `help/overview.md` | bloc `<!-- HELP:demarrage -->` : trois phrases utilisateur sur l'ouverture d'une image, puis `npm run build:handbook` |
| `help/handbook.md` | **régénéré** (jamais édité à la main) |
| `spec_pilot.md` | § Édition et prévisualisations : « images » décrit la décision unique `computeDisplaySize` et le réajustement |
| `spec_registre_comportements_valides.md` | **entrée n° 36** : le comportement et le test qui le protège |

## 7. Ce qui n'a pas été fait (volontairement)

- **Aucune version bumpée, aucune publication** (décision du propriétaire).
- **Aucune modification** de la logique de conservation/fermeture des onglets
  (`tabs.js`, `tab-scoping.js`) : elle appartient à l'autre mission.
- Aucun nouveau réglage, aucun format d'image retiré.
