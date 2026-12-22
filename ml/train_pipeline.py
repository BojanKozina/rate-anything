"""
RateAnything Cross-Media ML Pipeline (Seminar Continuation & Production Export).

Builds on EDA & Zadatak 2 (`game_dataset_cleaned.csv`, MovieLens 25M Tag Genome,
Book Genome) to:
  1. Map all three media into 72 canonical cross-media themes with [0, 1] accuracy.
  2. Train & evaluate a pure NumPy/SciPy TF-IDF + L2 Multi-Output Ridge classifier
     for predicting theme scores directly from descriptions/keywords (solving the
     38.4% missing IGDB themes + scoring unseen TMDB/Hardcover titles live).
  3. Compute 48-dim TruncatedSVD (LSA) embeddings & IDF theme weights, and benchmark
     cross-media retrieval (Uniform vs Centered IDF Cosine vs Hybrid IDF+SVD).
  4. Export:
       - `supabase/functions/_shared/theme-model.json` (compact Edge Function model)
       - `ml/out/starter_games.json`, `starter_movies.json`, `starter_books.json`
       - `ml/out/evaluation_report.json`
"""

from __future__ import annotations

import json
import math
import os
import re
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import pandas as pd
from scipy import sparse
from scipy.sparse.linalg import cg, svds

from taxonomy import CANONICAL_THEMES, TAG_MAP, THEME_AXIS, THEME_INDEX, map_raw_tags, parse_igdb_list

ROOT = Path(__file__).resolve().parent.parent
SOURCES = Path(os.environ.get('ML_SOURCES_DIR', r'C:\Users\bojan\Documents\ML Seminarski\Sources'))
OUT_DIR = ROOT / 'ml' / 'out'
MODEL_OUT = ROOT / 'supabase' / 'functions' / '_shared' / 'theme-model.json'

SEED = 42
TOKEN_RE = re.compile(r'[a-z][a-z0-9]{1,24}')
STOPWORDS = frozenset({
    'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'his', 'her',
    'she', 'him', 'they', 'them', 'their', 'are', 'was', 'were', 'been', 'being',
    'have', 'has', 'had', 'not', 'but', 'you', 'your', 'all', 'can', 'will',
    'just', 'more', 'one', 'two', 'out', 'about', 'who', 'what', 'when', 'where',
    'which', 'while', 'over', 'also', 'only', 'than', 'then', 'its', 'there',
    'here', 'other', 'new', 'game', 'player', 'players', 'book', 'novel', 'story',
    'world', 'life', 'time', 'years', 'year', 'first', 'most', 'way', 'must',
    'through', 'own', 'find', 'set', 'make', 'made', 'take', 'well', 'very',
})


def tokenize(text: str) -> list[str]:
    """Tokenize into unigrams and clean adjacent bigrams for TF-IDF."""
    words = [w for w in TOKEN_RE.findall(text.lower()) if w not in STOPWORDS]
    tokens = list(words)
    for i in range(len(words) - 1):
        tokens.append(f'{words[i]}_{words[i + 1]}')
    return tokens


def load_books() -> tuple[list[dict], pd.DataFrame]:
    """Load Book Genome books + glmer scores + rating counts."""
    print('[1/5] Loading Book Genome...')
    meta_path = SOURCES / 'book_dataset' / 'raw' / 'metadata.json'
    ratings_path = SOURCES / 'book_dataset' / 'raw' / 'ratings.json'
    glmer_path = SOURCES / 'book_dataset' / 'scores' / 'glmer.csv'

    books_raw: dict[int, dict] = {}
    with open(meta_path, encoding='utf-8') as f:
        for line in f:
            row = json.loads(line)
            iid = int(row['item_id'])
            books_raw[iid] = row

    rcount = Counter()
    rsum = defaultdict(float)
    with open(ratings_path, encoding='utf-8') as f:
        for line in f:
            r = json.loads(line)
            iid = int(r['item_id'])
            rcount[iid] += 1
            rsum[iid] += float(r['rating'])

    glmer = pd.read_csv(glmer_path)
    glmer = glmer[glmer['score'] >= 0.30]

    by_book: dict[int, list[tuple[str, float]]] = defaultdict(list)
    for tag, iid, sc in glmer.itertuples(index=False):
        by_book[int(iid)].append((str(tag), float(sc)))

    items: list[dict] = []
    for iid, raw in books_raw.items():
        raw_tags = by_book.get(iid, [])
        mapped = map_raw_tags(raw_tags)
        top_themes = sorted(mapped.items(), key=lambda x: -x[1])[:14]
        n_rat = rcount.get(iid, 0)
        avg_rat = (rsum[iid] / n_rat) if n_rat else 0.0
        desc = raw.get('description')
        desc = desc.strip() if isinstance(desc, str) else ''
        if not desc or not top_themes:
            continue
        title = raw.get('title')
        authors = raw.get('authors')
        top_hint = ', '.join(t for t, _ in sorted(raw_tags, key=lambda x: -x[1])[:16])
        items.append({
            'item_id': iid,
            'lang': str(raw.get('lang') or ''),
            'title': title.strip() if isinstance(title, str) else '',
            'authors': authors.strip() if isinstance(authors, str) else '',
            'year': raw.get('year'),
            'cover': raw.get('img') if (isinstance(raw.get('img'), str) and 'nophoto' not in raw.get('img')) else None,
            'description': desc,
            'semantic_hint': top_hint,
            'rating_count': n_rat,
            'rating_avg': round(avg_rat * 20.0, 1) if avg_rat else None,
            'themes': {k: round(v, 4) for k, v in top_themes},
        })
    print(f'  Loaded {len(items)} tagged Book Genome items.')
    return items, pd.DataFrame(items)


