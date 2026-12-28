import io
import pandas as pd
from sqlalchemy.orm import Session
from models import DimDate, DimProduct, FactSale

REQUIRED_COLUMNS = ["sale_date", "product_name", "selling_price"]


def _clean_numeric(series: pd.Series) -> pd.Series:
    """Strip currency symbols/commas and convert to numeric safely."""
    return pd.to_numeric(
        series.astype(str).str.replace(r"[^0-9.\-]", "", regex=True),
        errors="coerce",
    )

def _parse_dates(series: pd.Series) -> pd.Series:
    """Auto-detect DD/MM/YYYY vs MM/DD/YYYY based on whichever parses more rows."""
    parsed_dayfirst = pd.to_datetime(series, dayfirst=True, errors="coerce")
    parsed_monthfirst = pd.to_datetime(series, dayfirst=False, errors="coerce")
    if parsed_monthfirst.notna().sum() > parsed_dayfirst.notna().sum():
        return parsed_monthfirst
    return parsed_dayfirst

def run_etl(
    df,
    db: Session,
    column_mapping: dict | None = None,
    replace_data: bool = False,
    session_id: str | None = None,
) -> dict:
    # 0. Accept either a DataFrame or raw CSV bytes from FastAPI
    if isinstance(df, (bytes, bytearray)):
        df = pd.read_csv(io.BytesIO(df), encoding="utf-8", encoding_errors="replace")

    # 1. Apply column mapping from the frontend if provided
    if column_mapping:
        df = df.rename(columns=column_mapping)

    # Normalize header whitespace
    df.columns = [str(c).strip() for c in df.columns]

    # 2. Verify required columns exist
    missing = [col for col in REQUIRED_COLUMNS if col not in df.columns]
    if missing:
        raise ValueError(f"Missing required columns: {', '.join(missing)}")

    # 3. Handle optional columns cleanly BEFORE any calculations
    if "quantity" in df.columns:
        df["quantity"] = _clean_numeric(df["quantity"]).fillna(1).astype(int)
        df.loc[df["quantity"] <= 0, "quantity"] = 1
    else:
        df["quantity"] = 1

    if "cost_price" in df.columns:
        df["cost_price"] = _clean_numeric(df["cost_price"])
    else:
        df["cost_price"] = None

    if "category" in df.columns:
        df["category"] = df["category"].fillna("Uncategorized").astype(str).str.strip()
        df.loc[df["category"] == "", "category"] = "Uncategorized"
    else:
        df["category"] = "Uncategorized"

    if "stock_quantity" in df.columns:
        df["current_stock"] = _clean_numeric(df["stock_quantity"])
    elif "current_stock" in df.columns:
        df["current_stock"] = _clean_numeric(df["current_stock"])
    else:
        df["current_stock"] = None

    # 4. Clean required columns
    df["sale_date"] = _parse_dates(df["sale_date"])
    df["product_name"] = df["product_name"].fillna("Unknown Product").astype(str).str.strip()
    df["selling_price"] = _clean_numeric(df["selling_price"])

    total_rows = len(df)
    df = df.dropna(subset=["sale_date", "selling_price"])
    skipped_rows = total_rows - len(df)

    # 5. Optionally wipe existing data for THIS session only before loading
    if replace_data:
        db.query(FactSale).filter(FactSale.session_id == session_id).delete()
        db.commit()

    # 6. Cache existing dimensions for fast lookups
    date_cache = {d.full_date: d.date_id for d in db.query(DimDate).all()}
    product_cache = {p.product_name: p.product_id for p in db.query(DimProduct).all()}

    fact_records = []

    for row in df.itertuples(index=False):
        sale_dt = row.sale_date.date()

        # DimDate lookup / insert (matches YYYYMMDD date_id + month_name)
        if sale_dt not in date_cache:
            date_id_val = int(sale_dt.strftime("%Y%m%d"))
            dim_date = DimDate(
                date_id=date_id_val,
                full_date=sale_dt,
                day=sale_dt.day,
                month=sale_dt.month,
                month_name=sale_dt.strftime("%B"),
                year=sale_dt.year,
            )
            db.add(dim_date)
            db.flush()
            date_cache[sale_dt] = dim_date.date_id
        date_id = date_cache[sale_dt]

        # DimProduct lookup / insert (uses current_stock)
        p_name = row.product_name
        if p_name not in product_cache:
            dim_product = DimProduct(
                product_name=p_name,
                category=row.category,
                current_stock=(
                    None if pd.isna(row.current_stock) else int(row.current_stock)
                ),
            )
            db.add(dim_product)
            db.flush()
            product_cache[p_name] = dim_product.product_id
        product_id = product_cache[p_name]

        # Financial calculations (matches FactSale column names)
        qty = int(row.quantity)
        selling_price = float(row.selling_price)
        total_revenue = selling_price * qty

        if row.cost_price is None or pd.isna(row.cost_price):
            cost_price = None
            total_profit = None
        else:
            cost_price = float(row.cost_price)
            total_profit = total_revenue - (cost_price * qty)

        fact_records.append(
            FactSale(
                session_id=session_id,
                product_id=product_id,
                date_id=date_id,
                quantity=qty,
                selling_price=selling_price,
                cost_price=cost_price,
                total_revenue=total_revenue,
                total_profit=total_profit,
            )
        )

    db.bulk_save_objects(fact_records)
    db.commit()

    return {
        "imported_rows": len(fact_records),
        "skipped_rows": skipped_rows,
    }