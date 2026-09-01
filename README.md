# CROUS Monitor

Bot de surveillance des logements CROUS, 24/7, avec notifications navigateur.

Il interroge périodiquement l'**API JSON publique** du site officiel
[`trouverunlogement.lescrous.fr`](https://trouverunlogement.lescrous.fr),
détecte les **nouveaux** logements, applique des **filtres configurables**,
stocke tout dans **SQLite**, expose une **API REST** et pousse une
**notification Web Push** dès qu'un logement correspondant apparaît.

> Aucune protection n'est contournée : pas de CAPTCHA, pas d'authentification, pas
> d'anti-bot. L'endpoint utilisé est celui que le site appelle lui-même depuis le
> navigateur. Fréquence de scan volontairement modérée (5 min par défaut,
> minimum 3).

---

## Architecture

```mermaid
flowchart TD
    subgraph net[Internet]
      CROUS["CROUS<br/>api/fr/search/&lt;toolId&gt;"]
    end

    subgraph oci["Oracle Cloud VPS (Ubuntu, 24/7)"]
      direction TB
      SCR["Scraper HTTP<br/>(fetch + retry/backoff)"]
      PAR["Parser + Normalizer<br/>(fonctions pures)"]
      SVC["Détection d'événements<br/>(transaction SQLite)"]
      FIL["Filtres"]
      DB[("SQLite<br/>housing · notification · run · config · push_subscription")]
      SCH["Scheduler<br/>(setTimeout, 1 scan à la fois)"]
      API["API REST Express<br/>(Helmet · CORS · rate-limit · auth)"]
      PUSH["Web Push (VAPID)"]
      SCR --> PAR --> SVC --> FIL --> DB
      SCH --> SCR
      DB --> API
      FIL --> PUSH
    end

    subgraph vercel["Vercel"]
      UI["Dashboard React<br/>logements · filtres · tri · notifications"]
    end

    CROUS -->|"HTTPS (POST JSON)"| SCR
    API -->|"HTTPS"| UI
    PUSH -->|"Web Push"| BROW["Navigateur"]
    UI --> BROW
    BROW --> USER(("🔔 Utilisateur"))
```

Pipeline volontairement **découplé** (`récupération → parsing → normalisation →
filtrage → persistance`) : si le HTML/JSON du CROUS change, seuls
`scraper/` et `crous.normalizer.ts` sont à retoucher.

**Stack :** Node 20 · TypeScript strict · Express · better-sqlite3 · Zod ·
web-push · Winston — React 18 · Vite · TailwindCSS · React Router · Axios.

---

## Structure

```
crous-monitor/
├── backend/
│   ├── src/
│   │   ├── config.ts              # env validé par zod, gelé
│   │   ├── database/              # connexion SQLite + repository
│   │   ├── scraper/               # http scraper, parser (pur), normalizer, mock
│   │   ├── services/              # housing · filter · notification · push · monitoring
│   │   ├── scheduler/             # boucle setTimeout, backoff, anti-chevauchement
│   │   ├── middleware/            # auth (Bearer) · validate (zod) · rate-limit · errors
│   │   ├── routes/ + controllers/ # API REST
│   │   └── __tests__/             # unitaires + intégration + API + persistance + concurrence
│   ├── scripts/                   # smoke-live.ts (API réelle) · soak.ts (endurance)
│   ├── ecosystem.config.cjs       # PM2
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── pages/                 # Dashboard · HousingDetail · Settings
│   │   ├── components/            # Layout · HousingCard · Filters · NotificationButton …
│   │   ├── hooks/                 # useDashboardData · usePushNotifications
│   │   └── lib/                   # api (axios) · filtering (pur) · format
│   ├── public/sw.js               # service worker Web Push
│   └── vercel.json
├── deploy/                        # systemd unit · nginx · backup cron
├── docs/                          # guides Oracle Cloud & Vercel
└── .env.example
```

---

## Installation locale

Pré-requis : **Node 20+**, et de quoi compiler `better-sqlite3`
(`build-essential` + `python3` sur Linux ; rien de plus sur Windows/macOS avec
les outils de build habituels).

```bash
git clone <repo> crous-monitor
cd crous-monitor
npm install                 # installe backend + frontend (workspaces)

cp backend/.env.example  backend/.env
cp frontend/.env.example frontend/.env
```

### Lancer

```bash
npm run dev                 # backend (:3000) + frontend (:5173) en parallèle
# ou séparément
npm run dev:backend
npm run dev:frontend
```

Pour tout tester **sans jamais appeler le CROUS**, mettez `SCRAPER_MODE=mock`
dans `backend/.env` : un simulateur en mémoire génère des logements qui
apparaissent / disparaissent / réapparaissent.

---

## Variables d'environnement

### Backend (`backend/.env`) — référence complète dans `backend/.env.example`

| Variable | Défaut | Rôle |
|---|---|---|
| `NODE_ENV` | `development` | `development` \| `test` \| `production` |
| `API_PORT` | `3000` | Port d'écoute de l'API |
| `API_SECRET` | *(obligatoire en prod)* | Jeton `Bearer` des endpoints admin (`PUT /api/config`, `POST /api/monitoring/run`) |
| `FRONTEND_URLS` | `http://localhost:5173` | Origines CORS autorisées (CSV). Si une entrée finit par `.vercel.app`, les previews `*.vercel.app` sont acceptées |
| `DATABASE_PATH` | `./data/crous-monitor.db` | Fichier SQLite (**jamais sur Vercel**) |
| `LOG_DIR` / `LOG_LEVEL` | `./logs` / `info` | Logs fichier (rotation 5 Mo × 5) + console |
| `SCRAPER_MODE` | `live` | `live` (API réelle) \| `mock` (simulateur) |
| `CROUS_BASE_URL` | `https://trouverunlogement.lescrous.fr` | |
| `CROUS_TOOL_ID` | *(auto)* | `idTool` de la campagne. Vide = découverte auto depuis la page d'accueil |
| `CROUS_SEARCH_BBOX` | `-10,40,15,52` | Zone `ouest,sud,est,nord` (degrés). Défaut ≈ France métropolitaine |
| `CROUS_PAGE_SIZE` | `500` | Taille de page de l'API |
| `CROUS_CHECK_INTERVAL_MINUTES` | `5` | Intervalle entre scans (**min 3**) |
| `CROUS_REQUEST_TIMEOUT_MS` | `30000` | Timeout HTTP |
| `CROUS_MAX_RETRIES` | `3` | Tentatives par requête (backoff exponentiel) |
| `CROUS_BACKOFF_MAX_MINUTES` | `30` | Plafond du backoff après erreurs répétées |
| `NOTIFY_ON_REAPPEAR` | `true` | Notifier quand un logement disparu réapparaît |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | — | Web Push (`npx web-push generate-vapid-keys`) |

### Frontend (`frontend/.env`)

| Variable | Exemple | Rôle |
|---|---|---|
| `VITE_API_URL` | `https://api.mon-domaine.tld` | URL publique du backend (lue au build) |

---

## Base de données

SQLite, créée et migrée **automatiquement** au premier démarrage
(`CREATE TABLE IF NOT EXISTS`, idempotent). Tables : `housing`, `notification`
(unique `(externalId, type)` → zéro doublon), `search_configuration`,
`monitoring_run`, `push_subscription`. Mode WAL, `busy_timeout` 5 s.

Sauvegarde : `deploy/backup-db.sh` (voir doc Oracle Cloud).

---

## Scripts

```bash
# À la racine
npm run dev            # dev backend + frontend
npm run build          # build des deux
npm test               # tests backend (jest)
npm start              # backend en mode production (après build)

# backend/
npm run smoke          # 1 appel RÉEL à l'API CROUS → parse → échantillon
npm run soak           # test d'endurance accéléré (mock) : mémoire, concurrence, dédup
npm run typecheck      # tsc --noEmit (src + scripts + tests)

# frontend/
npm test               # tests vitest + Testing Library
npm run build          # tsc + vite build
npm run preview        # sert le build
```

---

## Tests

```bash
cd backend  && npm test      # 71 tests : parsing, normalisation (fixture réelle),
                             # filtres, détection new/reappeared/disappeared,
                             # dédup notifications, API (auth 401/200, validation,
                             # rate-limit), persistance après "redémarrage",
                             # non-chevauchement de deux scans
cd frontend && npm test      # 15 tests : filtrage/tri purs, rendu dashboard,
                             # bandeau API injoignable, flux permission notifications
```

Test bout-en-bout **contre le vrai CROUS** :

```bash
cd backend && npm run smoke
# -> "<- 26 items ... Normalisé 26 housings" + échantillon parsé
```

---

## Production

```bash
npm run build
cd backend && npm start        # ou via PM2 / systemd (voir docs/)
```

### Déploiement

- **Backend → Oracle Cloud Free Tier** : [`docs/ORACLE_CLOUD_DEPLOYMENT.md`](docs/ORACLE_CLOUD_DEPLOYMENT.md)
  (instance Ubuntu, Node 20, PM2 **ou** systemd, Nginx + Certbot, pare-feu,
  sauvegardes, redémarrage auto après crash/reboot).
- **Frontend → Vercel** : [`docs/VERCEL_DEPLOYMENT.md`](docs/VERCEL_DEPLOYMENT.md)
  (root `frontend`, `VITE_API_URL`, `vercel.json`).

---

## Notifications navigateur

1. Le backend doit avoir des **clés VAPID** (`npx web-push generate-vapid-keys`
   → `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`).
2. Le dashboard doit être servi en **HTTPS** (Vercel l'est ; en local
   `http://localhost` est toléré par les navigateurs).
3. Dans le dashboard : bouton **🔔 Activer les notifications** → accordez la
   permission. L'état affiche **🟢 Notifications activées** / **⚪ désactivées**.
4. À chaque nouveau logement filtré, le service worker (`/sw.js`) affiche :

   ```
   🔔 CROUS Monitor — Nouveau logement disponible
   T1 · Résidence Jean Zay
   Paris · 20 m²
   390 €/mois
   ```

   Clic → ouvre la fiche CROUS.

Les abonnements invalides (HTTP 404/410) sont purgés automatiquement.

**Limite connue :** la *livraison* Web Push de bout en bout exige un vrai
navigateur + HTTPS. Les tests automatisés couvrent la plomberie (enregistrement
de l'abonnement, appel à `web-push`) ; la réception se vérifie manuellement
(étapes ci-dessus), testée sur Chromium.

---

## API REST

| Méthode | Route | Auth | Description |
|---|---|---|---|
| GET | `/api/health` | — | Vivacité |
| GET | `/api/status` | — | État complet : dernière/prochaine vérif, durée, compteurs, erreurs, filtres actifs |
| GET | `/api/housings` | — | Liste (query : `status`, `city`, `type`, `sort`, `limit`) |
| GET | `/api/housings/:id` | — | Détail |
| GET | `/api/notifications` | — | Historique des alertes émises |
| GET | `/api/config` | — | Configuration + filtres actifs + clé VAPID publique |
| PUT | `/api/config` | 🔒 Bearer | Modifier les critères |
| POST | `/api/monitoring/run` | 🔒 Bearer | Déclencher un scan (409 si déjà en cours) |
| GET | `/api/push/vapid-public-key` | — | Clé publique VAPID |
| POST | `/api/push/subscribe` | — | Enregistrer un abonnement (validé) |
| DELETE | `/api/push/unsubscribe` | — | Supprimer un abonnement |

Réponses d'erreur uniformes : `{ "error": { "code", "message", "details?" } }`.
Helmet, CORS restreint, rate-limiting (240 req/min global, 20/min sur les
actions admin). SQLite n'est jamais exposée directement.

---

## Détection des événements

| Situation | Action |
|---|---|
| Logement inconnu | insertion + notification (si filtres OK) |
| Logement déjà connu | mise à jour des champs, **pas** de nouvelle notification |
| Logement absent des résultats | statut → `disappeared` |
| Logement `disappeared` qui revient disponible | statut → `available` + notification `reappeared` (si `NOTIFY_ON_REAPPEAR`) |

Dédup garantie par l'index unique `notification(externalId, type)`.

---

## Maintenance & dépannage

- **Logs** : `backend/logs/combined.log` + `error.log` (JSON, rotation). Console
  lisible. Secrets rédigés (`[redacted]`).
- **État en direct** : `GET /api/status` ou `pm2 logs` / `journalctl -u crous-monitor -f`.
- **Le bot ne détecte rien** : vérifier `/api/status` (`lastRunAt`, `lastError`),
  `SCRAPER_MODE`, la connectivité. `npm run smoke` teste l'accès CROUS.
- **`503 CROUS_UNAVAILABLE`** : site CROUS indisponible ou `idTool` changé — le
  bot réessaie seul (backoff). Forcer `CROUS_TOOL_ID` si nécessaire.
- **Notifications muettes** : clés VAPID ? HTTPS ? permission accordée ?
- **`charges` toujours vides** : l'API CROUS ne les expose pas ; les *frais de
  réservation* (`bookingData.amount`) sont affichés à la place.
- **Base après mise à jour** : conservée (schéma idempotent).

---

## Conformité

Projet à usage **personnel / éducatif**. Il n'utilise que l'API publique du
CROUS, à fréquence modérée, sans contourner aucune protection ni automatiser de
réservation. Respectez les CGU du site.
