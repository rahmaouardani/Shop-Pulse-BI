from sqlalchemy import Column, Integer, String, Numeric, Date, ForeignKey
from sqlalchemy.orm import relationship
from database import Base

class DimProduct(Base):
    __tablename__ = "dim_products"

    product_id = Column(Integer, primary_key=True, index=True)
    product_name = Column(String(255), unique=True, nullable=False, index=True)
    category = Column(String(100), default="Uncategorized")
    current_stock = Column(Integer, nullable=True)

    sales = relationship("FactSale", back_populates="product")

class DimDate(Base):
    __tablename__ = "dim_dates"

    date_id = Column(Integer, primary_key=True)  # Format: YYYYMMDD
    full_date = Column(Date, unique=True, nullable=False, index=True)
    day = Column(Integer, nullable=False)
    month = Column(Integer, nullable=False)
    month_name = Column(String(20), nullable=False)
    year = Column(Integer, nullable=False)

    sales = relationship("FactSale", back_populates="date")

class FactSale(Base):
    __tablename__ = "fact_sales"

    sale_id = Column(Integer, primary_key=True, index=True)
    session_id = Column(String, index=True, nullable=True)
    product_id = Column(Integer, ForeignKey("dim_products.product_id", ondelete="CASCADE"), nullable=False)
    date_id = Column(Integer, ForeignKey("dim_dates.date_id", ondelete="CASCADE"), nullable=False)
    quantity = Column(Integer, nullable=False)
    selling_price = Column(Numeric(10, 2), nullable=False)
    cost_price = Column(Numeric(10, 2), nullable=True)
    total_revenue = Column(Numeric(12, 2), nullable=False)
    total_profit = Column(Numeric(12, 2), nullable=True)

    product = relationship("DimProduct", back_populates="sales")
    date = relationship("DimDate", back_populates="sales")