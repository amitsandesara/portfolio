# Robinhood Command Center 📈

A blazing-fast, modern dashboard for tracking your Robinhood portfolio. By combining Plaid's secure connection with the Public.com API for up-to-the-second live pricing, this Command Center gives you total visibility into your active Equities and Options without relying on stale snapshots.

## ✨ Features

- **Live Market Prices**: Fetches live quotes directly from Public.com, bypassing Plaid's 15-minute+ delay.
- **Dynamic Portfolio Value**: Instantly calculates your true Live Portfolio Value by factoring in live prices, available cash, and margin used.
- **Advanced Options Tracking**: Fully supports options! Parses complex OSI strings (e.g., `LUMN261016C00009000`) into readable labels (`LUMN 10/16/26 $9 C`) and tracks live daily returns.
- **Split Asset Views**: Dedicated tabs and charts for Equities vs. Options.
- **Today's Return Tracking**: Automatically pulls previous closing prices to calculate exact daily dollar and percentage returns for every position.
- **Search & Sort**: Real-time filtering and column sorting for massive portfolios.

---

## 🚀 Quickstart Guide

Running the app locally is incredibly simple. You just need to configure your environment variables and run a single script.

### Prerequisites
- **Python 3.9+** (for the backend)
- **Node.js 18+** (for the frontend)

### Step 1: Clone the Repo
Clone this repository to your local machine and navigate into the folder:
```bash
git clone https://github.com/your-username/robinhood-command-center.git
cd robinhood-command-center
```

### Step 2: Configure API Keys
The app requires keys from Plaid (to connect to Robinhood) and Public.com (to get live prices).

1. Copy the template `.env` file:
```bash
cp .env.example .env
```
2. Open `.env` and fill in your keys:
   - Get your Plaid keys at: [Plaid Dashboard](https://dashboard.plaid.com/team/keys). Set `PLAID_ENV=development` to use real Robinhood accounts.
   - Get your Public.com API Secret for live market data.

### Step 3: Run the App
We've included an automated script that installs all dependencies (Python and Node.js) and starts both servers concurrently.

```bash
./start.sh
```

That's it! 
- The frontend will be available at **[http://localhost:3000](http://localhost:3000)**
- The backend API will be available at **[http://localhost:8080/docs](http://localhost:8080/docs)**

---

## 🔒 Security & Privacy

Your data stays entirely local. The connection to Robinhood is secured end-to-end via Plaid. All database files (`sql_app.db`) and environment variables (`.env`) are strictly ignored in `.gitignore`, ensuring your portfolio data and API keys are never accidentally uploaded to GitHub.