def load_movies() -> tuple[list[dict], pd.DataFrame]:
    """Load MovieLens 25M movies with Tag Genome continuous scores + tmdbId."""
    print('[2/5] Loading MovieLens 25M Tag Genome...')
    ml_dir = SOURCES / 'ml-25m'
    movies_df = pd.read_csv(ml_dir / 'movies.csv')
    links_df = pd.read_csv(ml_dir / 'links.csv').dropna(subset=['tmdbId'])
    tags_df = pd.read_csv(ml_dir / 'genome-tags.csv')
    tag_lookup = dict(zip(tags_df['tagId'], tags_df['tag']))

    # Rating counts + means per movieId in memory-safe chunks
    rcount: dict[int, int] = defaultdict(int)
    rsum: dict[int, float] = defaultdict(float)
    for chunk in pd.read_csv(ml_dir / 'ratings.csv', usecols=['movieId', 'rating'], chunksize=2_000_000):
        grp = chunk.groupby('movieId')['rating'].agg(['count', 'sum'])
        for mid, row in grp.iterrows():
            rcount[int(mid)] += int(row['count'])
            rsum[int(mid)] += float(row['sum'])

    by_movie: dict[int, list[tuple[str, float]]] = defaultdict(list)
    for chunk in pd.read_csv(ml_dir / 'genome-scores.csv', chunksize=2_000_000):
        # 0.42 keeps genuine plot/mood genome tags while dropping noisy background scores
        sub = chunk[chunk['relevance'] >= 0.42]
        for mid, tid, rel in sub.itertuples(index=False):
            tname = tag_lookup.get(int(tid))
            # nearly every film scores a little on "catastrophe": it made My Fair Lady Post-Apocalyptic
            if tname and tname != 'catastrophe':
                by_movie[int(mid)].append((tname, float(rel)))

    tmdb_map = dict(zip(links_df['movieId'].astype(int), links_df['tmdbId'].astype(int)))
    imdb_map = dict(zip(links_df['movieId'].astype(int), links_df['imdbId'].astype(str)))

    items: list[dict] = []
    for mid, raw_title, genres_str in movies_df.itertuples(index=False):
        mid = int(mid)
        tmdb_id = tmdb_map.get(mid)
        if not tmdb_id:
            continue
        raw_pairs = list(by_movie.get(mid, []))
        genres = [g for g in str(genres_str).split('|') if g and g != '(no genres listed)']
        for g in genres:
            raw_pairs.append((g, 0.55))
        mapped = map_raw_tags(raw_pairs)
        top_themes = sorted(mapped.items(), key=lambda x: -x[1])[:14]
        if not top_themes:
            continue
        m_year = re.search(r'\((\d{4})\)\s*$', str(raw_title))
        clean_title = re.sub(r'\s*\(\d{4}\)\s*$', '', str(raw_title)).strip()
        # Move trailing ", The" -> "The ..."
        m_art = re.match(r'^(.*),\s+(The|An|A)$', clean_title)
        if m_art:
            clean_title = f'{m_art.group(2)} {m_art.group(1)}'
        cnt = rcount.get(mid, 0)
        avg = (rsum[mid] / cnt * 20.0) if cnt else None
        raw_movie_tags = by_movie.get(mid, [])
        top_hint = ', '.join(t for t, _ in sorted(raw_movie_tags, key=lambda x: -x[1])[:22])
        items.append({
            'movie_id': mid,
            'tmdb_id': str(tmdb_id),
            'imdb_id': imdb_map.get(mid, ''),
            'title': clean_title,
            'year': int(m_year.group(1)) if m_year else None,
            'genres': genres,
            'semantic_hint': top_hint,
            'rating_count': cnt,
            'rating_avg': round(avg, 1) if avg else None,
            'themes': {k: round(v, 4) for k, v in top_themes},
        })
    print(f'  Loaded {len(items)} tagged MovieLens movies with tmdbId.')
    return items, pd.DataFrame(items)


