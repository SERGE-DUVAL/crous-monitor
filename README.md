# CROUS Monitor

Bot qui surveille les logements CROUS 24 h/24 et **prévient sur Telegram**
chaque personne autorisée dès qu'un logement correspondant à **ses** critères
(ville exacte, département, région, type, loyer, surface) se libère, avec le
lien pour réserver.

- **Sur invitation uniquement** : pas d'inscription. L'administrateur ajoute
  les numéros autorisés depuis la page cachée `/admin` (protégée par mot de passe).
- **Connexion par numéro de téléphone**, code à 6 chiffres reçu sur Telegram.
- **Filtres par personne** : par exemple « Paris » seulement (la commune, pas
  toute l'Île-de-France), ou plusieurs villes, départements, régions.
- Alertes pour les **nouveaux** logements et ceux **de nouveau disponibles**
  (annulations, libérations), sans doublon.

> Le bot lit l'API JSON publique que le site
> [trouverunlogement.lescrous.fr](https://trouverunlogement.lescrous.fr) utilise
> lui-même. Aucune protection n'est contournée, et le rythme reste modéré
> (une requête toutes les 2 minutes le jour, 10 la nuit, et ralentissement
> automatique si le site sature).

---

## Comment ça marche pour les utilisateurs

1. L'admin ajoute le numéro dans `/admin` puis envoie le message d'invitation
   (bouton « Copier »).
2. La personne ouvre le bot Telegram, appuie sur **Démarrer** puis
   **« Partager mon numéro »**. Telegram certifie que le numéro est bien le sien.
3. Sur le site, page `/connexion` : elle entre son numéro, reçoit un code sur
   Telegram, se connecte.
4. Dans **Mes alertes**, elle choisit ses villes (autocomplétion sur les
   communes officielles), départements, régions, types, budget… Un compteur
   montre en direct combien de logements correspondent.
5. À chaque scan, elle reçoit un message par logement (ou un récapitulatif s'il
   y en a beaucoup), avec le bouton « Réserver sur le CROUS ».

Commandes du bot : `/dernier` (logements disponibles pour moi), `/filtres`,
`/pause`, `/reprendre`, `/aide`.

## Architecture

```mermaid
flowchart LR
    CROUS["Site CROUS<br/>(API JSON publique)"] -->|toutes les 2 min| SCAN
    GEO["geo.api.gouv.fr<br/>(communes officielles)"] --> SCAN
    subgraph app["Un seul process Node.js"]
      SCAN["Scan + détection<br/>nouveau / revenu / retiré"] --> DB[("SQLite")]
      SCAN --> MATCH["Filtres de chaque<br/>utilisateur"]
      MATCH --> Q["File d'envoi Telegram<br/>(respect des limites)"]
      DB --> API["API + interface web<br/>/connexion · /alertes · /admin"]
      BOT["Bot Telegram<br/>(long polling)"] --> DB
    end
    Q --> TG["Telegram"]
    BOT <--> TG
```

**Stack :** Node 22 · TypeScript · Express · better-sqlite3 · Zod · Winston —
React 18 · Vite · Tailwind · React Router. Aucune dépendance externe pour
Telegram (appels HTTP directs).

## Démarrer en local

```bash
npm install
cp backend/.env.example backend/.env    # puis renseigne ADMIN_PASSWORD et TELEGRAM_BOT_TOKEN
npm run dev
```

- Interface : http://localhost:5173 — admin : http://localhost:5173/admin
- API : http://localhost:3000/api/health
- Sans `TELEGRAM_BOT_TOKEN`, tout fonctionne sauf l'envoi des codes et alertes.
- `SCRAPER_MODE=mock` dans `backend/.env` pour un simulateur hors ligne.

Créer le bot : dans Telegram, **@BotFather** → `/newbot` → copie le jeton dans
`TELEGRAM_BOT_TOKEN`.

En production, un seul process sert l'API **et** l'interface :

```bash
npm run build && npm start      # http://localhost:3000
```

## Héberger gratuitement

Voir **[docs/HEBERGEMENT_GRATUIT.md](docs/HEBERGEMENT_GRATUIT.md)** : Oracle Cloud
Always Free (le plus fiable, carte demandée en vérification), Railway (sans
carte, via le `Dockerfile`), ou un vieux PC / Raspberry Pi / téléphone Android
avec Cloudflare Tunnel.

## Configuration (backend/.env)

| Variable | Rôle | Défaut |
|---|---|---|
| `ADMIN_PASSWORD` | mot de passe de `/admin` (obligatoire en production, 12 caractères min.) | `admin-dev` en développement |
| `TELEGRAM_BOT_TOKEN` | jeton du bot (@BotFather) | — |
| `PUBLIC_URL` | adresse publique du site (liens dans les messages, cookies sécurisés en https) | `http://localhost:5173` |
| `DEFAULT_COUNTRY_CODE` | indicatif pour les numéros saisis en national (06…) | `33` |
| `CROUS_CHECK_INTERVAL_MINUTES` | minutes entre deux scans le jour (min. 1) | `2` |
| `CROUS_NIGHT_HOURS`, `CROUS_NIGHT_INTERVAL_MINUTES` | la nuit (heure de Paris), scans plus espacés | `1-6`, `10` |
| `CROUS_SEARCH_BBOX` | zone de recherche `ouest,sud,est,nord` | monde entier (outre-mer inclus) |
| `DISAPPEAR_AFTER_MISSED_SCANS` | scans manqués avant de considérer une annonce retirée | `2` |
| `GEO_LOOKUP` | noms officiels via geo.api.gouv.fr (`off` pour désactiver) | `on` |
| `TELEGRAM_GROUP_THRESHOLD` | fiches envoyées par scan (une par logement), le reste en résumé | `10` |
| `SESSION_DAYS` | durée de connexion | `30` |
| `DATABASE_PATH`, `LOG_DIR`, `LOG_LEVEL`, `PORT`/`API_PORT` | stockage, logs, port | voir `.env.example` |

## Sécurité

- Pas d'inscription : seuls les numéros ajoutés par l'admin peuvent se connecter.
- Le numéro est **prouvé par Telegram** (partage de contact vérifié), pas
  seulement déclaré.
- Codes à usage unique (10 min, 5 essais, 6 demandes/heure) ; sessions en
  cookie `httpOnly` ; seul le hachage des jetons est stocké.
- Limitation de débit sur la connexion et sur `/admin` ; écritures API en JSON
  uniquement (protection CSRF) ; en-têtes Helmet / CSP.
- Le jeton du bot et les mots de passe sont masqués dans les logs.

## Tests

```bash
npm test          # backend (Jest) + frontend (Vitest)
npm run typecheck
npm run lint
npm run smoke     # un vrai scan du site CROUS, sans rien écrire
```

## Structure

```
backend/src/
  scraper/      appel de l'API CROUS, parsing, normalisation
  geo/          communes / départements / régions (geo.api.gouv.fr + table locale)
  services/     scan, détection, filtres utilisateurs, notifications, monitoring
  telegram/     client, bot (commandes, liaison du numéro), file d'envoi, messages
  auth/         numéros, codes de connexion, sessions
  controllers/ routes/ middleware/ database/
frontend/src/
  pages/        Login, Dashboard, Alerts (mes alertes), HousingDetail, Admin
deploy/         systemd, nginx, sauvegarde SQLite
Dockerfile      image unique pour Railway / Northflank / Docker
```
