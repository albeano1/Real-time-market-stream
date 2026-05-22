#!/usr/bin/env python3
"""One-time offline training — separate from the live inference path.

Use scikit-learn==1.5.2 to match the inference Docker image.
"""
import os
import pickle
import sys
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

ROOT = Path(__file__).resolve().parents[1]
MODEL_PATH = ROOT / "models" / "baseline.pkl"
FEATURE_ORDER = ["return_1s", "return_5s", "vol_30s", "vwap_dist", "spread_bps"]


def synthetic_dataset(n: int = 5000) -> tuple[np.ndarray, np.ndarray]:
    rng = np.random.default_rng(42)
    X = rng.normal(0, 1, (n, len(FEATURE_ORDER)))
    X[:, 0] *= 0.01
    X[:, 1] *= 0.02
    logits = 2.0 * X[:, 0] - 1.5 * X[:, 2] + 0.5 * X[:, 3]
    y = (logits + rng.normal(0, 0.3, n) > 0).astype(int)
    return X, y


def fetch_polygon_data() -> tuple[np.ndarray, np.ndarray] | None:
    api_key = os.getenv("POLYGON_API_KEY", "")
    if not api_key:
        return None
    try:
        import urllib.request
        import json

        symbol = "AAPL"
        url = (
            f"https://api.polygon.io/v2/aggs/ticker/{symbol}/range/1/minute/"
            f"2024-01-02/2024-01-05?adjusted=true&sort=asc&limit=5000&apiKey={api_key}"
        )
        with urllib.request.urlopen(url, timeout=30) as resp:
            data = json.loads(resp.read())
        results = data.get("results", [])
        if len(results) < 100:
            return None
        closes = np.array([r["c"] for r in results], dtype=np.float64)
        volumes = np.array([r["v"] for r in results], dtype=np.float64)
        rows = []
        labels = []
        for i in range(30, len(closes) - 1):
            ret_1 = closes[i] / closes[i - 1] - 1
            ret_5 = closes[i] / closes[i - 6] - 1
            window = closes[i - 30 : i + 1]
            vol = float(np.std(np.diff(window) / window[:-1]))
            vwap = float(np.mean(closes[i - 30 : i + 1]))
            vwap_dist = closes[i] / vwap - 1 if vwap else 0
            spread_bps = 1.0
            rows.append([ret_1, ret_5, vol, vwap_dist, spread_bps])
            labels.append(1 if closes[i + 1] > closes[i] else 0)
        return np.array(rows), np.array(labels)
    except Exception as e:
        print(f"Polygon fetch failed: {e}", file=sys.stderr)
        return None


def main() -> None:
    data = fetch_polygon_data()
    if data is None:
        print("Using synthetic training data")
        X, y = synthetic_dataset()
    else:
        X, y = data
        print(f"Trained on {len(y)} Polygon bars")

    pipeline = Pipeline([
        ("scaler", StandardScaler()),
        ("clf", LogisticRegression(max_iter=500, class_weight="balanced")),
    ])
    pipeline.fit(X, y)
    MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(MODEL_PATH, "wb") as f:
        pickle.dump(pipeline, f)
    print(f"Model saved to {MODEL_PATH}")


if __name__ == "__main__":
    main()
