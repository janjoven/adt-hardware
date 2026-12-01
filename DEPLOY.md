# Going live (on the ERPNext server)

The POS runs in Docker next to ERPNext on the same machine. ERPNext's nginx keeps ports 80/443 and
forwards a POS subdomain (e.g. `pos.yourstore.ph`) to the POS containers on `127.0.0.1:8080`.

```
browser ──https──> host nginx ──> 127.0.0.1:8080  POS web (nginx) ──> api ──> Postgres (container)
                       │                                              worker ──https──> ERPNext site
                       └──> ERPNext (bench)
```

## 1. Install the POS

Needs Docker Engine + Compose v2 on the server, and a DNS A record for the POS subdomain pointing at it.

```sh
git clone <repo> /opt/irongrid-pos && cd /opt/irongrid-pos
cp .env.example .env
```

Fill in `.env`:

| Variable | How |
|---|---|
| `POSTGRES_PASSWORD` | `openssl rand -hex 24` |
| `JWT_SECRET` | `openssl rand -hex 32` (signs cashier logins) |
| `SECRETS_KEY` | `docker run --rm python:3.12-slim sh -c "pip -q install cryptography && python -c 'from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())'"`. **Keep a copy.** It encrypts the ERPNext API secret. |
| `WEB_BIND` / `WEB_PORT` | `127.0.0.1` / `8080` (pick another port if 8080 is taken) |

```sh
docker compose up -d --build
docker compose ps            # api should show "healthy"
```

With `APP_ENV=production` the API refuses to start on default or missing secrets, and `/api/docs` is off.

## 2. HTTPS through ERPNext's nginx

```sh
sudo cp deploy/nginx-pos.conf /etc/nginx/conf.d/irongrid-pos.conf
sudo sed -i 's/pos.example.com/pos.yourstore.ph/' /etc/nginx/conf.d/irongrid-pos.conf
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d pos.yourstore.ph
```

HTTPS is required: the tills install the POS as an app, and browsers only allow that over HTTPS.

## 3. Set up ERPNext and connect the POS (one command)

```sh
docker compose exec api python -m app.erpnext.bootstrap \
    --site-url https://erp.yourstore.ph --company "Exact Company Name in ERPNext"
```

It asks for the ERPNext **Administrator** password (or pass `--admin-api-key/--admin-api-secret`).
It is safe to run again. Existing records are kept and only missing pieces are added. It creates:

| In ERPNext | What |
|---|---|
| Custom fields on Item | `custom_item_category` (Select: Hardware), `custom_bin_location` |
| UOMs | Pc, Bag, Sheet, Gal, Meter, Kg, Box, Roll, Set (Meter and Kg allow decimals) |
| Item Groups, Brand | the POS item groups; `Generic` |
| Price Lists (selling) | Standard Selling, Contractor Rate, Wholesale Selling, Institutional Rate |
| Warehouses | one per POS profile, named with the company abbreviation |
| Accounts | `Output VAT 12%` under Duties and Taxes; `GCash Wallet`, `Card Settlement`, `Bank Transfer Receipts` under Bank Accounts |
| Modes of Payment | Cash (company cash account), GCash, Card, Bank Transfer, each with its default account |
| Selling Settings | default Customer Group and Territory if empty |
| Customer | `Walk-in Customer` |
| POS Profiles | `Main Hardware Counter`, `Contractors Depot` with all payment modes |
| User | `pos-api@<site>` with Sales User/Manager, Accounts User, Stock User, Item Manager, plus API keys |

Then it saves the site URL, keys, company, warehouse and VAT account in the POS and switches it to **Live**.

Options: `--bank-account "BDO - XX"` uses one real bank account for GCash/Card/Bank Transfer instead of
creating ledgers. `--cash-account` overrides the cash account. `--allow-negative-stock` lets sales post even when
ERPNext stock is short. `--stay-demo` sets everything up without going live.

`--site-url` must be the address the POS **server** uses to reach ERPNext. The public HTTPS URL normally works
from the containers because it resolves to this same machine.

Before the script, the company needs: a **default Cost Center**, a **Write Off** (or Round Off) account and a cash
account. A standard chart of accounts has all of these.

## 4. Logins

```sh
docker compose exec api python -m app.cli create-user owner --role manager --name "Store Owner"
```

Log in as that manager at `https://pos.yourstore.ph`, then add cashiers under **Staff → Users**.

| | Cashier | Manager |
|---|---|---|
| Sell, receive account payments, register customers, reports | ✓ | ✓ |
| Set credit limits, add/edit items, ERPNext settings, switch POS profile | | ✓ |
| Staff & shifts: users, shift history, close a shift someone left open | | ✓ |

Forgotten manager password: `docker compose exec api python -m app.cli reset-password owner`.

**Shifts:** after logging in, a cashier counts the drawer (bills & coins, or a total) to open a shift. Sales
can't be made without one. **End Shift** asks for the closing count *before* showing the expected amount, then
shows expected vs counted (over/short), offers a print-out and logs out. Expected cash = opening cash + cash kept
from sales (net of change) + cash received on customer accounts. If the browser is closed without ending the
shift, logging in again resumes the same shift.

## 5. What goes to ERPNext

| POS | ERPNext |
|---|---|
| New / edited item | Item (opening stock on create) |
| New customer | Customer (with credit limit) |
| Every sale | **Submitted Sales Invoice** with *Update Stock*: `is_pos` + payment rows when money was collected; the part on *Charge to Account* stays outstanding. Stock and the ledger update immediately; no POS Opening/Closing Entry is needed. |
| Payment on account | Submitted Payment Entry against those invoices |

Shift cash counts stay in the POS (Staff → Shifts).

## 6. Stock

Every sale reduces stock in ERPNext. If ERPNext holds less than the quantity sold, the invoice is refused and shows
in the Sync Queue. Items created in the POS bring their opening stock along. For items that already exist in
ERPNext, enter counts there (Stock Reconciliation), or run the setup with `--allow-negative-stock`.

## 7. Backups & updates

```sh
crontab -e
30 2 * * * cd /opt/irongrid-pos && ./deploy/backup.sh >> backups/backup.log 2>&1
```

Copy `backups/` and `.env` off the server too. ERPNext has its own backups (`bench backup`).

Update: `git pull && docker compose up -d --build`. Migrations run when the API starts, and tills show an
"update available" banner.

## Go-live checklist
- [ ] `.env` filled; `.env` and `SECRETS_KEY` backed up offline
- [ ] `https://pos.yourstore.ph` shows the login; `/api/docs` returns 404
- [ ] Setup script finished with "POS connected … mode live"
- [ ] Manager created; cashiers added under Staff
- [ ] Test: open shift → add an item → cash sale → credit sale → account payment → all *Synced* in the Sync Queue
      and visible in ERPNext (Sales Invoice submitted, stock reduced) → End Shift balances
- [ ] Backup cron installed and one restore tested
- [ ] Tills: open the site in Chrome/Edge → Install app

## Server without ERPNext
Use the Caddy overlay instead of step 2: set `DOMAIN` and `ACME_EMAIL` in `.env`, then
`docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build`.
