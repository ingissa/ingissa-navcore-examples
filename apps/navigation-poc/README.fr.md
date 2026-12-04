# NavCore Navigation POC

> **Exemple principal officiel** du SDK NavCore **2.1.0** — Application Expo / React Native démontrant un pipeline de navigation complet avec MapLibre et routage Valhalla.
>
> [English version (README.md)](./README.md)

Ce dossier est l'intégration officielle du POC dans `ingissa-navcore-examples`. Il constitue un **exemple vivant maintenu avec le SDK**, et non une démonstration statique.

---

## Ce que démontre ce POC

| Fonctionnalité | Détail |
|---|---|
| **Navigation bout en bout** | Valhalla → NavCore → rendu MapLibre |
| **Déviation depuis la position courante** | Bouton `"Simulate deviation here"` — sans reset de route |
| **Confirmation OFF_ROUTE** | FSM NavCore : fenêtre de 2 secondes basée sur les timestamps GPS |
| **Rerouting Valhalla** | Recalcul depuis la position exacte hors-corridor vers la destination d'origine |
| **Visualisation du corridor** | Route, corridor, trace GPS brute, trace snappée, trajectoire de déviation |
| **HUD diagnostique** | 10 métriques en temps réel, panneau repliable, états FSM live |
| **Asset véhicule** | Symbole PNG avec bearing NavCore, positionné sur la coordonnée snappée |
| **GPS foreground** | Permission et tracking réel sur device |
| **Replay de scénarios** | Fixtures JSON de scénarios de navigation reproductibles |
| **Guidage vocal natif** | `VoiceTriggerEngine` + `expo-speech`, activable depuis l'interface |
| **Heure d'arrivée** | `ETAEngine` local : durée restante et heure d'arrivée estimée |
| **Test tunnel manuel** | Test de dead reckoning explicite et isolé, avec bannière de position estimée |
| **Arrêt et reset** | Arrêt complet de la session ou rechargement de l'itinéraire initial |

> [!IMPORTANT]
> Ce POC démontre le comportement déterministe V2 clé : une sortie persistante du corridor fait évoluer l'état de `DEVIATING` vers `OFF_ROUTE` en utilisant les **timestamps GPS** (et non la vitesse de rendu React). Cela garantit un comportement déterministe indépendant des performances du device.

---

## Architecture du pipeline

```text
GPS fix
  → filtrage / bearing
  → snapping vers la géométrie de route
  → corridor dynamique
  → OffRouteFSM (DEVIATING → OFF_ROUTE après 2 s GPS)
  → progression / instructions / état public
  → rendu MapLibre + rerouting Valhalla
```

### Packages SDK utilisés

| Package | Version | Rôle |
|---|---|---|
| `@ingissa/navcore-core` | `^2.1.0` | Moteur de navigation, FSM, corridor |
| `@ingissa/navcore-react-native` | `^2.1.0` | Hooks React Native, `useNavCore`, sélecteurs |
| `@ingissa/navcore-simulator` | `^2.1.0` | Générateur de trajectoires de déviation |

---

## Prérequis