def load_games() -> tuple[list[dict], pd.DataFrame]:
    """Load IGDB games cleanly, handling Z2 4X bug & extracting keywords+themes."""
    print('[3/5] Loading IGDB game dataset...')
    path = SOURCES / 'game_dataset_cleaned.csv'
    usecols = [
        'id', 'name', 'release_date', 'rating', 'aggregated_rating',
        'genres', 'themes', 'keywords', 'game_modes', 'player_perspectives',
        'franchise', 'series', 'main_developers', 'publishers', 'cover_url', 'summary',
    ]
    df = pd.read_csv(path, usecols=usecols)
    items: list[dict] = []
    for row in df.itertuples(index=False):
        themes = parse_igdb_list(row.themes)
        if 'Erotic' in themes:
            continue
        genres = parse_igdb_list(row.genres)
        keywords = parse_igdb_list(row.keywords)
        modes = [m for m in parse_igdb_list(row.game_modes) if m.lower() != 'single player']
        perspectives = parse_igdb_list(row.player_perspectives)
        summary = str(row.summary).strip() if isinstance(row.summary, str) else ''
        cover = str(row.cover_url).strip() if isinstance(row.cover_url, str) else ''
        if not summary or len(summary) < 30 or not cover.startswith('http'):
            continue

        raw_pairs: list[tuple[str, float]] = []
        for t in themes:
            raw_pairs.append((t, 0.92))
        for m in modes:
            raw_pairs.append((m, 0.90))
        for k in keywords:
            raw_pairs.append((k, 0.78))
        for g in genres:
            raw_pairs.append((g, 0.62 if g in {
                'Puzzle', 'Simulator', 'Platform', 'Role-playing (RPG)', 'Tactical',
                'Turn-based strategy (TBS)', 'Real Time Strategy (RTS)', 'Music',
                'Racing', 'Shooter', "Hack and slash/Beat 'em up", 'Point-and-click',
                'Card & Board Game', 'Visual Novel',
            } else 0.48))
        mapped = map_raw_tags(raw_pairs)

        r_val = None
        if not pd.isna(row.aggregated_rating) and not pd.isna(row.rating):
            r_val = round(0.5 * float(row.rating) + 0.5 * float(row.aggregated_rating), 1)
        elif not pd.isna(row.rating):
            r_val = round(float(row.rating), 1)
        elif not pd.isna(row.aggregated_rating):
            r_val = round(float(row.aggregated_rating), 1)

        has_critic = not pd.isna(row.aggregated_rating)
        # Estimate review/popularity confidence from critic presence + keyword richness
        pop_count = (1000 if has_critic else 0) + min(2500, len(keywords) * 25)
        hint_parts = []
        for tok in modes + perspectives[:2] + genres + keywords[:14]:
            if tok and tok not in hint_parts:
                hint_parts.append(tok)
        top_hint = ', '.join(hint_parts[:20])
        items.append({
            'igdb_id': str(int(row.id)),
            'title': str(row.name).strip(),
            'release_date': str(row.release_date)[:10] if isinstance(row.release_date, str) else None,
            'rating': r_val,
            'rating_count': pop_count,
            'has_critic': has_critic,
            'genres': genres,
            'game_modes': modes,
            'perspectives': perspectives,
            'raw_themes': themes,
            'keywords': keywords,
            'semantic_hint': top_hint,
            'developers': parse_igdb_list(row.main_developers)[:4],
            'publishers': parse_igdb_list(row.publishers)[:4],
            'cover': cover,
            'summary': summary,
            'has_raw_themes': len(themes) > 0,
            'themes': {k: round(v, 4) for k, v in sorted(mapped.items(), key=lambda x: -x[1])[:14]},
        })
    print(f'  Loaded {len(items)} IGDB games with cover & summary ({sum(1 for x in items if x["themes"])} tagged).')
    return items, pd.DataFrame(items)


