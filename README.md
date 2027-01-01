# APEX RUSH — Course GT 3D WebGL

Jeu de course 3D complet, jouable à la manette ou au clavier, sans aucune bibliothèque externe.
Rendu WebGL2 et audio 100 % procéduraux : polices, circuit, voitures, sons et musique sont générés par le code.

## Lancer le jeu

- **En ligne (GitHub Pages)** : https://herveheritier.github.io/apexRush/ — déployé automatiquement par GitHub Actions à chaque push sur `main` (workflow `.github/workflows/deploy.yml`).
- **Le plus simple en local** : double-cliquer sur `index.html` (fonctionne aussi en `file://`, testé).
- **Ou avec un serveur local** (recommandé si un navigateur limite `file://`) :

```bash
cd /home/herve/Documents/piste
python3 -m http.server 8000
# puis ouvrir http://localhost:8000/index.html
```

Navigateur récent avec **WebGL2** et **Gamepad API** : Chrome, Edge, Firefox, Chromium, Brave.

> Le son démarre au premier clic, à la première touche ou au premier bouton de manette (règle des navigateurs).
> Branchez la manette avant de lancer la page, puis appuyez sur un bouton pour qu'elle soit détectée.
> Dans un navigateur intégré (Simple Browser de VS Code, webview Electron), le son peut être bloqué par l'application : le jeu affiche alors un bandeau avec un lien pour ouvrir la page dans un onglet Chrome, Edge ou Firefox.

## Commandes

| Action | Manette (norme standard) | Clavier |
|---|---|---|
| Diriger | Stick gauche / croix | ↑ ↓ ← → ou Z Q S D |
| Accélérer | RT (analogique) | W / Z / ↑ |
| Freiner · marche arrière à l'arrêt | LT (analogique) | S / ↓ |
| Frein à main | A | Espace |
| Rapports (boîte manuelle) | X / B | E / F, PageUp / PageDown |
| Changer de caméra | Y | C |
| Réinitialiser sur la piste | LB | R |
| Regarder derrière | RB | B |
| Pause | Start | Échap / P |
| Valider dans les menus | A | Entrée |
| Retour | B | Échap |
| Naviguer | Croix / stick | Flèches |

La manette vibre sur les vibreurs, les dérapages et les chocs lorsque le navigateur le permet (`dual-rumble`).

## Contenu du jeu

- **Circuit des Pins** : 2,66 km, 9 virages, ligne de course, vibreurs, bacs à sable, glissières, tribunes, stands, arbres et montagnes.
- **Course rapide** : 2, 3, 5 ou 8 tours, 3, 5 ou 7 adversaires, 3 niveaux de difficulté.
- **Physique de course** : modèle bicyclette à 4 roues virtuelles, pneus Pacejka simplifiés, cercle de friction, report de charge, appui aérodynamique, V8 atmosphérique 6 rapports, propulsion, ABS / antipatinage / ESC désactivables, boîte automatique ou manuelle, marche arrière automatique.
- **Adversaires** : même moteur physique que le joueur, trajectoire de course, dépassements, évitement latéral et retour en piste automatique.
- **Affichage** : shader PBR simplifié (GGX, reflets d'environnement, brouillard), ciel et nuages procéduraux, ombres PCF, traces de pneus, fumée, poussière.
- **Interface** : menu, réglages persistants (`localStorage`), commandes, pause, HUD (position, tours, chronos, compte-tours, minimap, aides), écran de résultats, meilleur tour sauvegardé.
- **Audio** : moteur V8 synthétisé, pneus, vent, chocs, vibreurs, sons d'interface, compte à rebours, musique générative ; volumes réglables séparément.

## Réglages disponibles

Difficulté, nombre de tours, adversaires, boîte de vitesses, aides au pilotage, caméra (poursuite / capot), qualité graphique (basse / moyenne / haute), volumes général / musique / effets, vibrations.

## Architecture

```
index.html          structure du jeu et des écrans
css/style.css       interface, HUD, menus
js/math.js          vecteurs, matrices 4x4, bruit procédural
js/track.js         spline du circuit, ligne de course, profil de vitesse, grille
js/geometry.js      génération des maillages du monde et des voitures
js/input.js         manette (Gamepad API), clavier, navigation, vibrations
js/audio.js         moteur audio WebAudio (moteur, pneus, vent, musique)
js/renderer.js      renderer WebGL2 (PBR simplifié, ombres, particules, traces)
js/physics.js       voiture, moteur, pneus, boîte, aides, IA
js/ui.js            menus, réglages, HUD, tachymètre, minimap, résultats
js/game.js          états de jeu, tours, collisions, caméras, boucle
js/main.js          démarrage, chargement des ressources, exposition de débogage
```

Scripts classiques (pas de modules ES), aucune dépendance, aucun appel réseau : tout est local et procédural.

## Déploiement GitHub Pages

Le workflow `.github/workflows/deploy.yml` fait le build (vérification `node --check` des scripts, copie de `index.html`, `css/` et `js/` dans `_site/`) puis déploie sur GitHub Pages à chaque push sur `main`. Il peut aussi être lancé à la main (onglet Actions → « Deploy to GitHub Pages » → Run workflow).

Prérequis unique dans le dépôt : Settings → Pages → Source = **GitHub Actions**.

## Vérifications effectuées

Tests réalisés dans Chromium headless avec rendu logiciel (SwiftShader), WebGL2 :

- chargement du menu sans erreur console, en `http://` comme en `file://` ;
- course complète de 3 tours simulée avec un pilote automatique : 275 s, meilleurs tours ~1 min 30, écran de résultats et écarts cohérents ;
- manette standard simulée : navigation dans les menus, réglages, départ avec Start, stick analogique, gâchettes RT/LT, frein à main, X/B, Y, LB, RB, Start, vibrations ;
- pause, reprise, recommencer, réglages depuis la pause, retour au menu, boutons de résultats ;
- audio : `AudioContext` en état `running`, musique générative active, gain moteur non nul ;
- boucle temps réel (qualité basse) : départ, conduite, pause/reprise sans erreur.

Non vérifié : une manette physique, une carte graphique réelle et les navigateurs Firefox / Safari.
Le rendu tête-à-tête avec les adversaires et l'équilibrage fin peuvent encore être ajustés par le joueur via la difficulté et les aides.
