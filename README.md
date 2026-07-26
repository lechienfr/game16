# ⭐ Star vs Paparazzi

Jeu coop 3D asymétrique jouable dans le navigateur (PC + mobile).
Un joueur incarne la **Star**, les autres sont les **Paparazzi**.

## 🆕 Nouveautés v2
- Choix manuel de la Star dans le lobby (liste des pseudos + option "Aléatoire"), tirage au sort animé si aléatoire.
- Bouton "Forcer les commandes tactiles" dans le menu (utile si un appareil hybride n'est pas détecté automatiquement).
- Écran de révélation de rôle animé au démarrage de chaque partie.
- La Star porte une couronne dorée (masquée pendant le déguisement).
- Caméra en deux temps : un appui ouvre le viseur (+ un appareil photo 3D visible sur le personnage), un second appui déclenche la vraie capture.
- La photo envoyée à la Star est une vraie image (capture d'écran compressée), pas juste une notification.
- Musée : 3 salles reliées par des portes, avec tableaux, colonnes et socles.
- Cinéma : hall d'entrée avec guichet "TICKETS", salle de projection, et balcon (2e étage) relié par une rampe.
- Plage : mer, ligne d'écume, transats, parasols et immeubles en bord de mer.
- IA des PNG repensée : évitement des murs, virages progressifs (pas de rotation à 90°), déplacement en légers zigzags, pauses pour "regarder" les points d'intérêt (tableaux, guichet, écran...), et zones de forte affluence autour de ces points.
- Vitesse des PNG alignée sur la vitesse de déplacement des joueurs.

## 🆕 v7 : saut, textures du theatre, PNG enfonces dans le sol, spawn a l'entree

- **Saut** : touche Espace (configurable dans "Configurer les touches"), + bouton rond sur mobile. Petite physique simple (vitesse verticale + gravite), fonctionne aussi bien sur les cartes procedurales que sur les cartes chargees (theatre/backrooms).
- **Textures du theatre reparees** : le chargement automatique des textures par FBXLoader ne fonctionnait pas (chemins Windows d'origine mal resolus). Remplace par une table de correspondance manuelle nom-de-materiau -> fichier texture (`THEATER_MATERIALS`), appliquee directement apres le chargement du modele — fiable independamment de la resolution de chemin de FBXLoader.
- **PNG qui s'enfoncaient dans le sol** : leur hauteur etait fixee a 0 par defaut, qui ne correspondait pas forcement au vrai niveau du sol du modele charge. Ils suivent maintenant la hauteur reelle du sol (meme technique de raycast que le joueur), recalculee periodiquement pour rester performant avec beaucoup de PNG.
- **Spawn au theatre** : tout le monde apparait desormais pres de la vraie porte d'entree du batiment (objet `DoorFront*` du modele, trouve automatiquement), au lieu d'un point aleatoire dans la salle.
- **FNAF toujours pas integre** : meme fichier re-envoye, mêmes personnages proteges (Freddy, Chica, Roxy...). Toujours partant pour construire une carte originale dans cet esprit si voulu.

## 🆕 v6 : deplacement bloque + textures manquantes (theatre)

- **Plus personne ne pouvait bouger sur les cartes chargees (theatre/backrooms)** : la cause etait l'extraction automatique des colliders, qui prenait la boite englobante (AABB) de chaque mesh. Sur un vrai modele 3D, beaucoup de murs/meubles sont en angle — l'AABB d'un mur en diagonale devient bien plus grande que le mur reel et finit par bloquer une bonne partie de la piece (pour les joueurs ET les PNG). Corrige en passant a un **raycast sur la geometrie exacte** (peu importe sa rotation) pour les collisions horizontales des joueurs sur ces cartes ; les PNG, eux, ne testent plus de collision contre le modele charge (ils restent dans leur zone de deambulation mais peuvent visuellement traverser du mobilier interieur — compromis accepte pour garantir qu'ils bougent).
- **Textures manquantes sur le theatre** : le FBX embarque des chemins Windows d'origine (`\26_GwangjuTheater\GLB_Tex\...`). Un `LoadingManager` avec `setURLModifier` force desormais la resolution de chaque texture vers son nom de fichier reel dans `/theater/textures/`, peu importe le chemin d'origine.
- Les pots de fleurs / barils ajoutes manuellement continuent de bloquer normalement (joueurs et PNG), car ce sont des primitives simples (non tournees) generees par le jeu.

## 🆕 v5 : vraies cartes 3D (theatre / backrooms) + collisions multi-etages

**Important : la carte "FNAF Security Breach Atrium" n'a pas ete integree.** Les textures fournies (`freddy.png`, `chica.png`, `roxy.png`, etc.) sont les personnages et le design de la franchise commerciale *Five Nights at Freddy's*, protegee par le droit d'auteur — impossible de l'utiliser dans le projet. Les deux autres cartes (theatre, backrooms) ne posent pas ce probleme (batiment reel / decor generique) et ont ete integrees.

**Structure des fichiers (mise a jour)** : les cartes 3D sont a la racine du projet, pas dans `public/` :
```
project/
  theater/            -> GwangjuTheater.fbx + textures/
  backrooms/          -> Backrooms_Bake.obj + .mtl + textures/
  public/             -> client (HTML/CSS/JS)
  server/index.js      -> sert public/ ET theater/ + backrooms/ en statique
```

**Ce qui a change**
- `plage`, `musee` et `cinema` sont remplaces par `plage`, `theater` (Gwangju Theater, multi-etages) et `backrooms`.
- Chargement asynchrone des modeles 3D (FBX pour le theatre, OBJ+MTL pour les backrooms) avec un ecran de chargement.
- **Textures des backrooms compressees** : 251 Mo -> ~18,7 Mo (redimensionnees a 1024px, conversion PNG/JPEG selon la transparence reelle). Le `.mtl` d'origine n'etait pas fourni dans l'archive : il a ete reconstruit manuellement (`public/assets/maps/backrooms/Backrooms_Bake.mtl`).
- **Systeme de collision par hauteur** : chaque collider a desormais un `yMin`/`yMax`. Un mur du 2e etage ne bloque plus le rez-de-chaussee au meme endroit — les etages sont geres independamment.
- **Navigation multi-etages** : un raycast vertical fait suivre le sol au joueur (marches, escaliers, changement de niveau) sur les cartes chargees depuis un vrai modele 3D.
- **Extraction automatique des colliders** depuis les modeles charges (murs et meubles bloquent la traversee ; sols/plafonds sont ignores via un ratio hauteur/emprise, pour ne pas bloquer tout le monde).
- Ajout de **pots de fleurs et barils** (aucun des deux modeles telecharges n'en contenait a l'origine) avec leurs propres colliders, sur la plage, le theatre et les backrooms.
- Les PNG restent au rez-de-chaussee sur les cartes chargees (l'IA de foule ne gere pas encore la navigation d'escalier) ; le joueur, lui, peut explorer tous les etages.

**Limites connues / pistes pour la suite**
- La collision est une heuristique geometrique (hauteur/emprise des meshes) : de rares faux positifs/negatifs sont possibles sur des meubles inhabituels.
- Pour de tres gros modeles, le raycast de sol peut couter un peu de performance ; une bibliotheque de BVH (ex. `three-mesh-bvh`) accelererait cela si besoin.
- Si tu veux un 4e lieu dans l'esprit "parc d'attractions/animatronique" sans utiliser l'IP FNAF, je peux construire quelque chose d'original (formes/couleurs inventees).

## 🆕 v4 : bugs corriges + foule + nouveaux pouvoirs

**Bugs corriges**
- Cercle jaune fantome au milieu de l'ecran mobile : supprime (c'etait le "knob" residuel de la zone de regard).
- Foule autour d'un PNG tue par erreur : la Star peut desormais y circuler mais est fortement ralentie (au lieu d'etre totalement bloquee).

