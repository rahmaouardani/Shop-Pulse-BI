import json
from fastapi import FastAPI, UploadFile, File, Form, Depends, HTTPException, Header
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse
from sqlalchemy.orm import Session
from sqlalchemy import func

from database import engine, Base, get_db
from models import DimProduct, DimDate, FactSale
from etl import run_etl

# Automatically create Star Schema tables in PostgreSQL on startup
Base.metadata.create_all(bind=engine)

app = FastAPI(title="ShopPulse BI API")

# Allow React frontend to communicate with FastAPI
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/")
def health_check():
    return {"status": "ok", "message": "ShopPulse BI backend is running"}


@app.get("/api/sample-csv", response_class=PlainTextResponse)
def download_sample_csv():
    return (
        "sale_date,product_name,quantity,selling_price,cost_price,category,stock_quantity\n"
        "2026-12-01,Wireless Mouse,10,25.00,12.00,Electronics,45\n"
        "2026-12-02,Mechanical Keyboard,4,85.00,45.00,Electronics,18\n"
        "2026-12-03,Coffee Mug,15,12.50,4.00,Home,80\n"
    )


@app.post("/api/upload")
async def upload_csv(
    file: UploadFile = File(...),
    column_mapping: str | None = Form(None),
    replace_data: bool = Form(False),
    x_session_id: str = Header(...),
    db: Session = Depends(get_db),
):
    if not file.filename.lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="Only .csv files are supported.")

    mapping_dict = None
    if column_mapping:
        try:
            mapping_dict = json.loads(column_mapping)
        except json.JSONDecodeError:
            raise HTTPException(status_code=400, detail="Invalid column_mapping JSON.")

    contents = await file.read()
    try:
        result = run_etl(contents, db, mapping_dict, replace_data, session_id=x_session_id)
        return {"status": "success", **result}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"ETL error: {str(e)}")


@app.get("/api/kpis")
def get_kpis(
    x_session_id: str = Header(...),
    db: Session = Depends(get_db),
):
    totals = (
        db.query(
            func.coalesce(func.sum(FactSale.total_revenue), 0).label("revenue"),
            func.coalesce(func.sum(FactSale.total_profit), 0).label("profit"),
            func.coalesce(func.sum(FactSale.quantity), 0).label("units_sold"),
            func.count(FactSale.sale_id).label("transactions"),
        )
        .filter(FactSale.session_id == x_session_id)
        .first()
    )

    revenue = float(totals.revenue)
    profit = float(totals.profit)
    margin = round((profit / revenue) * 100, 2) if revenue > 0 else 0.0

    return {
        "total_revenue": round(revenue, 2),
        "total_profit": round(profit, 2),
        "units_sold": int(totals.units_sold),
        "transactions": int(totals.transactions),
        "profit_margin_pct": margin,
    }


@app.get("/api/sales-over-time")
def get_sales_over_time(
    x_session_id: str = Header(...),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(
            DimDate.full_date,
            func.sum(FactSale.total_revenue).label("revenue"),
            func.sum(FactSale.total_profit).label("profit"),
        )
        .join(FactSale, FactSale.date_id == DimDate.date_id)
        .filter(FactSale.session_id == x_session_id)
        .group_by(DimDate.full_date)
        .order_by(DimDate.full_date)
        .all()
    )
    return [
        {
            "date": str(r.full_date),
            "revenue": round(float(r.revenue), 2),
            "profit": round(float(r.profit), 2) if r.profit is not None else 0.0,
        }
        for r in rows
    ]


@app.get("/api/top-products")
def get_top_products(
    limit: int = 10,
    x_session_id: str = Header(...),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(
            DimProduct.product_name,
            DimProduct.category,
            func.sum(FactSale.quantity).label("units_sold"),
            func.sum(FactSale.total_revenue).label("revenue"),
            func.sum(FactSale.total_profit).label("profit"),
        )
        .join(FactSale, FactSale.product_id == DimProduct.product_id)
        .filter(FactSale.session_id == x_session_id)
        .group_by(DimProduct.product_name, DimProduct.category)
        .order_by(func.sum(FactSale.total_revenue).desc())
        .limit(limit)
        .all()
    )
    return [
        {
            "product_name": r.product_name,
            "category": r.category,
            "units_sold": int(r.units_sold),
            "revenue": round(float(r.revenue), 2),
            "profit": round(float(r.profit), 2) if r.profit is not None else 0.0,
        }
        for r in rows
    ]