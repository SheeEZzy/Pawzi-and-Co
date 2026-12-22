# Pawzi & Co.

Small pet store web app. The page is HTML, CSS and JavaScript. The server is Node.js with no extra packages. All data is in local `.json` files.

## Run locally in VS Code

1. Install Node.js (version 18 or newer).
2. Open a terminal in this folder.
3. Start the server:

       npm start

4. Open http://127.0.0.1:4321 in a browser.
   (Do not open `Index.html` directly. Prices and stock come from the server.)

npm start frees port 4321 first, so a leftover server will not block it. Change the port with `PORT=5000 npm start` if needed.

Demo stock: every product goes back to its starting stock each time the server starts. Most products start with 25 units. In the Dogs page, Food & Treats and Beds & Housing each have 2 low-stock items (2-5 units) and 2 out-of-stock items (0 units). If a low-stock item sells out, it goes back to its low-stock number when the server starts again. Accounts and orders are kept in their `.json` files.

## Running on Render

This project has been already pushed to Github and hosted on Render.

On Render, the server listens on `0.0.0.0` and uses the port that Render gives it in `PORT`.
Local use stays at `http://127.0.0.1:4321`.

Notes for the free plan:
- The service sleeps after 15 minutes with no visitors. The first visit after sleep can take about a minute.
- Files written at runtime (`data/accounts.json` and `data/orders.json`) can be lost when the service restarts or deploys. This is fine for a demo.

## Data files

| File | Holds |
| --- | --- |
| `data/products.json` | Catalog: SKU, title, category, price in centavos, stock, baseStock (starting stock), description |
| `data/accounts.json` | Accounts: name, email, phone, address, profile picture, salt and scrypt password hash, role |
| `data/orders.json` | Orders with item snapshots (title, unit price, option, quantity), totals, status |

Delete or reset these files to start with empty data. Keep a copy if you need the data.
`data/products.json` can be rebuilt from the product cards in `Index.html` after card changes.

## What the server does

- Serves the page and static files. `data/` is never served.
- `GET /api/products` returns catalog prices and stock.
- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `PATCH /api/auth/me` (profile picture) work with an HttpOnly session cookie. Register needs the same password in `password` and `confirmPassword`.
- `GET /api/orders` returns only the signed-in user's orders.
- `POST /api/orders` checks the customer fields, reads prices and stock from `data/products.json`, computes discount and shipping, takes the stock in one step, snapshots the items and saves the order.
- `POST /api/orders/:id/cancel` cancels a pending order of the signed-in user and puts the stock back.

Sessions are kept in memory. A server restart signs everyone out.
