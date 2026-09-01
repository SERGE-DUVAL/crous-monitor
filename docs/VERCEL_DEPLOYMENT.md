# Déploiement du dashboard sur Vercel

Le frontend est une SPA React/Vite statique. Elle ne contient **aucun secret** et
ne fait que consommer l'API du backend hébergé sur Oracle Cloud.

> ⚠️ **SQLite ne doit jamais être déployée sur Vercel** : le filesystem y est
> éphémère et distribué. La base vit uniquement sur le VPS.

---

## Pré-requis

- Le backend est déployé et accessible en **HTTPS** (ex. `https://api.mon-domaine.tld`).
  Web Push impose HTTPS des deux côtés.
- Un compte Vercel relié au dépôt Git.

## 1. Importer le projet

1. Vercel → **Add New… → Project** → importez le dépôt.
2. **Root Directory** : `frontend`.
3. **Framework Preset** : Vite (détecté). Build `npm run build`, output `dist`.
   Le fichier [`frontend/vercel.json`](../frontend/vercel.json) fixe déjà :
   - le fallback SPA (`rewrites`),
   - les en-têtes du service worker (`/sw.js` : `no-cache`, `Service-Worker-Allowed: /`).

## 2. Variable d'environnement

**Settings → Environment Variables** :

| Name           | Value                          | Environments            |
|----------------|--------------------------------|-------------------------|
| `VITE_API_URL` | `https://api.mon-domaine.tld`  | Production, Preview, Dev |

Pas de slash final. Cette variable est lue au **build** (préfixe `VITE_`), donc
un changement nécessite un redéploiement.

## 3. Déployer

Push sur la branche par défaut → build automatique. Ou en CLI :

```bash
cd frontend
npm i -g vercel
vercel            # préversion
vercel --prod     # production
```

## 4. Autoriser l'origine côté backend

Sur le VPS, `backend/.env` :

```env
FRONTEND_URLS=https://mon-dashboard.vercel.app
```

Si l'URL se termine par `.vercel.app`, les URLs de **preview**
(`*.vercel.app`) sont automatiquement acceptées par le CORS. Pour un domaine
personnalisé, ajoutez-le à la liste (séparée par des virgules) et
`sudo systemctl restart crous-monitor`.

## 5. Vérifier

1. Ouvrez l'URL Vercel : le dashboard charge la liste des logements.
2. Si l'API est injoignable, un bandeau rouge « Connexion à l'API impossible »
   s'affiche (et non une page blanche).
3. **Paramètres** → collez l'`API_SECRET` dans « Jeton administrateur » →
   modifiez un critère → *Enregistrer* → 200.
4. Bouton **🔔 Activer les notifications** → le navigateur demande la permission →
   l'état passe à **🟢 Notifications activées**.

## Notes

- **Service worker** : servi à la racine (`/sw.js`) avec `Cache-Control: no-cache`
  pour que les mises à jour soient prises en compte.
- **Aperçus (previews)** : chaque PR obtient une URL `*.vercel.app` ; elles
  fonctionnent grâce à la règle CORS ci-dessus.
- **Domaine personnalisé** : Settings → Domains. Pensez à l'ajouter à
  `FRONTEND_URLS`.

## Dépannage

| Symptôme | Piste |
|---|---|
| Build échoue | `npm run build` en local d'abord ; vérifier la version Node (20) |
| Page blanche au refresh sur `/settings` | `vercel.json` absent ou mal pris en compte (rewrites SPA) |
| Requêtes API bloquées (CORS) | `FRONTEND_URLS` côté backend + backend en HTTPS |
| Notifications : rien ne se passe | backend sans clés VAPID, ou site non-HTTPS, ou permission refusée |
| SW pas mis à jour | vider le cache / `Application → Service Workers → Unregister` |
