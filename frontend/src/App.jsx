import { useEffect, useState } from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import { Upload, DollarSign, TrendingUp, Package, ShoppingCart, Download } from "lucide-react";

const API_BASE = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";

const TARGET_FIELDS = [
  { key: "sale_date", label: "Sale Date *", required: true, hints: ["date", "order date", "sale_date", "order_date", "timestamp"] },
  { key: "product_name", label: "Product Name *", required: true, hints: ["product name", "product_name", "product", "item", "sku", "title"] },
  { key: "quantity", label: "Quantity (optional, defaults to 1)", required: false, hints: ["quantity", "qty", "units", "quantity_sold", "item_count"] },
  { key: "selling_price", label: "Selling Price / Sales *", required: true, hints: ["selling_price", "unit_price", "price", "sales", "revenue", "amount", "total"] },
  { key: "cost_price", label: "Cost Price (optional)", required: false, hints: ["cost_price", "unit_cost", "cost", "cogs"] },
  { key: "category", label: "Category (optional)", required: false, hints: ["category", "product_category", "department", "type"] },
  { key: "stock_quantity", label: "Stock Qty (optional)", required: false, hints: ["stock_quantity", "stock", "inventory", "on_hand"] },
];

function guessMapping(headers) {
  const mapping = {};
  TARGET_FIELDS.forEach((field) => {
    const exact = headers.find((h) => h.toLowerCase().trim() === field.key);
    if (exact) {
      mapping[field.key] = exact;
      return;
    }
    const match = headers.find((h) =>
      field.hints.some((hint) => h.toLowerCase().trim().includes(hint))
    );
    mapping[field.key] = match || "";
  });
  return mapping;
}