**Foule**
- Jusqu'a 150 PNG, avec apparence unique (teint de peau, cheveux, couleur de vetements, taille) par individu.
- Apparition progressive en debut de partie (formation echelonnee, pas tout d'un coup).
- La Star est ralentie quand elle traverse une zone dense de PNG (proportionnel au nombre de PNG autour d'elle).
- Foule dense (jusqu'a ~90 figurants) qui se rassemble autour d'un PNG tue par erreur, assez pour y cacher visuellement le Paparazzi.

**Nouveaux pouvoirs**
- Star : ❓ Interroger (3 utilisations par defaut) - vise un PNG/joueur proche pour savoir si c'est le Paparazzi.
- Star : 🧊 Freeze (10s, 1 utilisation par defaut) - immobilise tout le monde (joueurs + PNG) sauf elle.
- Paparazzi : 💣 Fumigene (2 par defaut) - nuage de fumee qui obscurcit l'ecran de quiconque (PNG y compris visuellement, mais concretement l'effet s'applique a la vue de tout joueur) se trouve a moins de 5m.
- Tous les compteurs sont configurables dans les parametres de la salle (hote uniquement).

**Touches personnalisables (PC)**
- Bouton "⌨️ Configurer les touches" sur l'ecran d'accueil : reassigne chaque action (deplacement, sprint, sniper, deguisement, camera, photo, interroger, freeze, fumigene).
- Sauvegarde automatiquement dans le navigateur (localStorage) pour les parties suivantes.

## 🛠️ Correctifs v3
- **Bug tactile critique corrigé** : la zone de "regard" (drag pour tourner la camera) recouvrait tout le bas de l'ecran et empechait de toucher le joystick de déplacement ET les boutons d'action. Elle est maintenant limitée à la partie haute de l'écran, au-dessus du joystick et des boutons.
- Maps agrandies (musée et cinéma notamment).
- Cinéma repensé : hall d'entrée avec guichet "TICKETS", puis 3 salles de projection distinctes (chacune avec son écran et ses rangées de sièges). Le 2e étage/balcon a été retiré.
- Les PNG sont maintenant assignés à une salle/zone précise et n'essaient plus de rejoindre des points inaccessibles derrière des murs (ce qui les faisait "buter" bêtement contre les cloisons).

## 🎮 Règles rapides
- **Paparazzi** : maintenir 📷 pour viser, relâcher pour prendre la photo (recharge 10s par défaut). Chaque photo réussie de la Star est envoyée à la Star.
- **Star** : 🏃 Courir, 🎯 Sniper (viser + cliquer/taper pour tirer), 🎭 Déguisement (prend le skin des PNG pendant X secondes).
  - Tuer un Paparazzi = 1 point. Tuer un PNG par erreur = zone bloquée 30s autour du corps ; 3 PNG tués = défaite.
- Le lobby fonctionne comme "Mocha Chameleon" : maintenez le cercle central pour tenter de devenir la Star, sinon tirage aléatoire.

## 🗂️ Structure du projet
```
project/
  server/index.js     -> serveur Node.js + Socket.io (logique de jeu autoritaire)
  public/              -> client (HTML/CSS/JS + Three.js via CDN)
  render.yaml          -> config de déploiement Render
  package.json
```

## ▶️ Lancer en local
```bash
npm install
npm start
```
Puis ouvre http://localhost:3000 (ouvre plusieurs onglets/appareils pour tester le multijoueur).

## 🚀 Déployer sur GitHub + Render

1. **Créer le dépôt GitHub**
   ```bash
   git init
   git add .
   git commit -m "Star vs Paparazzi - v1"
   git branch -M main
   git remote add origin https://github.com/<ton-pseudo>/star-vs-paparazzi.git
   git push -u origin main
   ```

2. **Déployer sur Render**
   - Va sur [render.com](https://render.com) → **New +** → **Web Service**
   - Connecte ton dépôt GitHub
   - Render détecte automatiquement `render.yaml` (Build: `npm install`, Start: `npm start`)
   - Clique sur **Deploy** — ton jeu sera accessible sur une URL du type `https://star-vs-paparazzi.onrender.com`

3. **Partager** l'URL à tes amis, chacun crée ou rejoint une salle avec un code à 5 caractères.

## ⚠️ Limites connues (v1)
- Les positions des PNG sont calculées de façon déterministe (même seed envoyée à tous les clients) plutôt que synchronisées en réseau, pour économiser la bande passante.
- La détection "photo réussie" (Star visible dans le cadre) et le tir au sniper sont calculés côté client puis validés simplement côté serveur (pas de simulation physique serveur complète) — suffisant pour une v1 coopérative entre amis, mais pas anti-triche.
- Pas de son, pas de lobby vocal, pas de système de comptes — à ajouter si besoin.

## 🔧 Prochaines améliorations possibles
- Mini-carte pour la Star
- Sons (déclic d'appareil photo, tir sniper, ambiance par map)
- Système de skins/cosmétiques
- Historique des parties / classement
