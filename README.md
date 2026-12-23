# Ski Tracker

Script pour l'appli [Scripting](https://apps.apple.com/app/id6479691128) sur iPhone. Il mesure l'angle de carre et la vitesse en ski : un AirPod fixé sur la chaussure sert de capteur (gyroscope et accéléromètre), le GPS de l'iPhone donne la vitesse.

Auteur : Théo Libert

## Ce que l'appli mesure

- **Angle de carre** : inclinaison de la chaussure par rapport à la verticale, en degrés. Positif quand la chaussure est sur sa carre intérieure, négatif sur l'extérieure.
- **Inclinaison du corps** : calculée avec la physique du virage, tan(angle) = vitesse × rotation / g.
- **Vitesse et distance** : GPS de l'iPhone.
- **Virages** : un virage compte quand la carre dépasse 15°, que la chaussure tourne dans le sens du virage et que l'accéléromètre sent la force centrifuge. Les mouvements de pieds sur le télésiège ne comptent pas.
- **Descentes** : un trajet au-dessus de 8 km/h avec au moins 3 virages. En fin de descente, l'appli peut annoncer le résumé à voix haute.

L'angle ne vient pas directement de l'accéléromètre. En virage coupé, celui-ci mesure la gravité plus la force centrifuge, et leur somme passe dans l'axe de la jambe : il croit que la chaussure est droite. L'appli suit donc la verticale avec le gyroscope et la recale sur l'accéléromètre après avoir retiré la force centrifuge, calculée avec la vitesse GPS et la rotation de la chaussure. Sur une journée simulée, l'erreur typique est d'environ 2°, contre 27° avec l'accéléromètre seul.

## Ce qu'il faut

- Un iPhone sous iOS 17 ou plus récent.
- Des AirPods avec suivi des mouvements de la tête : AirPods Pro, AirPods 3 ou AirPods 4.
- L'appli Scripting (gratuite) avec **Scripting Pro** (achat intégré dans l'appli). Pro est nécessaire pour lire les capteurs des AirPods et pour continuer à mesurer écran verrouillé.

## Installation

1. Installer Scripting depuis l'App Store et prendre Scripting Pro.
2. Sur l'iPhone, ouvrir ce lien : [importer Ski Tracker dans Scripting](https://scripting.fun/import_scripts?urls=%5B%22https%3A%2F%2Fgithub.com%2FTheolibert-maker%2Fski-tracker%2Ftree%2Fmain%2FSki%20Tracker%22%5D). Scripting télécharge le dossier `Ski Tracker` de ce dépôt.

Autre méthode, depuis le PC : cloner le dépôt, lancer `npx scripting-cli start` dans le dossier, connecter l'appli Scripting au PC (même Wi-Fi) et choisir le projet `Ski Tracker`.

## Réglages de l'iPhone (une seule fois)

- Réglages > Bluetooth > (i) à côté des AirPods : désactiver « Détection automatique de l'oreille ». Sans ça, un écouteur sorti de l'oreille arrête d'envoyer ses mesures.
- Au premier lancement, autoriser « Mouvements et forme » et la localisation.
- Pour garder la vitesse écran verrouillé : Réglages > Confidentialité et sécurité > Service de localisation > Scripting > Toujours.

## Fixer l'écouteur

Je sors un seul écouteur et je laisse l'autre dans le boîtier fermé : c'est alors forcément celui de la chaussure qui envoie les mesures. Il va dans une petite pochette serrée sur le power strap (la sangle velcro en haut de la chaussure). Le sens n'a pas d'importance, le réglage s'en occupe, mais l'écouteur ne doit pas bouger par rapport à la chaussure.

## Réglage

Dans l'appli, « Faire le réglage » :

1. Choisir le pied qui porte l'écouteur.
2. Debout sur un sol plat, skis à plat, sans bouger : « Mesurer skis à plat ».
3. Genou vers l'intérieur, chaussure sur sa carre intérieure (15 à 30°), sans bouger : « Mesurer sur la carre intérieure ».
4. Vérifier en bas de l'écran : quand je penche la chaussure, l'angle suit.

Le réglage est à refaire si l'écouteur a été déplacé dans sa pochette.

## Sur les pistes

« Démarrer la séance », verrouiller le téléphone, le mettre en poche. L'appli garde l'écouteur, le GPS et l'enregistrement actifs en arrière-plan. Si la ligne « Arrière-plan » indique « refusé », activer l'option « Garder l'écran allumé ».

