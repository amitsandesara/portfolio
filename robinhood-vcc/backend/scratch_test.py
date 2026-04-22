import os
from public_api_sdk import PublicApiClient, PublicApiClientConfiguration, ApiKeyAuthConfig, OrderInstrument, InstrumentType
from dotenv import load_dotenv

load_dotenv(dotenv_path="../../.env")

client = PublicApiClient(
    ApiKeyAuthConfig(api_secret_key=os.getenv("PUBLIC_SECRET")),
    config=PublicApiClientConfiguration()
)

public_accounts = client.get_accounts()
if public_accounts and public_accounts.accounts:
    client.config.default_account_number = public_accounts.accounts[0].account_id

instruments = [
    OrderInstrument(symbol="LUMN261016C00009000", type=InstrumentType.OPTION)
]

try:
    quotes = client.get_quotes(instruments)
    for q in quotes:
        print(vars(q))
except Exception as e:
    print(f"Error: {e}")