export default function App() {
  // Fresh private session ID on every page open / refresh
  const [sessionId] = useState(() => crypto.randomUUID());

  const [kpis, setKpis] = useState(null);
  const [salesOverTime, setSalesOverTime] = useState([]);
  const [topProducts, setTopProducts] = useState([]);

  const [selectedFile, setSelectedFile] = useState(null);
  const [csvHeaders, setCsvHeaders] = useState([]);
  const [mapping, setMapping] = useState({});
  const [replaceData, setReplaceData] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [statusMsg, setStatusMsg] = useState(null);

  const fetchDashboard = async () => {
    try {
      const headers = { "X-Session-ID": sessionId };
      const [kpiRes, salesRes, prodRes] = await Promise.all([
        fetch(`${API_BASE}/api/kpis`, { headers }),
        fetch(`${API_BASE}/api/sales-over-time`, { headers }),
        fetch(`${API_BASE}/api/top-products`, { headers }),
      ]);
      setKpis(await kpiRes.json());
      setSalesOverTime(await salesRes.json());
      setTopProducts(await prodRes.json());
    } catch (err) {
      console.error("Failed to fetch dashboard data:", err);
    }
  };

  useEffect(() => {
    fetchDashboard();
  }, []);

  const handleFileSelect = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSelectedFile(file);
    setStatusMsg(null);

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = String(event.target?.result || "");
      const firstLine = text.split(/\r?\n/)[0] || "";
      const headers = firstLine
        .split(",")
        .map((h) => h.replace(/^"|"$/g, "").trim())
        .filter(Boolean);
      setCsvHeaders(headers);
      setMapping(guessMapping(headers));
    };
    reader.readAsText(file);
  };

  const handleUpload = async () => {
    if (!selectedFile) return;
    const missingRequired = TARGET_FIELDS.filter((f) => f.required && !mapping[f.key]);
    if (missingRequired.length > 0) {
      setStatusMsg({
        type: "error",
        text: `Please map required fields: ${missingRequired.map((f) => f.label).join(", ")}`,
      });
      return;
    }

    // Backend expects { "CSV Column Name": "target_field" }
    const reverseMap = {};
    Object.entries(mapping).forEach(([targetKey, csvCol]) => {
      if (csvCol && csvCol !== targetKey) {
        reverseMap[csvCol] = targetKey;
      }
    });

    const formData = new FormData();
    formData.append("file", selectedFile);
    formData.append("column_mapping", JSON.stringify(reverseMap));
    formData.append("replace_data", String(replaceData));

    setUploading(true);
    setStatusMsg(null);
    try {
      const res = await fetch(`${API_BASE}/api/upload`, {
        method: "POST",
        headers: { "X-Session-ID": sessionId },
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMsg({ type: "error", text: data.detail || "Upload failed." });
      } else {
        setStatusMsg({
          type: "success",
          text: `Imported ${data.imported_rows} rows (skipped ${data.skipped_rows}).`,
        });
        await fetchDashboard();
      }
    } catch (err) {
      setStatusMsg({ type: "error", text: `Network error: ${err.message}` });
    } finally {
      setUploading(false);
    }
  };

  return (
    <div style={styles.page}>
      <header style={styles.header}>
        <div>
          <h1 style={styles.title}>ShopPulse BI</h1>
          <p style={styles.subtitle}>Universal Retail Analytics Dashboard</p>
        </div>
        <a href={`${API_BASE}/api/sample-csv`} download="sample_sales.csv" style={styles.sampleBtn}>
          <Download size={16} /> Sample CSV
        </a>
      </header>

      {/* Upload & Smart Column Mapper */}
      <section style={styles.card}>
        <div style={styles.uploadRow}>
          <label style={styles.fileLabel}>
            <Upload size={18} />
            <span>{selectedFile ? selectedFile.name : "Choose any shop CSV file..."}</span>
            <input type="file" accept=".csv" onChange={handleFileSelect} style={{ display: "none" }} />
          </label>
          <label style={styles.checkboxLabel}>
            <input
              type="checkbox"
              checked={replaceData}
              onChange={(e) => setReplaceData(e.target.checked)}
            />
            Replace existing data
          </label>
          <button
            onClick={handleUpload}
            disabled={!selectedFile || uploading}
            style={{ ...styles.primaryBtn, opacity: !selectedFile || uploading ? 0.6 : 1 }}
          >
            {uploading ? "Importing..." : "Import Dataset"}
          </button>
        </div>

        {csvHeaders.length > 0 && (
          <div style={styles.mapperGrid}>
            {TARGET_FIELDS.map((field) => (
              <div key={field.key} style={styles.mapperItem}>
                <label style={styles.mapperLabel}>{field.label}</label>
                <select
                  value={mapping[field.key] || ""}
                  onChange={(e) => setMapping({ ...mapping, [field.key]: e.target.value })}
                  style={styles.select}
                >
                  <option value="">-- Not mapped --</option>
                  {csvHeaders.map((h) => (
                    <option key={h} value={h}>{h}</option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        )}

        {statusMsg && (
          <div
            style={{
              ...styles.status,
              background: statusMsg.type === "error" ? "#fee2e2" : "#dcfce7",
              color: statusMsg.type === "error" ? "#991b1b" : "#166534",
            }}
          >
            {statusMsg.text}
          </div>
        )}
      </section>

      {/* KPI Cards */}
      {kpis && (
        <section style={styles.kpiGrid}>
          <KpiCard icon={<DollarSign size={20} />} label="Total Revenue" value={`$${kpis.total_revenue.toLocaleString()}`} />
          <KpiCard icon={<TrendingUp size={20} />} label="Total Profit" value={`$${kpis.total_profit.toLocaleString()}`} />
          <KpiCard icon={<Package size={20} />} label="Units Sold" value={kpis.units_sold.toLocaleString()} />
          <KpiCard icon={<ShoppingCart size={20} />} label="Transactions" value={`${kpis.transactions.toLocaleString()} (${kpis.profit_margin_pct}% margin)`} />
        </section>
      )}

      {/* Charts */}
      <section style={styles.chartGrid}>
        <div style={styles.card}>
          <h3 style={styles.cardTitle}>Sales Over Time</h3>
          <div style={{ width: "100%", height: 300 }}>
            <ResponsiveContainer>
              <AreaChart data={salesOverTime}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                <XAxis dataKey="date" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip />
                <Area type="monotone" dataKey="revenue" stroke="#2563eb" fill="#bfdbfe" name="Revenue" />
                <Area type="monotone" dataKey="profit" stroke="#16a34a" fill="#bbf7d0" name="Profit" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div style={styles.card}>
          <h3 style={styles.cardTitle}>Top Products by Revenue</h3>
          <div style={{ width: "100%", height: 300 }}>
            <ResponsiveContainer>
              <BarChart data={topProducts} layout="vertical" margin={{ left: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                <XAxis type="number" tick={{ fontSize: 12 }} />
                <YAxis dataKey="product_name" type="category" width={130} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="revenue" fill="#2563eb" radius={[0, 4, 4, 0]} name="Revenue" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>
    </div>
  );
}

function KpiCard({ icon, label, value }) {
  return (
    <div style={styles.card}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#6b7280", fontSize: 13 }}>
        {icon}
        <span>{label}</span>
      </div>
      <div style={{ fontSize: 24, fontWeight: 700, marginTop: 8, color: "#111827" }}>{value}</div>
    </div>
  );
}

const styles = {
  page: { fontFamily: "system-ui, -apple-system, sans-serif", maxWidth: 1200, margin: "0 auto", padding: 24, background: "#f8fafc", minHeight: "100vh" },
  header: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 },
  title: { margin: 0, fontSize: 28, color: "#0f172a" },
  subtitle: { margin: "4px 0 0", color: "#64748b", fontSize: 14 },
  sampleBtn: { display: "flex", alignItems: "center", gap: 6, padding: "8px 14px", background: "#fff", border: "1px solid #cbd5e1", borderRadius: 8, color: "#0f172a", textDecoration: "none", fontSize: 14 },
  card: { background: "#fff", borderRadius: 12, padding: 20, boxShadow: "0 1px 3px rgba(0,0,0,0.08)", marginBottom: 20 },
  cardTitle: { margin: "0 0 16px", fontSize: 16, color: "#0f172a" },
  uploadRow: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 16 },
  fileLabel: { display: "flex", alignItems: "center", gap: 8, padding: "10px 16px", background: "#f1f5f9", border: "1px dashed #94a3b8", borderRadius: 8, cursor: "pointer", fontSize: 14, color: "#334155" },
  checkboxLabel: { display: "flex", alignItems: "center", gap: 6, fontSize: 14, color: "#334155", cursor: "pointer" },
  primaryBtn: { padding: "10px 20px", background: "#2563eb", color: "#fff", border: "none", borderRadius: 8, cursor: "pointer", fontWeight: 600, fontSize: 14 },
  mapperGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))", gap: 12, marginTop: 18, paddingTop: 16, borderTop: "1px solid #e2e8f0" },
  mapperItem: { display: "flex", flexDirection: "column", gap: 4 },
  mapperLabel: { fontSize: 12, fontWeight: 600, color: "#475569" },
  select: { padding: "6px 8px", borderRadius: 6, border: "1px solid #cbd5e1", fontSize: 13 },
  status: { marginTop: 14, padding: "10px 14px", borderRadius: 8, fontSize: 14 },
  kpiGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 16 },
  chartGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(420px, 1fr))", gap: 16 },
};