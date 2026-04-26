import os
import time
import requests
from dotenv import load_dotenv

# Explicitly load the .env file from the Plaid root directory
env_path = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), '.env')
load_dotenv(env_path)

from fastapi import FastAPI, Depends, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from sqlalchemy.orm import Session
import plaid
from plaid.api import plaid_api
from plaid.model.products import Products
from plaid.model.country_code import CountryCode
from plaid.model.link_token_create_request import LinkTokenCreateRequest
from plaid.model.link_token_create_request_user import LinkTokenCreateRequestUser
from plaid.model.item_public_token_exchange_request import ItemPublicTokenExchangeRequest
from plaid.model.accounts_get_request import AccountsGetRequest
from plaid.model.investments_holdings_get_request import InvestmentsHoldingsGetRequest
from public_api_sdk import PublicApiClient, PublicApiClientConfiguration, ApiKeyAuthConfig
from public_api_sdk import OrderInstrument, InstrumentType

import models
from database import engine, SessionLocal

ALL_ACCOUNTS_ID = "__all__"

models.Base.metadata.create_all(bind=engine)

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://localhost:3001", "http://localhost:3030"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

PLAID_CLIENT_ID = os.getenv('PLAID_CLIENT_ID')
PLAID_SECRET = os.getenv('PLAID_SECRET')
PLAID_ENV = os.getenv('PLAID_ENV', 'sandbox')
PLAID_PRODUCTS = os.getenv('PLAID_PRODUCTS', 'transactions').split(',')
PLAID_COUNTRY_CODES = os.getenv('PLAID_COUNTRY_CODES', 'US').split(',')
PUBLIC_SECRET = os.getenv('PUBLIC_SECRET')

host = plaid.Environment.Sandbox
if PLAID_ENV == 'production':
    host = plaid.Environment.Production
elif PLAID_ENV == 'development':
    host = plaid.Environment.Development

configuration = plaid.Configuration(
    host=host,
    api_key={
        'clientId': PLAID_CLIENT_ID,
        'secret': PLAID_SECRET,
    }
)

api_client = plaid.ApiClient(configuration)
client = plaid_api.PlaidApi(api_client)

public_client = None
public_account_id = None
if PUBLIC_SECRET:
    try:
        public_client = PublicApiClient(
            ApiKeyAuthConfig(api_secret_key=PUBLIC_SECRET),
            config=PublicApiClientConfiguration()
        )
        # Fetch the default account to use for queries
        public_accounts = public_client.get_accounts()
        if public_accounts and public_accounts.accounts:
            public_account_id = public_accounts.accounts[0].account_id
            public_client.config.default_account_number = public_account_id
        else:
            public_client = None
    except Exception as e:
        print(f"Failed to initialize Public API Client: {e}")
        public_client = None

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

class PublicTokenRequest(BaseModel):
    public_token: str

class TargetAccountRequest(BaseModel):
    account_id: str

@app.post("/api/create_link_token")
def create_link_token():
    try:
        request = LinkTokenCreateRequest(
            products=[Products("investments")],
            client_name="Robinhood VCC",
            country_codes=[CountryCode("US")],
            language="en",
            user=LinkTokenCreateRequestUser(client_user_id="user-id")
        )
        response = client.link_token_create(request)
        return {"link_token": response['link_token']}
    except plaid.ApiException as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.post("/api/set_access_token")
def set_access_token(req: PublicTokenRequest, db: Session = Depends(get_db)):
    try:
        exchange_request = ItemPublicTokenExchangeRequest(public_token=req.public_token)
        exchange_response = client.item_public_token_exchange(exchange_request)
        access_token = exchange_response['access_token']
        item_id = exchange_response['item_id']

        db_item = db.query(models.PlaidItem).filter(models.PlaidItem.item_id == item_id).first()
        if not db_item:
            db_item = models.PlaidItem(item_id=item_id, access_token=access_token)
            db.add(db_item)
        else:
            db_item.access_token = access_token
        db.commit()
        
        return {"access_token_set": True, "item_id": item_id}
    except plaid.ApiException as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.get("/api/accounts")
def get_accounts(db: Session = Depends(get_db)):
    item = db.query(models.PlaidItem).first()
    if not item:
        raise HTTPException(status_code=404, detail="No Plaid item linked")
    
    try:
        request = AccountsGetRequest(access_token=item.access_token)
        response = client.accounts_get(request)
        return {"accounts": [a.to_dict() for a in response['accounts']]}
    except plaid.ApiException as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.post("/api/set_target_account")
