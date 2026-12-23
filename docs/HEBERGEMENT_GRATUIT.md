# Héberger CROUS Monitor gratuitement

L'application est **un seul programme Node.js** : il scanne le site du CROUS,
fait tourner le bot Telegram et sert l'interface web. Il lui faut :

- tourner **24 h/24** (sinon pas d'alerte) ;
- un **disque qui ne s'efface pas** (base SQLite : utilisateurs, filtres, annonces) ;
- ~150 Mo de RAM. Aucune base de données externe, aucun navigateur headless.

Le bot Telegram fonctionne en *long polling* : c'est lui qui appelle Telegram,
aucun port entrant n'est nécessaire pour les alertes. Un port (ou un tunnel)
ne sert que pour la page web (connexion, filtres, /admin).

| Option | Carte bancaire | Toujours allumé | Disque persistant | Remarque |
|---|---|---|---|---|
| **1. Oracle Cloud Always Free** | oui (vérification, 0 €) | oui | 50–200 Go | Le meilleur si tu as une carte |
| **2. Railway (offre Free)** | non | oui en pratique* | 0,5 Go | 5 $ d'usage offerts/mois, l'app en consomme ~1–2 $ |
| **3. Vieux PC / Raspberry Pi / téléphone Android (Termux)** | non | tant qu'il est branché | oui | 0 € mais coupe si courant/box coupe |

\* Railway peut mettre en veille un service sans trafic sortant ; le bot
interroge Telegram en continu, il ne devrait donc pas s'endormir. Vérifie les
premiers jours dans `/admin` (« Dernier succès » doit avancer toutes les 2 minutes).

À éviter : Render, Koyeb, Vercel, Netlify (mise en veille et/ou disque
effacé à chaque redémarrage → tu perdrais les utilisateurs).

---

## Avant tout : créer le bot Telegram (2 minutes)

1. Dans Telegram, ouvre **@BotFather** → `/newbot`.
2. Donne un nom (ex. « Alertes CROUS ») puis un identifiant finissant par `bot`
   (ex. `alertes_crous_lea_bot`).
3. BotFather répond avec un **jeton** du type `123456789:AAH…`. Garde-le secret :
   c'est la valeur de `TELEGRAM_BOT_TOKEN`.

Variables à définir partout (fichier `backend/.env` ou variables de l'hébergeur) :

```env
NODE_ENV=production
ADMIN_PASSWORD=un-mot-de-passe-long-que-toi-seul-connais
TELEGRAM_BOT_TOKEN=123456789:AAH...
PUBLIC_URL=https://adresse-de-ton-site
```

> Une seule instance à la fois avec le même jeton : si deux copies tournent
> (ex. ton PC + le serveur), Telegram refuse la seconde (erreur 409 « Conflict »).

---

## Option 1 — Oracle Cloud Always Free

1. Crée un compte sur cloud.oracle.com (carte demandée pour vérification, non
   débitée ; les cartes prépayées sont souvent refusées).
2. **Compute → Instances → Create instance** : image **Ubuntu 22.04 ou 24.04**,
   shape `VM.Standard.E2.1.Micro` (AMD, toujours gratuite) ou
   `VM.Standard.A1.Flex` 1 OCPU / 6 Go (ARM). Ajoute ta clé SSH publique.
3. *Conseil* : passe le compte en « Pay As You Go » (tu restes à 0 € tant que tu
   n'utilises que l'Always Free) : Oracle ne récupère alors plus les VM peu
   actives.
4. Ouvre les ports 80 et 443 : **Networking → VCN → Security Lists → Ingress
   rules** (TCP 80, 443 depuis 0.0.0.0/0), puis sur la VM :

```bash
sudo iptables -I INPUT 6 -p tcp --dport 80  -j ACCEPT
sudo iptables -I INPUT 6 -p tcp --dport 443 -j ACCEPT
sudo netfilter-persistent save
```

5. Installe Node 22 et le projet :

```bash
sudo apt update && sudo apt install -y build-essential python3 git nginx certbot python3-certbot-nginx
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs
git clone <URL_DE_TON_DEPOT> ~/crous-monitor && cd ~/crous-monitor
npm ci && npm run build
cp backend/.env.example backend/.env && nano backend/.env   # variables ci-dessus
```

6. Lance-le comme service (redémarre tout seul après crash ou reboot) :

```bash
sudo cp deploy/crous-monitor.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now crous-monitor
journalctl -u crous-monitor -f          # « Listening on port 3000 », « Telegram bot ready: @… »
```

7. Adresse web en HTTPS. Pas de nom de domaine ? Prends un sous-domaine gratuit
   sur **duckdns.org** (ex. `crous-lea.duckdns.org`) pointant vers l'IP de la VM :

```bash
sudo cp deploy/nginx.conf.example /etc/nginx/sites-available/crous-monitor
sudo sed -i 's/crous.your-domain.tld/crous-lea.duckdns.org/' /etc/nginx/sites-available/crous-monitor
sudo ln -s /etc/nginx/sites-available/crous-monitor /etc/nginx/sites-enabled/ && sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d crous-lea.duckdns.org
```

   Mets `PUBLIC_URL=https://crous-lea.duckdns.org` dans `backend/.env`, puis
   `sudo systemctl restart crous-monitor`.

8. Sauvegarde quotidienne de la base :
   `crontab -e` → `0 3 * * * /home/ubuntu/crous-monitor/deploy/backup-db.sh`

Mise à jour : `cd ~/crous-monitor && git pull && npm ci && npm run build && sudo systemctl restart crous-monitor`
(la base est migrée automatiquement).

---

## Option 2 — Railway (sans carte bancaire)

Ce qu'il faut savoir :

- l'offre Free donne **5 $ d'usage par mois**, sans carte. L'application
  consomme environ 100 Mo de RAM et presque pas de CPU : compte
  **1 à 2 $ par mois**, à vérifier dans l'onglet *Usage* de Railway ;
- limites : 0,5 Go de RAM et un volume de 0,5 Go (la base fait quelques Mo) ;
- Railway endort les services **sans trafic sortant**. Le bot appelle
  Telegram toutes les 30 secondes et le CROUS toutes les 2 minutes : il ne
  devrait jamais s'endormir. Vérifie-le les premiers jours dans `/admin`.

### Étape 1 — Mettre le code sur GitHub

Le dépôt `crous-monitor` de ton compte GitHub reçoit les modifications
(`git add -A`, `git commit`, `git push`). Il est **public** : c'est sans
risque, car aucun secret n'est dans le code (`backend/.env` n'est jamais
envoyé). Les secrets iront dans les variables Railway.

### Étape 2 — Créer le service

1. Va sur **railway.com** → **Login** → **Login with GitHub**. Aucune carte
   n'est demandée pour l'offre Free.
2. **New Project → Deploy from GitHub repo** → autorise Railway à voir le dépôt
   → choisis `crous-monitor`. Railway détecte le `Dockerfile` et commence la
   construction (3 à 5 minutes).

### Étape 3 — Variables (onglet *Variables* du service)

| Nom | Valeur |
|---|---|
| `NODE_ENV` | `production` |
| `ADMIN_PASSWORD` | ton mot de passe admin (12 caractères minimum) |
| `TELEGRAM_BOT_TOKEN` | le jeton de @BotFather |

### Étape 4 — Disque permanent (indispensable)

Sur le service : clic droit (ou `Ctrl+K`) → **Add Volume** → point de montage
**`/app/backend/data`**. Sans lui, utilisateurs et filtres seraient effacés à
chaque mise à jour.

### Étape 5 — Adresse web

**Settings → Networking → Generate Domain**. Railway donne une adresse du type
`https://crous-monitor-production.up.railway.app`. L'application la détecte
toute seule (variable `RAILWAY_PUBLIC_DOMAIN` fournie par Railway) : pas besoin
de `PUBLIC_URL`. Si les liens ne l'affichent pas, fais **Redeploy** une fois.

### Étape 6 — Couper la copie du PC, puis vérifier

1. **Arrête le serveur de ton PC** : deux copies avec le même jeton de bot se
   gênent (Telegram refuse la seconde).
2. Ouvre `https://ton-adresse.up.railway.app/api/health` → `{"status":"ok"…}`.
3. Ouvre `/admin` : « Surveillance : Fonctionne » et « Bot Telegram : Connecté ».
4. Onglet **Deployments → View logs** sur Railway pour voir les scans.

La base de ton PC n'est pas copiée : ajoute de nouveau les numéros dans
`/admin`. Chacun reclique sur « Partager mon numéro » dans le bot, puis se
connecte avec la nouvelle adresse.

Mise à jour plus tard : un `git push` suffit, Railway redéploie tout seul et
garde le volume.

Si les 5 $ ne suffisent plus un mois (peu probable), le service s'arrête
jusqu'au mois suivant. Pour consommer moins, augmente
`CROUS_CHECK_INTERVAL_MINUTES` (par exemple 3).

---

## Option 3 — Un vieil ordinateur, un Raspberry Pi ou un téléphone Android

Ça marche partout où Node 22 s'installe (Windows, Linux, macOS, Termux sur
Android). Le bot Telegram n'a besoin d'aucun réglage de box.

