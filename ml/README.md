# RateAnything Cross-Media ML & Recommender Pipeline

Continuation of Bojan Kozina's Machine Learning seminar (`ML Seminarski` — Zadatak 1 & Zadatak 2), extending the IGDB EDA and content modeling directly into RateAnything's production cross-media recommender.

## Problems Solved from Seminar Findings

1. **Missing IGDB Theme Labels (38.4%) & Tag Fragmentation**
   - Zadatak 1 & 2 showed 38.4% of IGDB games have empty `themes` while almost every record carries a `summary` and structured genres/keywords, plus `game_dataset_cleaned.csv` had stringified comma splits inside `'4X (explore', 'expand', 'exploit', 'and exterminate)'`.
   - [`taxonomy.py`](./taxonomy.py) repairs the 4X parsing bug and unifies all three media ecosystems (**IGDB**, **MovieLens 25M Tag Genome**, **Book Genome**, **TMDB**, **Hardcover**) into **72 canonical cross-media themes** with continuous `[0, 1]` scores via noisy-OR normalization.

2. **TF-IDF + L2 Multi-Output Ridge Text Classifier (`train_pipeline.py`)**
   - Pure NumPy/SciPy implementation (`vocab = 7,500` unigrams/bigrams + conjugate-gradient multi-output Ridge solver, `alpha = 4.0`).
   - Trained on ~7,000 English Book Genome items + ~22,000 labeled IGDB games, predicting continuous theme scores directly from descriptions & keywords.
   - Held-out evaluation:
     - **Micro-F1:** `0.683`, **Macro-F1:** `0.424`
     - **Masked IGDB Summary Hit@5:** `0.975` (predicts >=1 true theme in top 5 from summary alone when IGDB themes are stripped)
   - Exported compact sparse weights (`312.3 KB`) into [`supabase/functions/_shared/theme-model.json`](../supabase/functions/_shared/theme-model.json) so Deno Edge Functions (`igdb-search`, `tmdb-search`, `hardcover-search`, `discover-pull`) score newly searched items live in milliseconds.

3. **64-Dim Joint Text+Tag LSA + 384-Dim `pgvector` Neural Embeddings (`gte-small`)**
   - Computes corpus-wide non-saturating theme IDF + a **64-dimensional Joint Text+Tag `TruncatedSVD` (LSA)** across **14,000 clean starter items** (5,000 critic/keyword-rich IGDB games, 5,000 MovieLens/TMDB movies, 4,000 `#1`/standalone Book Genome books).
   - Pairs the 64D LSA + 72-theme IDF vectors with **384-dimensional `thenlper/gte-small` neural Transformer embeddings** stored in Supabase `pgvector` (HNSW cosine index) via `Supabase.ai.Session('gte-small')`.
   - Hybrid scoring (`0.36` 384D neural plot semantics + `0.34` calibrated theme IDF cosine + `0.16` 64D Joint LSA + `0.14` gated Taste DNA - asymmetric tonal/audience divergence penalties - sequel filter) powers `recommendations_for` and `/discover`.

## Running Locally

```powershell
& 'C:\Users\bojan\Documents\ML Seminarski\.venv\Scripts\python.exe' ml\train_pipeline.py
python ml\upload_catalog.py
C:\Users\bojan\AppData\Local\Python\pythoncore-3.14-64\python.exe ml\backfill_embeddings.py
```

Intermediate starter dumps and optional chunked SQL files (`export_seed_sql.py`) are written to gitignored `ml/out/`.
