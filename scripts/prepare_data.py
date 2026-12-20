"""
Preparación de datos para «Turbulencias en tierra» (Práctica final, Visualización de datos, UOC).
Autor: Carlos Gracia Ruiz

Genera los ficheros JSON de la carpeta data/ a partir de las fuentes abiertas originales:
  - EUROCONTROL, Airport arrival ATFM delays (apt_dly_AAAA.csv.bz2), 2019-2025
  - EUROCONTROL, Airport traffic (airport_traffic_AAAA.csv), 2019-2025
  - OurAirports, airports.csv (dominio público)
  - Eurostat, avia_paoa (API, JSON-stat): pasajeros a bordo por aeropuerto y mes
  - Eurostat GISCO, límites de países (GeoJSON)

Uso:
    python scripts/prepare_data.py            # descarga lo que falte en raw/ y genera data/
    python scripts/prepare_data.py --offline  # usa solo lo que ya hay en raw/

Requisitos: Python 3.10+, pandas, numpy, scikit-learn.
Reglas de agregación (ver Parte I, diccionario): los hechos (llegadas, minutos) se suman y los
ratios se calculan siempre como cociente de sumas, nunca como media de ratios.
"""
import argparse, bz2, io, json, os, sys, urllib.request
import numpy as np
import pandas as pd
from sklearn.cluster import KMeans
from sklearn.preprocessing import StandardScaler

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "raw")
OUT = os.path.join(ROOT, "data")
YEARS = list(range(2019, 2026))
EC = "https://www.eurocontrol.int/performance/data/download/csv/"
SOURCES = {**{f"apt_dly_{y}.csv.bz2": EC + f"apt_dly_{y}.csv.bz2" for y in YEARS},
           **{f"airport_traffic_{y}.csv": EC + f"airport_traffic_{y}.csv" for y in YEARS},
           "airports.csv": "https://davidmegginson.github.io/ourairports-data/airports.csv",
           "gisco_countries_20M.geojson": "https://gisco-services.ec.europa.eu/distribution/v2/countries/geojson/CNTR_RG_20M_2020_4326.geojson",
           **{f"eurostat_avia_paoa_{y}.json": "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/avia_paoa"
              f"?format=JSON&lang=EN&freq=M&unit=PAS&tra_meas=PAS_BRD&sinceTimePeriod={y}-01&untilTimePeriod={y}-12" for y in YEARS}}

CAUSES = ["A", "C", "D", "E", "G", "I", "M", "N", "O", "P", "R", "S", "T", "V", "W", "NA"]
GROUP = {"W": "MET", "D": "MET", "G": "APT", "M": "APT", "R": "APT", "V": "APT", "C": "ATC", "S": "ATC"}
GROUPS = ["MET", "APT", "ATC", "OTH"]
MIN_ARR_DAY = 10          # umbral de estabilidad para ratios por aeropuerto
NON_COVID = [2019, 2022, 2023, 2024, 2025]


def fetch_missing(offline):
    os.makedirs(RAW, exist_ok=True)
    for name, url in SOURCES.items():
        path = os.path.join(RAW, name)
        if os.path.exists(path):
            continue
        if offline:
            sys.exit(f"Falta {name} en raw/ (ejecuta sin --offline para descargarlo)")
        print("Descargando", url)
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req) as r, open(path, "wb") as f:
            f.write(r.read())


def decode(b):
    """Los ficheros de EUROCONTROL mezclan líneas en UTF-8 y en Latin-1: se decodifica línea a línea."""
    out = []
    for line in b.split(b"\n"):
        try:
            out.append(line.decode("utf-8"))
        except UnicodeDecodeError:
            out.append(line.decode("latin-1"))
    return "\n".join(out)


def load_delays():
    frames = []
    for y in YEARS:
        frames.append(pd.read_csv(io.StringIO(decode(bz2.open(os.path.join(RAW, f"apt_dly_{y}.csv.bz2")).read()))))
    d = pd.concat(frames, ignore_index=True)
    d["date"] = pd.to_datetime(d["FLT_DATE"].str[:10])
    d["has_delay_data"] = d["DLY_APT_ARR_1"].notna()
    num = ["DLY_APT_ARR_1", "FLT_ARR_1_DLY", "FLT_ARR_1_DLY_15"] + [f"DLY_APT_ARR_{c}_1" for c in CAUSES]
    d[num] = d[num].fillna(0)                      # vacío = día sin regulación (solo para sumar)
    for g in GROUPS:
        d[g] = 0.0
    for c in CAUSES:
        d[GROUP.get(c, "OTH")] += d[f"DLY_APT_ARR_{c}_1"]
    d = d.rename(columns={"APT_ICAO": "icao", "FLT_ARR_1": "arr", "DLY_APT_ARR_1": "dly",
                          "FLT_ARR_1_DLY": "n_dly", "FLT_ARR_1_DLY_15": "n_dly15", "YEAR": "year", "MONTH_NUM": "month"})
    return d