def set_target_account(req: TargetAccountRequest, db: Session = Depends(get_db)):
    item = db.query(models.PlaidItem).first()
    if not item:
        raise HTTPException(status_code=404, detail="No Plaid item linked")
    item.account_id = req.account_id
    db.commit()
    return {"success": True}

@app.get("/api/status")
def get_status(db: Session = Depends(get_db)):
    item = db.query(models.PlaidItem).first()
    if not item:
        return {"is_linked": False, "target_account": None}
    return {"is_linked": True, "target_account": item.account_id}

# Cache for pricing data
pricing_cache = {"data": None, "timestamp": 0, "tickers": tuple()}

@app.get("/api/portfolio")
def get_portfolio(force: bool = False, db: Session = Depends(get_db)):
    global pricing_cache
    item = db.query(models.PlaidItem).first()
    if not item or not item.account_id:
        raise HTTPException(status_code=404, detail="No Plaid item or target account linked")

    # 1. Fetch Holdings & Balances from Plaid
    try:
        # We need balances for margin/cash info
        acc_req = AccountsGetRequest(access_token=item.access_token)
        acc_res = client.accounts_get(acc_req)
        all_accounts = acc_res['accounts']
        if item.account_id == ALL_ACCOUNTS_ID:
            selected_accounts = all_accounts
        else:
            selected_accounts = [a for a in all_accounts if a['account_id'] == item.account_id]

        if not selected_accounts:
            raise HTTPException(status_code=404, detail="Target account not found in Plaid")

        selected_account_ids = {a['account_id'] for a in selected_accounts}
        cash_available = sum((a['balances'].get('available', 0) or 0) for a in selected_accounts)

        # Fetch Holdings
        holdings_req = InvestmentsHoldingsGetRequest(access_token=item.access_token)
        holdings_res = client.investments_holdings_get(holdings_req)
        
        # Filter holdings to the selected account(s)
        holdings = [h for h in holdings_res['holdings'] if h['account_id'] in selected_account_ids]
        securities = {s['security_id']: s for s in holdings_res['securities']}
        
        tickers = []
        portfolio_positions_by_ticker = {}
        margin_used = 0
        
        for h in holdings:
            sec = securities.get(h['security_id'])
            if not sec:
                continue
                
            sec_type = sec.get('type', 'equity').lower()
            
            # Extract Margin from cash deficit holdings
            if sec_type == 'cash' or sec.get('is_cash_equivalent'):
                cost = h.get('cost_basis', 0) or 0
                if cost < 0:
                    margin_used += abs(cost)
                continue
                
            ticker = sec.get('ticker_symbol')
            if not ticker:
                continue
                
            tickers.append(ticker)
            qty = h['quantity']
            total_amount_paid = h.get('cost_basis', 0) or 0
            position_key = f"{sec_type}:{ticker}"

            # Plaid's cost_basis for Robinhood is Total Cost Paid.
            if position_key not in portfolio_positions_by_ticker:
                portfolio_positions_by_ticker[position_key] = {
                    "ticker": ticker,
                    "type": sec_type,
                    "quantity": qty,
                    "total_amount_paid": total_amount_paid,
                    "institution_price": h.get('institution_price'),
                    "close_price": sec.get('close_price')
                }
            else:
                portfolio_positions_by_ticker[position_key]["quantity"] += qty
                portfolio_positions_by_ticker[position_key]["total_amount_paid"] += total_amount_paid

        portfolio_positions = list(portfolio_positions_by_ticker.values())
            
    except plaid.ApiException as e:
        raise HTTPException(status_code=400, detail=str(e))

    # 2. Polling Engine - Live Pricing
    current_time = time.time()
    live_prices = {}
    cache_key = tuple(sorted(set(tickers)))
    if (
        not force
        and current_time - pricing_cache["timestamp"] < 60
        and pricing_cache["data"]
        and pricing_cache["tickers"] == cache_key
    ):
        live_prices = pricing_cache["data"]
    else:
        # Fetch live prices from Public.com API for equities and options
        instruments_to_fetch = []
        for ticker in tickers:
            sec = next((s for s in securities.values() if s.get('ticker_symbol') == ticker), None)
            if sec:
                if sec.get('type', '').lower() == 'equity':
                    instruments_to_fetch.append(OrderInstrument(symbol=ticker, type=InstrumentType.EQUITY))
                elif sec.get('type', '').lower() == 'derivative':
                    instruments_to_fetch.append(OrderInstrument(symbol=ticker, type=InstrumentType.OPTION))
                
        if public_client and instruments_to_fetch:
            try:
                public_quotes = public_client.get_quotes(instruments_to_fetch)
                for q in public_quotes:
                    # Robinhood uses Mark Price (midpoint of bid/ask) for options and illiquid assets
                    if getattr(q, 'bid', None) is not None and getattr(q, 'ask', None) is not None and q.bid > 0 and q.ask > 0:
                        live_prices[q.instrument.symbol] = float((q.bid + q.ask) / 2)
                    elif getattr(q, 'last', None) is not None:
                        live_prices[q.instrument.symbol] = float(q.last)
            except Exception as e:
                print(f"Public API error fetching quotes: {e}")

        # Fallback to Plaid for options or if Public API failed
        for ticker in tickers:
            if live_prices.get(ticker) is None:
                sec = next((s for s in securities.values() if s.get('ticker_symbol') == ticker), None)
                live_prices[ticker] = sec.get('close_price') if sec else None
            
        pricing_cache["data"] = live_prices
        pricing_cache["timestamp"] = current_time
        pricing_cache["tickers"] = cache_key

    # 3. Math Engine & Enrichment
    enriched_positions = []
    total_portfolio_value = 0
    total_positions_count = len(portfolio_positions)
    call_count = 0
    stock_count = 0
    
    for pos in portfolio_positions:
        pos_type = pos['type'].lower()
        multiplier = 100 if ('derivative' in pos_type or 'option' in pos_type or 'call' in pos_type) else 1
        
        qty = pos['quantity']
        total_amount_paid = pos['total_amount_paid']
        
        # average_cost for display needs to be per share
        average_cost = (total_amount_paid / (qty * multiplier)) if qty else 0
        
        # Determine Live Price (Per Share)
        live_price = live_prices.get(pos['ticker'])
        if live_price is None:
            inst_price = pos.get('institution_price')
            if inst_price is not None:
                # Plaid's institution_price for options is per-contract, so convert back to per-share
                live_price = inst_price / multiplier
        if live_price is None:
            live_price = average_cost
            
        total_current_amount = live_price * qty * multiplier
        total_portfolio_value += total_current_amount
        
        close_price = pos.get('close_price')
        if close_price is not None:
            close_price_per_share = close_price # Plaid security close_price is already per-share
            today_return_value = (live_price - close_price_per_share) * qty * multiplier
            today_return_percent = ((live_price - close_price_per_share) / close_price_per_share * 100) if close_price_per_share else 0
        else:
            today_return_value = 0
            today_return_percent = 0
        
        if multiplier == 100:
            call_count += 1
        else:
            stock_count += 1
            
        gain_loss_value = total_current_amount - total_amount_paid
        gain_loss_percent = (gain_loss_value / total_amount_paid * 100) if total_amount_paid else 0
        
        enriched_positions.append({
            "ticker": pos['ticker'],
            "type": pos['type'],
            "quantity": qty,
            "average_cost": average_cost,
            "current_price": live_price,
            "total_amount_paid": total_amount_paid,
            "total_current_amount": total_current_amount,
            "gain_loss_value": gain_loss_value,
            "gain_loss_percent": gain_loss_percent,
            "today_return_value": today_return_value,
            "today_return_percent": today_return_percent
        })
        
    for pos in enriched_positions:
        pos['portfolio_weight'] = (pos['total_current_amount'] / total_portfolio_value * 100) if total_portfolio_value else 0

    total_account_value = total_portfolio_value + cash_available - margin_used
    total_cost_of_holdings = sum(p['total_amount_paid'] for p in enriched_positions)
    user_cash_invested = max(0, total_cost_of_holdings - margin_used)
    
    total_invested = ((total_account_value + margin_used) / total_account_value * 100) if total_account_value else 0

    return {
        "kpi": {
            "total_positions": total_positions_count,
            "asset_split": f"{call_count} Calls / {stock_count} Stocks",
            "total_account_value": total_account_value,
            "total_cash_invested": user_cash_invested,
            "total_cash_available": cash_available,
            "margin_used": margin_used,
            "total_invested": total_invested
        },
        "holdings": enriched_positions
    }