- Node.js 20+
- `npx expo` (Expo CLI)
- Émulateur Android ou appareil physique Android (débogage USB activé)
- **Outillage de build natif** (requis pour `@maplibre/maplibre-react-native` — Expo Go n'est **pas** compatible) :
  - **Android** : Android Studio / Android SDK + JDK 17 (`ANDROID_HOME` configuré) pour `npx expo run:android`
  - **iOS** (macOS uniquement) : Xcode + CocoaPods pour `npx expo run:ios`
- Connexion internet (utilise `https://valhalla1.openstreetmap.de` par défaut — voir [Directions Providers](../../docs/directions-providers.md) pour un Valhalla local, ou `EXPO_PUBLIC_ROUTE_MODE=fixture` hors ligne)
- Clé de licence NavCore Suite pour les modules Pro en production (voir [Licensing & Offline Verification](../../docs/licensing.md))

---

## Installation

```bash
cd apps/navigation-poc
npm install
```

---

## Configuration

```bash
cp .env.example .env
```

Éditer `.env` :

```env
APP_VARIANT=development
EXPO_PUBLIC_ROUTE_MODE=valhalla
EXPO_PUBLIC_VALHALLA_URL=https://valhalla1.openstreetmap.de
EXPO_PUBLIC_NAVCORE_LICENSE_KEY=<votre-token-de-licence>
EXPO_PUBLIC_NAVCORE_APPLICATION_ID=com.ingissa.navcore.poc
EXPO_PUBLIC_NAVCORE_DEV_MODE=true
```

> [!NOTE]
> Par défaut, `.env.example` utilise l'instance publique Valhalla (`https://valhalla1.openstreetmap.de`) afin que le routage live fonctionne immédiatement sans serveur local.

> [!NOTE]
> Pour utiliser un serveur Valhalla local à la place, définissez `EXPO_PUBLIC_VALHALLA_URL=http://10.0.2.2:8002` (depuis un émulateur Android) ou l'IP locale de votre machine (sur appareil physique). Passez `EXPO_PUBLIC_ROUTE_MODE=fixture` pour utiliser les fixtures JSON embarquées hors ligne.

> [!NOTE]
> Ce POC doit être lancé en **mode développement** avec `EXPO_PUBLIC_NAVCORE_DEV_MODE=true`. Cela déverrouille les modules Pro utilisés par la démonstration (voix, ETA et dead reckoning). En build de production (`globalThis.__DEV__ === false` ou `NODE_ENV === 'production'`), `isDev` est ignoré et une clé Suite liée à `applicationId` serait requise.

---

## Lancement

> [!IMPORTANT]
> Comme `navigation-poc` embarque des modules natifs (`@maplibre/maplibre-react-native`, `expo-location`), **lancer directement `npx expo start --dev-client` sur un émulateur ou téléphone vierge échoue avec l'erreur** :
> `CommandError: No development build (com.ingissa.navcore.poc) for this project is installed.`
> Il faut d'abord compiler et installer le development build (`npx expo run:android` ou `npx expo run:ios`).

### 1. Premier lancement (ou après ajout de dépendance native / changement de `APP_VARIANT`)

Démarrez votre émulateur Android (ou branchez un appareil en ADB), puis exécutez :

```bash
# Compile l'app Android native (com.ingissa.navcore.poc), l'installe et lance Metro
npx expo run:android

# Ou sous macOS pour iOS :
npx expo run:ios
```

### 2. Lancements suivants (une fois `com.ingissa.navcore.poc` installé)

```bash
# Démarre uniquement le serveur Metro pour le code JS/TS
npx expo start --dev-client
```

---

## États de navigation (HUD)

| Label HUD | Signification |
|---|---|
| `ON ROUTE` | Véhicule dans le corridor, navigation active |
| `APPROACHING ROUTE` | Session démarrée, déplacement vers le début de route |
| `DEVIATION · CONFIRMING FOR 2 s` | Hors corridor — FSM NavCore accumule le temps GPS |
| `OFF ROUTE · CONFIRMED` | 2 s écoulées hors corridor — rerouting déclenché |
| `RECALCULATING · REQUESTED` | Requête Valhalla dispatchée |
| `RECALCULATING · RECEIVED` | Valhalla a répondu, nouvelle route en cours d'application |
| `RECALCULATING · RESUMING` | Nouvelle route chargée, navigation repart |

---

## Scénario de déviation (démonstration principale)

1. Lancer une session de navigation (GPS réel ou point sur la carte)
2. Attendre l'état `ON ROUTE`
3. Appuyer sur **"Simulate deviation here"** — déclenche une trajectoire GPS simulée de 10 s / 51 points depuis la position courante
4. Observer `DEVIATION · CONFIRMING FOR 2 s` — NavCore chronomètre la sortie du corridor
5. Après ~2 secondes, `OFF ROUTE · CONFIRMED` apparaît et le rerouting commence
6. La trajectoire rose pointillée représente le chemin simulé ; la trace rouge marque la déviation confirmée

---

## Modes de replay

| Variable d'env | Valeur | Effet |
|---|---|---|
| `EXPO_PUBLIC_ROUTE_MODE` | `fixture` | Utilise les fixtures JSON au lieu de Valhalla |
| `EXPO_PUBLIC_NAVCORE_REPLAY_DIAGNOSTICS` | `true` | Logs détaillés de replay |
| `EXPO_PUBLIC_NAVCORE_CAPTURED_REPLAY` | `true` | Rejoue une trace capturée de wrong-turn |

## Fonctions de guidage

- **Voix** : le bouton `Voice on/off` active la synthèse vocale native. `VoiceTriggerEngine` choisit quand annoncer une instruction et évite les doublons ; `expo-speech` la prononce sur l'appareil.
- **ETA** : le panneau supérieur affiche la durée restante et l'heure d'arrivée calculées localement à partir de la vitesse lissée.
- **Test tunnel manuel** : `Test tunnel` lance pendant cinq secondes une prédiction de dead reckoning uniquement visuelle depuis le dernier ancrage GPS snappé. Elle ne fabrique jamais de fix GPS, n'avance pas la progression, et est arrêtée/désactivée pendant un replay, une déviation ou un recalcul. La bannière `TUNNEL TEST · POSITION ESTIMATED` la distingue du GPS réel.
- **Stop navigation** : arrête GPS, replay, TTS, rerouting et session NavCore. `Reset demo` recharge ensuite l'itinéraire d'origine et recrée une session propre ; il ne réutilise jamais une route reroutée.

---

## Limitations connues

- Android uniquement (iOS non testé)
- Pas de localisation en arrière-plan
- Les tuiles OpenFreeMap nécessitent une connexion internet (Valhalla peut être 100 % local)
- Pas de cartes hors-ligne
- La révocation de licence hors-ligne n'est pas instantanée (limitation inhérente au modèle de vérification locale)
