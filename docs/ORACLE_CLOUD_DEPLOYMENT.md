# Déploiement du backend sur Oracle Cloud Free Tier

Le backend (scraper + scheduler + API + SQLite) tourne 24/7 sur une petite VM
Ubuntu. Aucune dépendance navigateur / Playwright n'est requise : le scraper
utilise l'API JSON publique du CROUS via `fetch`.

**Ressources nécessaires :** 1 vCPU / 1 Go RAM suffisent largement
(`VM.Standard.E2.1.Micro`, éligible Free Tier). `VM.Standard.A1.Flex` (ARM,
jusqu'à 4 vCPU / 24 Go) convient aussi — `better-sqlite3` compile sur ARM.

---

## 1. Créer l'instance

1. Console Oracle Cloud → **Compute → Instances → Create instance**.
2. **Image** : Canonical Ubuntu 22.04.
3. **Shape** : `VM.Standard.E2.1.Micro` (ou `A1.Flex` 1 OCPU / 6 Go).
4. **SSH keys** : téléversez votre clé publique.
5. Laissez le sous-réseau public par défaut, **Assign a public IPv4 address**.
6. Create.

## 2. Ouvrir les ports

Deux niveaux de pare-feu à configurer.

**a) Security List / NSG (console Oracle)** — Networking → VCN → Security Lists →
Ingress Rules, ajoutez :

| Source     | Protocole | Port  | Usage              |
|------------|-----------|-------|--------------------|
| 0.0.0.0/0  | TCP       | 22    | SSH                |
| 0.0.0.0/0  | TCP       | 80    | HTTP (Certbot)     |
| 0.0.0.0/0  | TCP       | 443   | HTTPS (API)        |

Ne **pas** exposer le port 3000 : l'API passe derrière Nginx.

**b) Pare-feu de l'OS** (Ubuntu utilise iptables/netfilter préconfiguré sur
Oracle) :

```bash
sudo iptables -I INPUT 6 -p tcp --dport 80  -j ACCEPT
sudo iptables -I INPUT 6 -p tcp --dport 443 -j ACCEPT
sudo netfilter-persistent save
# (ou, si vous préférez ufw : sudo ufw allow 22,80,443/tcp && sudo ufw enable)
```

## 3. Se connecter

```bash
ssh ubuntu@<IP_PUBLIQUE>
```

## 4. Installer Node.js 20 LTS + toolchain

```bash
sudo apt update && sudo apt upgrade -y
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs build-essential python3 git sqlite3
node -v   # v20.x
```

`build-essential` + `python3` sont nécessaires pour compiler `better-sqlite3`
(module natif). **Aucune** dépendance Playwright/Chromium à installer.

## 5. Récupérer le projet

```bash
cd ~
git clone <URL_DU_REPO> crous-monitor
cd crous-monitor
npm ci                      # installe backend + frontend (workspaces)
npm run build --workspace=backend
```

## 6. Configurer l'environnement

```bash
cd backend
cp .env.example .env
nano .env
```

Renseignez au minimum :

```env
NODE_ENV=production
API_PORT=3000
API_SECRET=<openssl rand -hex 32>
FRONTEND_URLS=https://votre-dashboard.vercel.app
DATABASE_PATH=/home/ubuntu/crous-monitor/backend/data/crous-monitor.db
LOG_DIR=/home/ubuntu/crous-monitor/backend/logs
SCRAPER_MODE=live
CROUS_CHECK_INTERVAL_MINUTES=5
VAPID_PUBLIC_KEY=<...>
VAPID_PRIVATE_KEY=<...>
VAPID_SUBJECT=mailto:vous@example.com
```

Générez les clés VAPID une fois :

```bash
npx web-push generate-vapid-keys
```

> La **même** `VAPID_PUBLIC_KEY` doit être connue du frontend — mais celui-ci la
> récupère automatiquement via `GET /api/push/vapid-public-key`, rien à copier.

## 7. Initialiser la base