```bash
git clone <URL_DE_TON_DEPOT> crous-monitor && cd crous-monitor
npm ci && npm run build
cp backend/.env.example backend/.env    # remplis les variables
npm start
```

Pour rendre la page web accessible depuis l'extérieur sans ouvrir de port :
**Cloudflare Tunnel** (gratuit). Sans compte :
`cloudflared tunnel --url http://localhost:3000` donne une adresse
`https://….trycloudflare.com` (elle change à chaque relance : mets-la à jour
dans `PUBLIC_URL`). Avec un domaine ajouté à Cloudflare, un tunnel nommé garde
une adresse fixe.

Pour un démarrage automatique : PM2 (`npm i -g pm2 && cd backend && pm2 start
ecosystem.config.cjs && pm2 save && pm2 startup`), ou le Planificateur de
tâches sous Windows.

---

## Vérifier que tout tourne

- `https://ton-site/api/health` → `{"status":"ok",…}`
- `/admin` → « Surveillance : Fonctionne », « Bot Telegram : Connecté », et
  le tableau des derniers scans qui se remplit toutes les 2 minutes (10 la nuit).
- Bouton « Scanner maintenant » pour forcer un scan.
- Après 3 scans ratés d'affilée, les personnes cochées « Admin » reçoivent une
  alerte Telegram, puis un message quand ça repart.

## Dépannage

| Symptôme | Piste |
|---|---|
| `ADMIN_PASSWORD is required` au démarrage | en production, mot de passe obligatoire (12 caractères min.) |
| `/admin` : Bot « Déconnecté », erreur 409 | une autre copie tourne avec le même jeton : arrête-la |
| `/admin` : Bot « Déconnecté », erreur 401 | jeton invalide : recopie-le depuis @BotFather |
| « Ce numéro n'est pas autorisé » | ajoute le numéro dans `/admin` (le format 06… ou +33… est accepté) |
| La personne ne reçoit pas le code | elle doit d'abord ouvrir le bot et appuyer sur « Partager mon numéro » |
| `better-sqlite3` ne compile pas | `sudo apt install build-essential python3` puis `npm rebuild better-sqlite3` |
| `EADDRINUSE :3000` | une ancienne instance tourne déjà sur ce port |
| Scans en échec en boucle | site CROUS en panne ou campagne changée : le bot réessaie seul ; sinon fixe `CROUS_TOOL_ID` |