def load_traffic():
    frames = [pd.read_csv(io.StringIO(decode(open(os.path.join(RAW, f"airport_traffic_{y}.csv"), "rb").read()))) for y in YEARS]
    t = pd.concat(frames, ignore_index=True)
    t["year"] = t["YEAR"].astype(int)
    return t.groupby(["APT_ICAO", "year"], as_index=False)["FLT_TOT_1"].sum().rename(columns={"APT_ICAO": "icao", "FLT_TOT_1": "mov"})


def load_eurostat():
    rows = []
    for y in YEARS:
        js = json.load(open(os.path.join(RAW, f"eurostat_avia_paoa_{y}.json"), encoding="utf-8"))
        dims, size = js["id"], js["size"]
        idx = {k: js["dimension"][k]["category"]["index"] for k in dims}
        inv = {k: {v: kk for kk, v in idx[k].items()} for k in dims}
        strides = np.cumprod([1] + size[::-1][:-1])[::-1]
        for flat, val in js["value"].items():
            flat = int(flat); pos = {}
            for k, s, n in zip(dims, strides, size):
                pos[k] = inv[k][(flat // s) % n]
            if pos["schedule"] == "TOTAL" and pos["tra_cov"] == "TOTAL":
                rows.append((pos["rep_airp"].split("_", 1)[1], int(pos["time"][:4]), int(pos["time"][5:]), val))
    p = pd.DataFrame(rows, columns=["icao", "year", "month", "pax"])
    return p.groupby(["icao", "year", "month"], as_index=False)["pax"].sum()


def r(x, n=3):
    return None if x is None or (isinstance(x, float) and not np.isfinite(x)) else round(float(x), n)


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--offline", action="store_true")
    fetch_missing(ap.parse_args().offline)
    os.makedirs(OUT, exist_ok=True)
    d = load_delays(); traffic = load_traffic(); pax = load_eurostat()
    facts = ["arr", "dly", "n_dly", "n_dly15"] + GROUPS
    print("Registros aeropuerto-día:", len(d), "| aeropuertos:", d.icao.nunique())

    # ---------- metadatos de aeropuertos ----------
    oa = pd.read_csv(os.path.join(RAW, "airports.csv"), usecols=["ident", "type", "latitude_deg", "longitude_deg", "iso_country", "municipality", "icao_code", "gps_code"])
    # el código OACI puede estar en ident, icao_code o gps_code (p. ej. aeropuertos renombrados o cerrados)
    oa = pd.concat([oa.assign(key=oa[c]) for c in ["ident", "icao_code", "gps_code"]]).dropna(subset=["key"])
    oa["prio"] = oa.type.map({"large_airport": 0, "medium_airport": 1, "small_airport": 2}).fillna(3)
    oa = oa.sort_values("prio").drop_duplicates("key").drop(columns=["ident", "icao_code", "gps_code", "prio"]).rename(columns={"key": "ident"})
    names = d.sort_values("date").groupby("icao").agg(name=("APT_NAME", "last"), state=("STATE_NAME", "last")).reset_index()
    recent = d[d.year >= 2023].groupby("icao").agg(arr=("arr", "sum"), dly=("dly", "sum"), days=("date", "nunique"), **{g: (g, "sum") for g in GROUPS})
    recent["arr_day"] = recent.arr / recent.days
    summer = d[(d.year >= 2023) & d.month.between(6, 9)].groupby("icao").dly.sum()
    recent["summer_share"] = (summer / recent.dly).fillna(0)
    meta = names.merge(oa, left_on="icao", right_on="ident", how="left").merge(recent[["arr_day", "dly", "summer_share"] + GROUPS], left_on="icao", right_index=True, how="left")
    meta["name"] = meta["name"].str.replace("/ ", "/", regex=False)

    # tipologías por composición de causas y estacionalidad (k-means, k=4) sobre aeropuertos con retraso relevante
    elig = meta[(meta.arr_day >= MIN_ARR_DAY) & (meta.dly >= 20000)].copy()
    X = np.column_stack([elig[g] / elig.dly for g in GROUPS] + [elig.summer_share])
    km = KMeans(n_clusters=4, n_init=50, random_state=42).fit(StandardScaler().fit_transform(X))
    elig["cluster"] = km.labels_
    cent = pd.DataFrame(X, columns=GROUPS + ["summer"]).groupby(km.labels_).mean()
    label = {}
    for c, row in cent.iterrows():
        top = row[GROUPS].idxmax()
        label[c] = {"MET": "Meteorología", "APT": "Capacidad del aeropuerto", "ATC": "Control aéreo", "OTH": "Disrupciones"}[top]
        if top == "MET" and row["summer"] > cent["summer"].median():
            label[c] = "Tormentas de verano"
    # nombres únicos
    seen = {}
    for c in label:
        seen.setdefault(label[c], []).append(c)
    for lab, cs in seen.items():
        if len(cs) > 1:
            for c in cs:
                label[c] = lab + (" (verano)" if cent.loc[c, "summer"] >= cent.loc[cs, "summer"].max() else " (todo el año)")
    meta = meta.merge(elig[["icao", "cluster"]], on="icao", how="left")
    meta["typology"] = meta.cluster.map(label)
    print("Tipologías:", meta.typology.value_counts().to_dict())
    print(cent.round(2).assign(label=[label[c] for c in cent.index]))

    airports = []
    for _, m in meta.iterrows():
        airports.append({"icao": m.icao, "name": m["name"], "state": m.state, "lat": r(m.latitude_deg, 4), "lon": r(m.longitude_deg, 4),
                         "type": m.type if isinstance(m.type, str) else None, "city": m.municipality if isinstance(m.municipality, str) else None,
                         "arr_day": r(m.arr_day, 1), "typology": m.typology if isinstance(m.typology, str) else None,
                         "spain": bool(m.state == "Spain")})
    json.dump(airports, open(os.path.join(OUT, "airports.json"), "w", encoding="utf-8"), ensure_ascii=False)

    # ---------- O1: red por mes ----------
    net = d.groupby(["year", "month"], as_index=False)[facts].sum()
    base = net[net.year == 2019].set_index("month")
    net["idx_2019"] = [100 * (row.dly / row.arr) / (base.loc[row.month, "dly"] / base.loc[row.month, "arr"]) for row in net.itertuples()]
    json.dump({"cols": ["year", "month"] + facts + ["idx_2019"], "rows": [[int(x.year), int(x.month)] + [int(getattr(x, f)) for f in facts] + [r(x.idx_2019, 1)] for x in net.itertuples()]},
              open(os.path.join(OUT, "network_monthly.json"), "w"))

    # ---------- aeropuerto x año (O1 pendientes, O2 firma, O5, explorador) ----------
    ay = d.groupby(["icao", "year"], as_index=False)[facts].sum().merge(traffic, on=["icao", "year"], how="left")
    pax_y = pax.groupby(["icao", "year"], as_index=False).pax.sum()
    ay = ay.merge(pax_y, on=["icao", "year"], how="left")
    ay["pax_per_mov"] = ay.pax / ay.mov
    ay["pax_min_est"] = ay.dly * ay.pax_per_mov       # estimación: minutos × pasajeros medios por movimiento
    cols = ["icao", "year"] + facts + ["mov", "pax", "pax_min_est"]
    json.dump({"cols": cols, "rows": [[x.icao, int(x.year)] + [int(getattr(x, f)) for f in facts] +
                                      [None if pd.isna(x.mov) else int(x.mov), None if pd.isna(x.pax) else int(x.pax), None if pd.isna(x.pax_min_est) else int(x.pax_min_est)] for x in ay.itertuples()]},
              open(os.path.join(OUT, "airport_year.json"), "w"))

    # ---------- aeropuerto x mes (O5 mapa animado) ----------
    big = set(meta.loc[meta.arr_day >= MIN_ARR_DAY, "icao"])
    am = d[d.icao.isin(big)].groupby(["icao", "year", "month"], as_index=False)[["arr", "dly", "MET", "APT", "ATC"]].sum()
    months = [f"{y}-{m:02d}" for y in YEARS for m in range(1, 13)]
    series = {}
    for icao, g in am.groupby("icao"):
        g = g.set_index(g.year.astype(str) + "-" + g.month.map("{:02d}".format)).reindex(months).fillna(0)
        series[icao] = {k: g[k].astype(int).tolist() for k in ["arr", "dly", "MET", "APT", "ATC"]}
    json.dump({"months": months, "airports": series}, open(os.path.join(OUT, "airport_monthly.json"), "w"))

    # ---------- O3: calendario diario (20 aeropuertos con más minutos 2023-2025) ----------
    top = recent.sort_values("dly", ascending=False).head(20).index.tolist()
    days = pd.date_range("2023-01-01", "2025-12-31")
    cal = {}
    for icao in top:
        g = d[(d.icao == icao) & (d.year >= 2023)].set_index("date").reindex(days).fillna(0)
        cal[icao] = {"dly": g.dly.astype(int).tolist(), "MET": g.MET.astype(int).tolist(), "ATC": g.ATC.astype(int).tolist(), "APT": g.APT.astype(int).tolist(), "arr": g.arr.astype(int).tolist()}
    json.dump({"start": "2023-01-01", "airports": top, "series": cal}, open(os.path.join(OUT, "calendar.json"), "w"))

    # ---------- O3: concentración (curva de Lorenz, años sin COVID) ----------
    nc = d[d.year.isin(NON_COVID)]
    lor = {}
    for g in ["dly"] + GROUPS:
        v = np.sort(nc[g].values)[::-1]
        cum = np.cumsum(v) / v.sum()
        qs = np.concatenate([np.linspace(0, 0.01, 21)[1:], np.linspace(0.01, 0.2, 39)[1:], np.linspace(0.2, 1, 17)[1:]])
        lor[g] = [[r(q, 4), r(cum[int(np.ceil(q * len(v))) - 1], 4)] for q in qs]
    stats = {"days": int(len(nc)), "pct_days_with_delay": r(100 * (nc.dly > 0).mean(), 1),
             "top1_share": {g: r(100 * np.sort(nc[g].values)[::-1][:int(np.ceil(0.01 * len(nc)))].sum() / nc[g].sum(), 1) for g in ["dly"] + GROUPS}}
    json.dump({"lorenz": lor, "stats": stats}, open(os.path.join(OUT, "concentration.json"), "w"))

    # ---------- O4: congestión (deciles de tráfico propio) ----------
    cg = nc[nc.icao.isin(meta.loc[meta.arr_day >= 100, "icao"])].copy()
    cg["decile"] = cg.groupby("icao").arr.transform(lambda s: np.minimum(9, (s.rank(method="first") - 1) * 10 // len(s)).astype(int) + 1)
    cg["season"] = np.where(cg.month.between(6, 9), "Verano (jun–sep)", "Resto del año")
    cg = cg.merge(meta[["icao", "typology"]], on="icao", how="left")
    def dec(df):
        s = df.groupby("decile")[["dly", "arr"]].sum()
        return [r(x, 3) for x in (s.dly / s.arr).tolist()]
    cong = {"n_airports": int(cg.icao.nunique()), "all": dec(cg), "season": {k: dec(v) for k, v in cg.groupby("season")},
            "typology": {k: dec(v) for k, v in cg.groupby("typology")}}
    cg["weekday"] = cg.date.dt.dayofweek
    wk = nc.assign(weekday=nc.date.dt.dayofweek).groupby("weekday")[["dly", "arr"]].sum()
    cong["weekday"] = [r(x, 3) for x in (wk.dly / wk.arr).tolist()]
    json.dump(cong, open(os.path.join(OUT, "congestion.json"), "w"))

    # ---------- mapa base ----------
    gj = json.load(open(os.path.join(RAW, "gisco_countries_20M.geojson"), encoding="utf-8"))
    def keep(f):
        xs = []
        def walk(c):
            if isinstance(c[0], (int, float)): xs.append(c)
            else:
                for cc in c: walk(cc)
        walk(f["geometry"]["coordinates"])
        return any(-30 < x[0] < 50 and 25 < x[1] < 72 for x in xs)
    def rnd(c):
        return [round(c[0], 2), round(c[1], 2)] if isinstance(c[0], (int, float)) else [rnd(cc) for cc in c]
    feats = [{"type": "Feature", "properties": {"id": f["properties"].get("CNTR_ID")}, "geometry": {"type": f["geometry"]["type"], "coordinates": rnd(f["geometry"]["coordinates"])}}
             for f in gj["features"] if keep(f)]
    json.dump({"type": "FeatureCollection", "features": feats}, open(os.path.join(OUT, "europe.geojson"), "w"), separators=(",", ":"))

    print("Ficheros generados en", OUT)
    for f in sorted(os.listdir(OUT)):
        print(f"  {f:28s} {os.path.getsize(os.path.join(OUT, f)) / 1024:8.0f} KB")


if __name__ == "__main__":
    main()