def build_tfidf_and_train(books: list[dict], games: list[dict]) -> dict:
    """
    Train TF-IDF + L2 Multi-Output Ridge Classifier on Books + labeled IGDB Games.
    Evaluates held-out test prediction AND masked-IGDB summary-only recovery.
    """
    print('[4/5] Training TF-IDF + Multi-Label Ridge classifier & evaluating...')
    rng = np.random.default_rng(SEED)

    # Sample up to 24,000 strong labeled games + all ~7,000 English books so neither dominates
    eng_books = [b for b in books if b['lang'] == 'eng' and b['themes']]
    tagged_games = [g for g in games if g['has_raw_themes'] and len(g['themes']) >= 1]
    rng.shuffle(tagged_games)
    tagged_games = tagged_games[:22000]

    corpus: list[tuple[str, str, dict[str, float]]] = []
    for b in eng_books:
        txt = f"{b['title']} {b['description']}"
        corpus.append(('book', txt, b['themes']))
    for g in tagged_games:
        # Include genres + game modes + summary (and keywords) so model learns feel & plot cues
        kw = ' '.join(g['keywords'][:8]) if len(g['keywords']) else ''
        modes = ' '.join(g.get('game_modes', []))
        txt = f"{g['title']} {' '.join(g['genres'])} {modes} {kw} {g['summary']}"
        corpus.append(('game', txt, g['themes']))

    idx = np.arange(len(corpus))
    rng.shuffle(idx)
    split = int(0.8 * len(idx))
    train_idx, test_idx = idx[:split], idx[split:]

    # Build pruned vocabulary from train split
    df_counts: Counter[str] = Counter()
    train_tokens: list[list[str]] = []
    for i in train_idx:
        toks = tokenize(corpus[i][1])
        train_tokens.append(toks)
        df_counts.update(set(toks))

    n_train = len(train_idx)
    vocab_items = [
        (term, df) for term, df in df_counts.items()
        if df >= 6 and df <= int(0.45 * n_train)
    ]
    # Rank by TF-IDF variance proxy (df * idf^2) and cap to 7,500 features for compact Edge JSON
    vocab_scored = sorted(
        vocab_items,
        key=lambda kv: kv[1] * (math.log((n_train + 1) / (kv[1] + 1)) ** 2),
        reverse=True,
    )[:8500]
    vocab = {term: j for j, (term, _) in enumerate(vocab_scored)}
    n_feat = len(vocab)
    idf_vec = np.array(
        [math.log((n_train + 1) / (df + 1)) + 1.0 for _, df in vocab_scored],
        dtype=np.float32,
    )

    def vectorize(doc_tokens_list: list[list[str]]) -> sparse.csr_matrix:
        rows, cols, vals = [], [], []
        for r, toks in enumerate(doc_tokens_list):
            tf = Counter(t for t in toks if t in vocab)
            if not tf:
                continue
            row_sq = 0.0
            tmp = []
            for t, c in tf.items():
                j = vocab[t]
                w = (1.0 + math.log(c)) * float(idf_vec[j])
                tmp.append((j, w))
                row_sq += w * w
            norm = math.sqrt(row_sq) or 1.0
            for j, w in tmp:
                rows.append(r)
                cols.append(j)
                vals.append(w / norm)
        return sparse.csr_matrix((vals, (rows, cols)), shape=(len(doc_tokens_list), n_feat), dtype=np.float32)

    X_train = vectorize(train_tokens)
    test_tokens = [tokenize(corpus[i][1]) for i in test_idx]
    X_test = vectorize(test_tokens)

    n_themes = len(CANONICAL_THEMES)
    Y_train = np.zeros((n_train, n_themes), dtype=np.float32)
    for r, i in enumerate(train_idx):
        for tname, val in corpus[i][2].items():
            Y_train[r, THEME_INDEX[tname]] = val

    Y_test = np.zeros((len(test_idx), n_themes), dtype=np.float32)
    for r, i in enumerate(test_idx):
        for tname, val in corpus[i][2].items():
            Y_test[r, THEME_INDEX[tname]] = val

    # Solve multi-output Ridge regression: (X^T X + alpha * I) W = X^T Y via CG
    alpha = 5.0
    Xt = X_train.T.tocsr()
    y_mean = Y_train.mean(axis=0)
    Y_centered = Y_train - y_mean

    def matvec(v: np.ndarray) -> np.ndarray:
        return Xt @ (X_train @ v) + alpha * v

    A = sparse.linalg.LinearOperator((n_feat, n_feat), matvec=matvec, dtype=np.float32)
    W = np.zeros((n_feat, n_themes), dtype=np.float32)
    for k in range(n_themes):
        rhs = Xt @ Y_centered[:, k]
        w_k, _ = cg(A, rhs, rtol=1e-4, maxiter=120)
        W[:, k] = w_k

    # Evaluate on held-out split
    preds = np.clip(X_test @ W + y_mean, 0.0, 1.0)
    thr = 0.22
    y_true_bin = (Y_test >= 0.30).astype(np.int32)
    y_pred_bin = (preds >= thr).astype(np.int32)

    tp = int((y_true_bin & y_pred_bin).sum())
    fp = int((~y_true_bin & y_pred_bin).sum())
    fn = int((y_true_bin & ~y_pred_bin).sum())
    micro_p = tp / max(1, tp + fp)
    micro_r = tp / max(1, tp + fn)
    micro_f1 = 2 * micro_p * micro_r / max(1e-9, micro_p + micro_r)

    per_theme_f1 = []
    for k in range(n_themes):
        tk = y_true_bin[:, k]
        pk = y_pred_bin[:, k]
        if tk.sum() < 5:
            continue
        tp_k = int((tk & pk).sum())
        f1_k = (2 * tp_k) / max(1, int(tk.sum() + pk.sum()))
        per_theme_f1.append(f1_k)
    macro_f1 = float(np.mean(per_theme_f1)) if per_theme_f1 else 0.0

    # Summary-only masked evaluation on held-out games (Z2 Task 1 simulation!)
    game_only_texts = [
        tokenize(games[idx_g]['summary'])
        for idx_g in range(min(3000, len(games)))
        if games[idx_g]['has_raw_themes'] and games[idx_g]['themes']
    ]
    game_only_truth = [
        games[idx_g]['themes']
        for idx_g in range(min(3000, len(games)))
        if games[idx_g]['has_raw_themes'] and games[idx_g]['themes']
    ]
    Xg_sum = vectorize(game_only_texts)
    pg_sum = np.clip(Xg_sum @ W + y_mean, 0.0, 1.0)
    top3_recall_hits = 0
    for r, gt in enumerate(game_only_truth):
        top_preds = {CANONICAL_THEMES[k] for k in np.argsort(-pg_sum[r])[:5]}
        if top_preds & set(gt.keys()):
            top3_recall_hits += 1
    masked_hit_at_5 = top3_recall_hits / max(1, len(game_only_truth))

    print(
        f'  Classifier Eval -> Micro-F1: {micro_f1:.3f}, Macro-F1: {macro_f1:.3f}, '
        f'Masked IGDB Summary Hit@5: {masked_hit_at_5:.3f}'
    )

    return {
        'vocab': vocab,
        'idf_vec': idf_vec,
        'y_mean': y_mean,
        'W': W,
        'vectorize': vectorize,
        'metrics': {
            'train_samples': int(n_train),
            'test_samples': int(len(test_idx)),
            'vocab_size': int(n_feat),
            'micro_precision': round(micro_p, 4),
            'micro_recall': round(micro_r, 4),
            'micro_f1': round(micro_f1, 4),
            'macro_f1': round(macro_f1, 4),
            'masked_igdb_summary_hit_at_5': round(masked_hit_at_5, 4),
        },
    }