Les annonces vocales passent dans les AirPods. Avec un seul écouteur sorti, celui de la chaussure, on ne les entend pas. Pour les entendre, mettre le deuxième écouteur dans l'oreille, puis vérifier dans l'écran de réglage que le capteur indiqué est toujours celui de la chaussure.

En fin de journée, « Arrêter la séance » : le résumé s'affiche et la séance est enregistrée.

## Si l'écouteur n'envoie rien

La ligne « AirPods » de l'écran de séance (et l'écran de réglage) dit ce qui bloque :

- **non connectés** : les AirPods ne sont pas connectés à cet iPhone (connectés au Mac ou à l'iPad, par exemple). Sortir un écouteur du boîtier et vérifier dans Réglages > Bluetooth.
- **écouteur coupé** : iOS a déconnecté l'écouteur. C'est presque toujours « Détection automatique de l'oreille » restée activée, ou l'écouteur remis dans le boîtier.
- **aucune mesure** : connectés, mais rien n'arrive. Vérifier la détection de l'oreille et que le son de l'iPhone sort bien sur les AirPods (Centre de contrôle, sortie audio).

L'appli relance l'écouteur toute seule après 8, 16, 32 puis 60 secondes, et tout de suite quand l'écouteur se reconnecte. Le bouton « Relancer l'écouteur » le fait à la demande.

Le GPS indique « recherche… » tant qu'il n'a pas reçu de point. À l'intérieur, ça peut durer : le test se fait dehors.

## Après la séance

« Historique » liste les séances. « Exporter (.zip) » enregistre une séance dans Fichiers, par exemple dans iCloud Drive. Les données sont aussi dans Fichiers > Sur mon iPhone > Scripting > Ski Tracker > sessions.

Sur le PC, `analyse/analyse.py` crée un rapport HTML : courbes de carre, de vitesse et d'inclinaison, répartition des virages, tableau des descentes, trace GPS. Python 3.8 ou plus suffit, sans rien installer.

```
python analyse/analyse.py ski-2026-01-10_10-00-00.zip
```

Pour l'essayer sur une séance simulée :

```
python analyse/analyse.py exemple/seance-simulee
```

## Fichiers d'une séance

| Fichier | Contenu |
| --- | --- |
| `meta.json` | heure de début et réglage utilisé |
| `motion_0001.csv`, … | toutes les mesures de l'écouteur (environ 25 par seconde) et les angles calculés |
| `gps_0001.csv`, … | points GPS et vitesse |
| `turns.csv` | un virage par ligne : sens, carre, angle maximal, vitesse, charge |
| `summary.json` | résumé de la séance et des descentes |

Les mesures sont écrites sur l'iPhone toutes les 15 secondes. Si l'appli s'arrête d'un coup, on perd au plus les 15 dernières secondes.

## Limites

- L'angle est mesuré par rapport à la verticale, pas par rapport à la neige. En traversée, la pente s'ajoute. Pour comparer les virages entre eux, ça ne change rien.
- La correction de la force centrifuge suppose que la chaussure suit la trajectoire. Dans un virage très dérapé, elle est moins précise.
- Les calculs ont été vérifiés sur des données simulées, pas encore avec de vrais AirPods sur une piste. Chaque séance garde aussi l'angle calculé avec la gravité estimée par Apple (`edge_apple_deg`), pour comparer les deux méthodes sur le terrain.

## Développement

```
Ski Tracker/          le script importé dans l'appli
  index.tsx           point d'entrée
  script.json         nom, icône, version
  core/               calculs, sans dépendance à l'appli (testés sur PC)
  services/           AirPods, GPS, arrière-plan, enregistrement, voix, réglages
  views/              écrans
dev/                  simulateur de skieur, tests, déclarations des API de Scripting
analyse/analyse.py    rapport HTML sur PC
exemple/              séance simulée
```

Avec Node.js 20 ou plus :

```
npm install
npm run check    # vérification des types du script et des outils
npm test         # tests sur une journée de ski simulée
npm run sim      # affiche les résultats d'une journée simulée
npx tsx dev/sim/make-example.ts   # régénère exemple/seance-simulee
```

Les déclarations de `dev/types/` sont recopiées de la [documentation de Scripting](https://scriptingapp.github.io) et ne couvrent que les fonctions utilisées par le script.
