"""
Learned Pairwise Re-Ranker for RateAnything Discover (`ml/train_reranker.py`).

Uses Bojan's 3-account labeled Discover feedback (`@shelfkeeper`, `@testuser`,
`@dario`: pairs judged as strong hits `y=1` vs mismatched vibe/tone `y=0`)
paired with real feature vectors (`starter_*.json` + `theme-model.json`) to fit
an L2-regularized Logistic Regression scorer via SciPy L-BFGS-B.

Exports:
  - `ml/out/reranker_weights.json`: interpretable feature weights, bias, scaler,
    and 5-fold stratified CV ROC-AUC / accuracy for the ML Seminar & SQL scorer.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
from scipy.optimize import minimize

from taxonomy import CANONICAL_THEMES, THEME_AXIS, THEME_INDEX

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / 'ml' / 'out'
MODEL_PATH = ROOT / 'supabase' / 'functions' / '_shared' / 'theme-model.json'

# Curated ground-truth judgments directly observed from Bojan's Discover snapshots
# (1 = nailed the feel/cross-media bridge, 0 = wrong vibe/genre/tone mismatch).
LABELED_PAIRS: list[tuple[str, str, int]] = [
    # --- @shelfkeeper positives ---
    ('Dishonored 2', 'Hitman 2: Silent Assassin', 1),
    ('Dishonored 2', 'Hitman: Blood Money', 1),
    ('Dishonored 2', 'Thief II: The Metal Age', 1),
    ('Dishonored 2', 'The Lies of Locke Lamora (Gentleman Bastard, #1)', 1),
    ('The Shawshank Redemption', 'Crime and Punishment', 1),
    ('The Shawshank Redemption', 'Just Mercy: A Story of Justice and Redemption', 1),
    ('Disco Elysium: The Final Cut', 'Heavy Rain', 1),
    ('Disco Elysium: The Final Cut', 'The City & the City', 1),
    ('Disco Elysium: The Final Cut', 'Touch of Evil', 1),
    ('Disco Elysium: The Final Cut', 'Blue Prince', 1),
    ('The Road', "The Handmaid's Tale", 1),
    ('The Road', 'Station Eleven', 1),
    ('The Road', 'Oryx and Crake (MaddAddam, #1)', 1),
    ('Red Rising', 'Battle Royale', 1),
    ('Red Rising', 'Mortal Engines (The Hungry City Chronicles, #1)', 1),
    ('The Odyssey', 'God of War III: Remastered', 1),
    ('The Odyssey', 'God of War: Ascension', 1),
    ('The Odyssey', 'Alexander', 1),
    # --- @testuser positives ---
    ("Howl's Moving Castle", 'Princess Mononoke (Mononoke-hime)', 1),
    ("Howl's Moving Castle", 'Cat Returns, The (Neko no ongaeshi)', 1),
    ('Memoir of a Snail', 'My Life as a Dog (Mitt liv som hund)', 1),
    ('Memoir of a Snail', 'This is Where I Leave You', 1),
    ('Memoir of a Snail', 'Transamerica', 1),
    ('Project Hail Mary', 'Leviathan Wakes (The Expanse, #1)', 1),
    ('Project Hail Mary', 'The Long Way to a Small, Angry Planet (Wayfarers, #1)', 1),
    ('Project Hail Mary', 'Out There Somewhere', 1),
    ('Project Hail Mary', 'Predestination', 1),
    ('Overcooked!', 'Octodad: Dadliest Catch', 1),
    ('Overcooked!', 'The Munchables', 1),
    # --- @dario positives ---
    ('Braveheart', 'The Patriot', 1),
    ('Braveheart', 'Kingdom of Heaven', 1),
    ('Braveheart', 'Chivalry: Medieval Warfare', 1),
    ('The Last Samurai', 'Once Upon a Time in China (Wong Fei Hung)', 1),
    ('The Last Samurai', 'Saving Private Ryan', 1),
    ('The Last Samurai', 'For Honor', 1),
    ('The Postman', 'The Book of Eli', 1),
    ('The Postman', 'Station Eleven', 1),
    ('The Postman', 'Wasteland 3', 1),
    ('The Old Man and the Sea', 'Moby-Dick or, The Whale', 1),
    ('The Old Man and the Sea', 'In the Heart of the Sea: The Tragedy of the Whaleship Essex', 1),
    ('1984', 'Brave New World', 1),
    ('1984', 'The Road', 1),
    # --- Real flagged mismatches (y = 0) ---
    ('Dishonored 2', 'Clockwork Prince (The Infernal Devices, #2)', 0),
    ('Dishonored 2', 'Terminator 2: Judgment Day', 0),
    ('Dishonored 2', "The Time Traveler's Wife", 0),
    ('Dishonored 2', 'A Civil Action', 0),
    ('Dishonored 2', 'Now You See Me 2', 0),
    ('The Road', 'Her', 0),
    ('The Road', 'The Ultimate Doom', 0),
    ('The Road', 'Crusader: No Remorse', 0),
    ('The Shawshank Redemption', 'Yesterday', 0),
    ('The Shawshank Redemption', 'Payday: The Heist', 0),
    ('Overcooked! 2', 'Renegade Ops', 0),
    ('Overcooked! 2', 'The Expendabros', 0),
    ('Overcooked! 2', 'The Rock', 0),
    ('Overcooked! 2', 'Rush Hour 2', 0),
    ('Overcooked!', 'Cloudy with a Chance of Meatballs', 0),
    ("Howl's Moving Castle", 'The Black Prism (Lightbringer, #1)', 0),
    ("Howl's Moving Castle", 'The Steel Remains (A Land Fit for Heroes #1)', 0),
    ('1984', 'Painkiller: Overdose', 0),
    ('1984', 'A Streetcar Named Desire', 0),
]

FEATURE_NAMES = [
    'plot_cos',
    'feel_cos',
    'mech_cos_same',
    'svd_cos',
    'cf_cos_same',
    'overlap_ratio',
    'ext_rating_z',
]


def load_catalog_lookup() -> tuple[dict[str, dict], dict[str, float]]:
    model = json.loads(MODEL_PATH.read_text(encoding='utf-8'))
    idfs: dict[str, float] = model['idf']

    by_title: dict[str, dict] = {}
    for fname, kind in (('starter_games.json', 'game'), ('starter_movies.json', 'movie'), ('starter_books.json', 'book')):
        rows = json.loads((OUT_DIR / fname).read_text(encoding='utf-8'))
        for r in rows:
            r = dict(r)
            r['media_type'] = kind
            by_title[r['title'].lower()] = r
    return by_title, idfs


def find_item(by_title: dict[str, dict], title: str) -> dict | None:
    tl = title.lower()
    if tl in by_title:
        return by_title[tl]
    for k, v in by_title.items():
        if tl in k or k.startswith(tl):
            return v
    return None


def axis_cosine(a: dict, b: dict, idfs: dict[str, float], axis: str) -> float:
    va = {k: float(v) * float(idfs.get(k, 1.0)) for k, v in (a.get('themes') or {}).items() if THEME_AXIS.get(k) == axis}
    vb = {k: float(v) * float(idfs.get(k, 1.0)) for k, v in (b.get('themes') or {}).items() if THEME_AXIS.get(k) == axis}
    na = math.sqrt(sum(v * v for v in va.values()))
    nb = math.sqrt(sum(v * v for v in vb.values()))
    if na <= 1e-6 or nb <= 1e-6:
        return 0.0
    dot = sum(va[k] * vb[k] for k in va if k in vb)
    return min(1.0, max(0.0, dot / (na * nb)))


def vec_cosine(a: list[float] | None, b: list[float] | None) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(float(x) * float(y) for x, y in zip(a, b))
    na = math.sqrt(sum(float(x) * float(x) for x in a))
    nb = math.sqrt(sum(float(y) * float(y) for y in b))
    if na <= 1e-6 or nb <= 1e-6:
        return 0.0
    return min(1.0, max(0.0, dot / (na * nb)))


def extract_features(seed: dict, pick: dict, idfs: dict[str, float]) -> np.ndarray:
    same = seed['media_type'] == pick['media_type']
    plot_c = axis_cosine(seed, pick, idfs, 'plot')
    feel_c = axis_cosine(seed, pick, idfs, 'feel')
    mech_c = axis_cosine(seed, pick, idfs, 'mechanic') if same else 0.0
    svd_c = vec_cosine(seed.get('svd'), pick.get('svd'))
    cf_c = vec_cosine(seed.get('cf_vec'), pick.get('cf_vec')) if same else 0.0

    seed_rich = {k for k, v in (seed.get('themes') or {}).items() if float(v) >= 0.25}
    pick_rich = {k for k, v in (pick.get('themes') or {}).items() if float(v) >= 0.25}
    ov_ratio = min(1.0, len(seed_rich & pick_rich) / max(1.0, min(4.0, float(len(seed_rich)))))
    rating = float(pick.get('rating') or pick.get('rating_avg') or 70.0)
    rating_z = max(-1.0, min(1.5, (rating - 70.0) / 15.0))

    return np.array([plot_c, feel_c, mech_c, svd_c, cf_c, ov_ratio, rating_z], dtype=np.float64)


def sigmoid(z: np.ndarray) -> np.ndarray:
    return 1.0 / (1.0 + np.exp(-np.clip(z, -30.0, 30.0)))


def fit_l2_logistic(X: np.ndarray, y: np.ndarray, c_reg: float = 1.5) -> tuple[np.ndarray, float]:
    n, d = X.shape
    lam = 1.0 / max(1e-6, c_reg)

    def loss_and_grad(params: np.ndarray) -> tuple[float, np.ndarray]:
        w, b = params[:d], params[d]
        p = sigmoid(X @ w + b)
        eps = 1e-9
        loss = -np.mean(y * np.log(p + eps) + (1.0 - y) * np.log(1.0 - p + eps)) + 0.5 * lam * np.sum(w * w)
        diff = (p - y) / n
        gw = X.T @ diff + lam * w
        gb = float(np.sum(diff))
        return float(loss), np.append(gw, gb)

    res = minimize(loss_and_grad, np.zeros(d + 1), jac=True, method='L-BFGS-B')
    return res.x[:d], float(res.x[d])


def roc_auc(y_true: np.ndarray, scores: np.ndarray) -> float:
    pos = scores[y_true == 1]
    neg = scores[y_true == 0]
    if len(pos) == 0 or len(neg) == 0:
        return 0.5
    wins = sum(1.0 if p > n else 0.5 if p == n else 0.0 for p in pos for n in neg)
    return wins / (len(pos) * len(neg))


def main() -> None:
    by_title, idfs = load_catalog_lookup()
    rows, labels, skipped = [], [], []
    for s_t, p_t, y in LABELED_PAIRS:
        s = find_item(by_title, s_t)
        p = find_item(by_title, p_t)
        if not s or not p:
            skipped.append((s_t, p_t))
            continue
        rows.append(extract_features(s, p, idfs))
        labels.append(y)

    X = np.vstack(rows)
    y = np.array(labels, dtype=np.float64)

    # 5-fold stratified CV
    pos_idx = np.where(y == 1)[0]
    neg_idx = np.where(y == 0)[0]
    oof_preds = np.zeros(len(y), dtype=np.float64)
    for fold in range(5):
        val_p = pos_idx[fold::5]
        val_n = neg_idx[fold::5]
        val = np.concatenate([val_p, val_n])
        tr = np.setdiff1d(np.arange(len(y)), val)
        w, b = fit_l2_logistic(X[tr], y[tr])
        oof_preds[val] = sigmoid(X[val] @ w + b)

    cv_auc = roc_auc(y, oof_preds)
    cv_acc = float(np.mean((oof_preds >= 0.5) == y))

    w_full, b_full = fit_l2_logistic(X, y)
    # Normalize positive ranking weights cleanly while inspecting signed coefficients
    pos_sum = float(np.sum(np.maximum(0.0, w_full[:6]))) or 1.0
    norm_w = {name: round(float(max(0.0, w_full[i]) / pos_sum), 4) for i, name in enumerate(FEATURE_NAMES[:6])}

    out = {
        'samples': int(len(y)),
        'positives': int(y.sum()),
        'negatives': int(len(y) - y.sum()),
        'skipped': skipped,
        'cv_roc_auc': round(cv_auc, 4),
        'cv_accuracy': round(cv_acc, 4),
        'raw_weights': {name: round(float(w_full[i]), 4) for i, name in enumerate(FEATURE_NAMES)},
        'bias': round(b_full, 4),
        'normalized_positive_weights': norm_w,
    }
    (OUT_DIR / 'reranker_weights.json').write_text(json.dumps(out, indent=2), encoding='utf-8')
    print(f'Reranker fit on {len(y)} pairs (skipped {len(skipped)}): CV AUC={cv_auc:.4f}, CV Acc={cv_acc:.4f}')
    print('Raw weights:', out['raw_weights'])
    print('Normalized positive blend:', norm_w)


if __name__ == '__main__':
    main()