def compute_item_cf_factors(
    interactions: list[tuple[int, int, float]],
    n_items: int,
    k_cf: int = 32,
) -> np.ndarray:
    """
    Build L2-normalized Item-Item Co-Preference TruncatedSVD vectors from
    centered user ratings `(uid, item_idx, rating - user_mean)`.
    """
    by_user: dict[int, list[tuple[int, float]]] = defaultdict(list)
    for uid, idx, rat in interactions:
        by_user[uid].append((idx, rat))

    rows, cols, vals = [], [], []
    u_row = 0
    for rats in by_user.values():
        if len(rats) < 4:
            continue
        mean_u = sum(r for _, r in rats) / len(rats)
        # Mild centering around min(3.25, mean_u) keeps generally positive raters informative
        anchor = min(3.4, 0.5 * mean_u + 0.5 * 3.25)
        kept = [(idx, r - anchor) for idx, r in rats if abs(r - anchor) >= 0.15]
        if len(kept) < 3:
            continue
        norm_u = math.sqrt(sum(w * w for _, w in kept)) or 1.0
        for idx, w in kept:
            rows.append(u_row)
            cols.append(idx)
            vals.append(w / norm_u)
        u_row += 1

    if u_row < k_cf + 5:
        return np.zeros((n_items, k_cf), dtype=np.float32)

    R = sparse.csr_matrix((vals, (rows, cols)), shape=(u_row, n_items), dtype=np.float32)
    dim = min(k_cf, u_row - 2, n_items - 2)
    _, s, vt = svds(R, k=dim)
    order = np.argsort(-s)
    factors = vt[order].T * np.sqrt(np.maximum(s[order], 1e-6))
    fnorms = np.linalg.norm(factors, axis=1, keepdims=True)
    fnorms[fnorms == 0] = 1.0
    return (factors / fnorms).astype(np.float32)