La base SQLite et son schéma sont créés automatiquement au premier démarrage.
Vérifiez :

```bash
node dist/index.js        # attendez "API listening on port 3000", puis Ctrl+C
ls -l data/               # crous-monitor.db présent
```

## 8. Lancer en service persistant

### Option A — PM2

```bash
sudo npm install -g pm2
cd ~/crous-monitor/backend
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup systemd        # exécutez la commande affichée
```

### Option B — systemd

```bash
sudo cp ~/crous-monitor/deploy/crous-monitor.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now crous-monitor
journalctl -u crous-monitor -f
```

Les deux redémarrent le bot après un crash **et** après un reboot serveur.

## 9. HTTPS via Nginx + Certbot

```bash
sudo apt install -y nginx certbot python3-certbot-nginx
sudo cp ~/crous-monitor/deploy/nginx.conf.example /etc/nginx/sites-available/crous-monitor
sudo nano /etc/nginx/sites-available/crous-monitor      # server_name = api.votre-domaine.tld
sudo ln -s /etc/nginx/sites-available/crous-monitor /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d api.votre-domaine.tld
```

`VITE_API_URL` du frontend = `https://api.votre-domaine.tld`.

> **Pas de nom de domaine ?** L'API peut rester en HTTP sur l'IP publique pour un
> test, mais le dashboard Vercel étant en HTTPS, le navigateur bloquera les
> requêtes « mixed content ». Un domaine + Certbot est nécessaire pour un usage
> réel. Alternative gratuite : un sous-domaine DuckDNS + Certbot.

## 10. Sauvegardes

```bash
chmod +x ~/crous-monitor/deploy/backup-db.sh
crontab -e
# 0 3 * * *  /home/ubuntu/crous-monitor/deploy/backup-db.sh
```

## 11. Rotation des logs

Winston fait déjà tourner `logs/*.log` (5 Mo × 5 fichiers). Pour PM2 :

```bash
pm2 install pm2-logrotate
```

## 12. Mise à jour

```bash
cd ~/crous-monitor
git pull
npm ci
npm run build --workspace=backend
pm2 restart crous-monitor      # ou: sudo systemctl restart crous-monitor
```

La base SQLite est conservée (le schéma est idempotent, `CREATE TABLE IF NOT
EXISTS`).

---

## Vérifier que tout tourne

```bash
curl -s http://127.0.0.1:3000/api/health
curl -s http://127.0.0.1:3000/api/status | python3 -m json.tool
pm2 logs crous-monitor         # ou journalctl -u crous-monitor -f
```

`GET /api/status` renvoie l'état du bot : dernière/prochaine vérification, durée
du dernier scan, nombre de logements, erreurs récentes.

## Test de redémarrage

```bash
# 1. le bot tourne, la base contient des logements
curl -s http://127.0.0.1:3000/api/status | grep -o '"total":[0-9]*'
# 2. on tue brutalement
pm2 kill                       # ou: sudo systemctl stop crous-monitor ; sudo reboot
# 3. après relance auto, la base est intacte et la surveillance reprend
curl -s http://127.0.0.1:3000/api/status | grep -o '"total":[0-9]*'
```

## Dépannage

| Symptôme | Piste |
|---|---|
| `better-sqlite3` ne compile pas | `sudo apt install build-essential python3`, `npm rebuild better-sqlite3` |
| `EADDRINUSE :3000` | `sudo lsof -i :3000` ; un ancien process tourne |
| API injoignable depuis Vercel | vérifier `FRONTEND_URLS`, HTTPS, Security List Oracle |
| `503 CROUS_UNAVAILABLE` en boucle | le site CROUS est down ou l'`idTool` a changé — le bot réessaie seul avec backoff ; forcez `CROUS_TOOL_ID` si besoin |
| Scans qui se chevauchent | impossible par conception (verrou + timer ré-armé après coup) ; vérifiez que vous n'avez pas lancé deux instances |
| Notifications non reçues | clés VAPID présentes ? dashboard en HTTPS ? permission accordée ? |
