from sqlalchemy import Column, Integer, String
from database import Base

class PlaidItem(Base):
    __tablename__ = "plaid_items"

    id = Column(Integer, primary_key=True, index=True)
    item_id = Column(String, unique=True, index=True)
    access_token = Column(String)
    account_id = Column(String, nullable=True) # Selected margin account ID