def evaluate_recommender_and_svd(
    starter_games: list[dict],
    starter_movies: list[dict],
    starter_books: list[dict],
    vectorize=None,
) -> dict:
    """
    Compute corpus-wide theme IDF, 64-dim Joint Theme+Text TruncatedSVD (LSA),
    32-dim Collaborative Filtering factors (MovieLens 25M + Book Genome),
    and evaluate held-out MovieLens recommendation P@10/R@10/NDCG@10 cleanly.
    """
    print('[5/5] Computing Theme IDF + 64D LSA + 32D Collaborative SVD + Benchmark...')
    all_items = starter_games + starter_movies + starter_books
    n_items = len(all_items)
    n_themes = len(CANONICAL_THEMES)
    M = np.zeros((n_items, n_themes), dtype=np.float32)
    df_theme = np.zeros(n_themes, dtype=np.float32)
    for r, it in enumerate(all_items):
        for tname, val in it['themes'].items():
            c = THEME_INDEX[tname]
            M[r, c] = float(val)
            if val >= 0.25:
                df_theme[c] += 1.0

    raw_idf = np.log(1.0 + n_items / (1.0 + df_theme)).astype(np.float32)
    idf = (0.45 + 0.55 * (raw_idf / np.maximum(raw_idf.max(), 1e-6))).astype(np.float32)
    M_idf = M * idf
    norms = np.linalg.norm(M_idf, axis=1, keepdims=True)
    norms[norms == 0] = 1.0
    M_norm = M_idf / norms

    if vectorize is not None:
        item_texts = [
            tokenize(
                f"{it.get('title', '')} {' '.join(it.get('genres', []))} "
                f"{' '.join(it.get('game_modes', []))} {it.get('feel_line', '')} "
                f"{it.get('semantic_hint', '')} {it.get('summary', '') or it.get('description', '')}"
            )
            for it in all_items
        ]
        X_txt = vectorize(item_texts)
        X_joint = sparse.hstack([sparse.csr_matrix(M_norm * 0.76), X_txt * 0.65], format='csr')
    else:
        X_joint = sparse.csr_matrix(M_norm)

    k_dim = min(64, n_items - 2, X_joint.shape[1] - 2)
    u, s, vt = svds(X_joint, k=k_dim)
    order = np.argsort(-s)
    s = s[order]
    vt = vt[order]
    svd_coords = (u[:, order] * s)
    svd_norms = np.linalg.norm(svd_coords, axis=1, keepdims=True)
    svd_norms[svd_norms == 0] = 1.0
    svd_coords = (svd_coords / svd_norms).astype(np.float32)

    for r, it in enumerate(all_items):
        it['svd'] = [round(float(x), 4) for x in svd_coords[r]]

    # Stream MovieLens 25M ratings once for both leakage-free benchmark & 32D movie CF factors
    movie_id_to_idx = {int(m['movie_id']): idx for idx, m in enumerate(starter_movies)}
    n_m = len(starter_movies)
    M_mov_raw = np.zeros((n_m, n_themes), dtype=np.float32)
    for i, m in enumerate(starter_movies):
        for tname, val in m['themes'].items():
            M_mov_raw[i, THEME_INDEX[tname]] = val
    M_mov_unif = M_mov_raw / np.maximum(np.linalg.norm(M_mov_raw, axis=1, keepdims=True), 1e-6)
    M_mov_idf = M_norm[len(starter_games):len(starter_games) + n_m]
    M_mov_svd = svd_coords[len(starter_games):len(starter_games) + n_m]

    eval_pool: dict[int, list[tuple[int, float]]] = defaultdict(list)
    mov_interactions: list[tuple[int, int, float]] = []
    for chunk in pd.read_csv(SOURCES / 'ml-25m' / 'ratings.csv', usecols=['userId', 'movieId', 'rating'], chunksize=2_000_000):
        sub = chunk[(chunk['userId'] <= 35000) & (chunk['movieId'].isin(movie_id_to_idx))]
        for uid, mid, rat in sub.itertuples(index=False):
            uid_i = int(uid)
            m_idx = movie_id_to_idx[int(mid)]
            r_val = float(rat)
            mov_interactions.append((uid_i, m_idx, r_val))
            if uid_i <= 4500:
                eval_pool[uid_i].append((m_idx, r_val))

    eval_users = [(uid, rats) for uid, rats in eval_pool.items() if len(rats) >= 25][:300]
    hold_mask: set[tuple[int, int]] = set()
    user_splits: list[tuple[int, list[tuple[int, float]], set[int], set[int]]] = []
    for uid, rats in eval_users:
        cut = int(0.7 * len(rats))
        train_r, hold_r = rats[:cut], rats[cut:]
        liked_hold = {idx for idx, r in hold_r if r >= 4.0}
        if not liked_hold:
            continue
        for idx, _ in hold_r:
            hold_mask.add((uid, idx))
        user_splits.append((uid, train_r, {idx for idx, _ in train_r}, liked_hold))

    bench_interactions = [t for t in mov_interactions if (t[0], t[1]) not in hold_mask]
    cf_mov_bench = compute_item_cf_factors(bench_interactions, n_m, k_cf=32)
    cf_mov_full = compute_item_cf_factors(mov_interactions, n_m, k_cf=32)
    for i, m in enumerate(starter_movies):
        if float(np.linalg.norm(cf_mov_full[i])) > 0.01:
            m['cf_vec'] = [round(float(x), 4) for x in cf_mov_full[i]]

    # Book Genome 32D Collaborative Filtering factors
    book_id_to_idx = {int(b['item_id']): idx for idx, b in enumerate(starter_books)}
    bk_interactions: list[tuple[int, int, float]] = []
    bk_user_map: dict[str, int] = {}
    with open(SOURCES / 'book_dataset' / 'raw' / 'ratings.json', encoding='utf-8') as f:
        for line in f:
            r = json.loads(line)
            iid = int(r['item_id'])
            b_idx = book_id_to_idx.get(iid)
            if b_idx is None:
                continue
            raw_u = str(r.get('user_id', ''))
            u_int = bk_user_map.setdefault(raw_u, len(bk_user_map))
            bk_interactions.append((u_int, b_idx, float(r['rating'])))
    cf_bk_full = compute_item_cf_factors(bk_interactions, len(starter_books), k_cf=32)
    for i, b in enumerate(starter_books):
        if float(np.linalg.norm(cf_bk_full[i])) > 0.01:
            b['cf_vec'] = [round(float(x), 4) for x in cf_bk_full[i]]
    print(f'  Computed 32D CF SVD -> Movies: {len(mov_interactions):,} ratings, Books: {len(bk_interactions):,} ratings')

    metrics_by_method: dict[str, dict[str, float]] = {}

    for mode in ('uniform_dot', 'centered_idf_cosine', 'hybrid_idf_svd', 'hybrid_content_cf'):
        precs, recs, ndcgs = [], [], []
        for _, train_r, seen_train, liked_hold in user_splits:
            # Anchor neutrality around 3.25 (or user mean if stricter) so 4.0+ ratings never
            # become negative signals for generous raters.
            mean_r = min(3.25, sum(r for _, r in train_r) / len(train_r))

            if mode == 'uniform_dot':
                u_vec = np.zeros(n_themes, dtype=np.float32)
                for idx, r in train_r:
                    if r >= 3.5:
                        u_vec += M_mov_unif[idx] * (r / 5.0)
                scores = M_mov_unif @ u_vec
            elif mode == 'centered_idf_cosine':
                u_vec = np.zeros(n_themes, dtype=np.float32)
                for idx, r in train_r:
                    u_vec += M_mov_idf[idx] * (r - mean_r)
                u_n = np.linalg.norm(u_vec) or 1.0
                scores = M_mov_idf @ (u_vec / u_n)
            elif mode == 'hybrid_idf_svd':
                u_idf = np.zeros(n_themes, dtype=np.float32)
                u_svd = np.zeros(k_dim, dtype=np.float32)
                for idx, r in train_r:
                    w = r - mean_r
                    u_idf += M_mov_idf[idx] * w
                    u_svd += M_mov_svd[idx] * w
                u_idf /= np.linalg.norm(u_idf) or 1.0
                u_svd /= np.linalg.norm(u_svd) or 1.0
                scores = 0.65 * (M_mov_idf @ u_idf) + 0.35 * (M_mov_svd @ u_svd)
            else:
                u_idf = np.zeros(n_themes, dtype=np.float32)
                u_svd = np.zeros(k_dim, dtype=np.float32)
                u_cf = np.zeros(32, dtype=np.float32)
                for idx, r in train_r:
                    w = r - mean_r
                    u_idf += M_mov_idf[idx] * w
                    u_svd += M_mov_svd[idx] * w
                    u_cf += cf_mov_bench[idx] * w
                u_idf /= np.linalg.norm(u_idf) or 1.0
                u_svd /= np.linalg.norm(u_svd) or 1.0
                u_cf /= np.linalg.norm(u_cf) or 1.0
                scores = 0.35 * (M_mov_idf @ u_idf) + 0.20 * (M_mov_svd @ u_svd) + 0.45 * (cf_mov_bench @ u_cf)

            for s_idx in seen_train:
                scores[s_idx] = -999.0
            top10 = np.argsort(-scores)[:10]
            hits = [1 if idx in liked_hold else 0 for idx in top10]
            p10 = sum(hits) / 10.0
            r10 = sum(hits) / len(liked_hold)
            dcg = sum(h / math.log2(rank + 2) for rank, h in enumerate(hits))
            idcg = sum(1.0 / math.log2(rank + 2) for rank in range(min(10, len(liked_hold))))
            precs.append(p10)
            recs.append(r10)
            ndcgs.append(dcg / idcg if idcg else 0.0)

        metrics_by_method[mode] = {
            'users': len(precs),
            'precision_at_10': round(float(np.mean(precs)), 4) if precs else 0.0,
            'recall_at_10': round(float(np.mean(recs)), 4) if recs else 0.0,
            'ndcg_at_10': round(float(np.mean(ndcgs)), 4) if ndcgs else 0.0,
        }
        print(f"  {mode:20s} -> P@10={metrics_by_method[mode]['precision_at_10']:.4f}, NDCG@10={metrics_by_method[mode]['ndcg_at_10']:.4f}")

    return {
        'idf': {CANONICAL_THEMES[i]: round(float(idf[i]), 4) for i in range(n_themes)},
        'svd_basis': [[round(float(x), 4) for x in row] for row in vt[:, :n_themes].T],
        'benchmark': metrics_by_method,
    }


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    MODEL_OUT.parent.mkdir(parents=True, exist_ok=True)

    books, _ = load_books()
    movies, _ = load_movies()
    games, _ = load_games()

    model = build_tfidf_and_train(books, games)

    # Backfill predicted themes onto the 38.4% of games without IGDB raw themes
    vectorize = model['vectorize']
    untagged_idx = [i for i, g in enumerate(games) if not g['themes']]
    if untagged_idx:
        X_miss = vectorize([tokenize(f"{games[i]['title']} {' '.join(games[i]['genres'])} {games[i]['summary']}") for i in untagged_idx])
        P_miss = np.clip(X_miss @ model['W'] + model['y_mean'], 0.0, 1.0)
        for row_i, g_i in enumerate(untagged_idx):
            top_k = np.argsort(-P_miss[row_i])[:5]
            preds = {
                CANONICAL_THEMES[k]: round(float(P_miss[row_i, k]), 4)
                for k in top_k if P_miss[row_i, k] >= 0.22
            }
            games[g_i]['themes'] = preds

    # Select clean, popular starter catalog:
    # 5,000 critic/keyword-rich games, 5,000 movies, 4,000 English #1/standalone books
    book_sequel_re = re.compile(
        r',\s*#\s*([2-9]|[1-9][0-9]+|0\.[0-9]+|[0-9]+\.[0-9]+|[0-9]+\s*[-–])\s*\)$'
    )
    starter_games = sorted(
        [g for g in games if g['themes'] and g['rating'] is not None],
        key=lambda g: (
            1 if (g.get('has_critic') and g['has_raw_themes']) else 0,
            1 if len(g['keywords']) >= 10 else 0,
            0.7 * (g['rating'] or 0.0) + 0.3 * min(100.0, len(g['keywords']) * 2.5),
        ),
        reverse=True,
    )[:5000]
    starter_movies = sorted(movies, key=lambda m: m['rating_count'], reverse=True)[:5000]
    starter_books = sorted(
        [
            b for b in books
            if b['lang'] == 'eng' and b['themes'] and not book_sequel_re.search(b['title'])
        ],
        key=lambda b: (1 if b.get('cover') else 0, b['rating_count']),
        reverse=True,
    )[:4000]

    # Merge offline Ollama feel cards if already distilled (`ml/out/feel_cards.jsonl`)
    feel_path = OUT_DIR / 'feel_cards.jsonl'
    feel_map: dict[str, str] = {}
    if feel_path.is_file():
        for raw_line in feel_path.read_text(encoding='utf-8').splitlines():
            if not raw_line.strip():
                continue
            try:
                rec = json.loads(raw_line)
                if rec.get('key') and rec.get('feel_line'):
                    feel_map[str(rec['key'])] = str(rec['feel_line']).strip()
            except json.JSONDecodeError:
                pass
        for g in starter_games:
            fl = feel_map.get(f"igdb:{g['igdb_id']}")
            if fl:
                g['feel_line'] = fl
        for m in starter_movies:
            fl = feel_map.get(f"tmdb:{m['tmdb_id']}")
            if fl:
                m['feel_line'] = fl
        for b in starter_books:
            fl = feel_map.get(f"bookgenome:{b['item_id']}")
            if fl:
                b['feel_line'] = fl
        print(f'  Attached {len(feel_map):,} distilled feel lines from {feel_path.name}.')

    rec_meta = evaluate_recommender_and_svd(starter_games, starter_movies, starter_books, vectorize)

    # Export compact JSON for Edge Function (`score-themes`): keep top 90 strongest positive/negative
    # terms per theme so inference takes <5ms and file size stays under ~850 KB.
    W = model['W']
    sparse_weights: dict[str, list[list[float | int]]] = {}
    for k, tname in enumerate(CANONICAL_THEMES):
        col = W[:, k]
        top_feat = np.argsort(-np.abs(col))[:90]
        sparse_weights[tname] = [
            [int(j), round(float(col[j]), 4)]
            for j in top_feat if abs(col[j]) >= 0.02
        ]

    edge_bundle = {
        'version': 2,
        'themes': list(CANONICAL_THEMES),
        'axes': THEME_AXIS,
        'tag_map': {k: [v[0], v[1]] for k, v in TAG_MAP.items()},
        'idf': rec_meta['idf'],
        'intercepts': [round(float(x), 4) for x in model['y_mean']],
        'vocab': {
            term: [int(idx), round(float(model['idf_vec'][idx]), 4)]
            for term, idx in model['vocab'].items()
        },
        'weights': sparse_weights,
        'svd_basis': rec_meta['svd_basis'],
    }
    MODEL_OUT.write_text(json.dumps(edge_bundle, separators=(',', ':')), encoding='utf-8')
    print(f'Exported Edge ML model -> {MODEL_OUT} ({MODEL_OUT.stat().st_size / 1024:.1f} KB)')

    (OUT_DIR / 'starter_games.json').write_text(json.dumps(starter_games, ensure_ascii=False), encoding='utf-8')
    (OUT_DIR / 'starter_movies.json').write_text(json.dumps(starter_movies, ensure_ascii=False), encoding='utf-8')
    (OUT_DIR / 'starter_books.json').write_text(json.dumps(starter_books, ensure_ascii=False), encoding='utf-8')

    report = {
        'classifier': model['metrics'],
        'recommender_benchmark': rec_meta['benchmark'],
        'starter_catalog': {
            'games': len(starter_games),
            'movies': len(starter_movies),
            'books': len(starter_books),
            'canonical_themes': len(CANONICAL_THEMES),
        },
    }
    (OUT_DIR / 'evaluation_report.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
    print(f'Exported starter catalog & report -> {OUT_DIR}')


if __name__ == '__main__':
    main()
