"""
Fast local backfill of 384-dim `thenlper/gte-small` semantic embeddings into
Supabase `public.media.embedding` (`pgvector`).

Matches the exact prompt format & normalization in `supabase/functions/_shared/ml.ts`
without hitting Supabase Edge Worker CPU/memory limits (546 WORKER_RESOURCE_LIMIT).

Usage:
  pip install onnxruntime tokenizers huggingface_hub numpy
  python ml/backfill_embeddings.py
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor, as_completed

from sb_client import SupabaseClient, connect_dev_client

try:
    import numpy as np
    import onnxruntime as ort
    import tokenizers
    from huggingface_hub import hf_hub_download
    from tokenizers import Tokenizer
except ImportError as exc:
    missing = getattr(exc, 'name', None) or str(exc)
    print(f'Missing dependency: {missing}')
    print('Install lightweight ONNX dependencies (no PyTorch needed) with:')
    print('  pip install onnxruntime tokenizers huggingface_hub numpy')
    sys.exit(1)

DEFAULT_BATCH_EMBED = 32
DEFAULT_BATCH_UPLOAD = 25
MAX_TOKENS = 512


def build_semantic_prompt(row: dict) -> str:
    """Exact mirror of `buildSemanticPrompt` in `supabase/functions/_shared/ml.ts`."""
    genres = [
        c['categories']['name']
        for c in (row.get('media_categories') or [])
        if c.get('categories') and c['categories'].get('name')
    ]
    themes_raw = [
        (float(t.get('accuracy') or 0.0), t['themes']['name'])
        for t in (row.get('media_themes') or [])
        if t.get('themes') and t['themes'].get('name') and float(t.get('accuracy') or 0.0) >= 0.50
    ]
    themes_raw.sort(key=lambda pair: pair[0], reverse=True)
    themes = [name for _, name in themes_raw]

    parts: list[str] = []
    title = row.get('name') or ''
    if title:
        mt = row.get('media_type')
        parts.append(f'{mt}: {title}' if mt else title)
    feel = row.get('feel_line')
    if feel:
        parts.append(f'Feel: {feel}')
    if genres:
        parts.append(f"Genres: {', '.join(genres[:6])}")
    if themes:
        parts.append(f"Themes: {', '.join(themes[:6])}")
    hint = row.get('semantic_hint')
    if hint:
        parts.append(f'Cues: {hint}')
    summary = row.get('summary')
    if summary:
        parts.append(f'Synopsis: {summary[:800]}')
    return '. '.join(parts).strip()[:1400]


def load_gte_small() -> tuple[object, ort.InferenceSession]:
    """Download & load `gte-small` ONNX + tokenizer cleanly (prefers Supabase's exact model)."""
    candidates = [
        ('Supabase/gte-small', 'onnx/model_quantized.onnx'),
        ('Supabase/gte-small', 'onnx/model.onnx'),
        ('Xenova/gte-small', 'onnx/model_quantized.onnx'),
        ('Xenova/gte-small', 'onnx/model.onnx'),
    ]
    for repo_id, onnx_file in candidates:
        try:
            print(f'Loading {repo_id} ({onnx_file})...')
            tok_path = hf_hub_download(repo_id=repo_id, filename='tokenizer.json')
            model_path = hf_hub_download(repo_id=repo_id, filename=onnx_file)
            tok = Tokenizer.from_file(tok_path)
            if hasattr(tok, 'enable_truncation'):
                tok.enable_truncation(max_length=MAX_TOKENS)
                tok.enable_padding(pad_id=0, pad_token='[PAD]')
            else:
                tok.truncation = tokenizers.Truncation(max_length=MAX_TOKENS)
                tok.padding = tokenizers.Padding(pad_id=0, pad_token='[PAD]')
                tok = tok.compile()
            sess_opts = ort.SessionOptions()
            sess_opts.intra_op_num_threads = max(1, (os.cpu_count() or 4) // 2)
            sess = ort.InferenceSession(model_path, sess_options=sess_opts, providers=['CPUExecutionProvider'])
            return tok, sess
        except Exception as exc:
            print(f'  skipping {repo_id}/{onnx_file}: {exc}')
    raise RuntimeError('Unable to download gte-small ONNX files from Hugging Face.')


def embed_batch(tok: object, sess: ort.InferenceSession, texts: list[str]) -> list[list[float]]:
    encs = tok.encode_batch(texts)
    input_ids = np.array([e.ids for e in encs], dtype=np.int64)
    attention_mask = np.array([e.attention_mask for e in encs], dtype=np.int64)
    type_ids = np.array([e.type_ids for e in encs], dtype=np.int64)

    expected = {inp.name for inp in sess.get_inputs()}
    feeds: dict[str, np.ndarray] = {}
    if 'input_ids' in expected:
        feeds['input_ids'] = input_ids
    if 'attention_mask' in expected:
        feeds['attention_mask'] = attention_mask
    if 'token_type_ids' in expected:
        feeds['token_type_ids'] = type_ids

    last_hidden = sess.run(None, feeds)[0]
    mask = attention_mask[..., None].astype(np.float32)
    pooled = (last_hidden * mask).sum(axis=1) / np.clip(mask.sum(axis=1), a_min=1e-9, a_max=None)
    norms = np.linalg.norm(pooled, axis=1, keepdims=True)
    normed = pooled / np.clip(norms, a_min=1e-12, a_max=None)
    rounded = np.round(normed, 4)
    return [[float(x) for x in row] for row in rounded]


def parse_pgvector(raw: object) -> np.ndarray | None:
    if isinstance(raw, list):
        return np.array(raw, dtype=np.float32)
    if isinstance(raw, str) and raw.startswith('[') and raw.endswith(']'):
        return np.fromstring(raw[1:-1], sep=',', dtype=np.float32)
    return None


def verify_alignment(sb: SupabaseClient, tok: object, sess: ort.InferenceSession) -> None:
    qs = urllib.parse.urlencode({
        'select': 'id,media_type,name,summary,semantic_hint,feel_line,embedding,media_categories(categories(name)),media_themes(accuracy,themes(name))',
        'embedding': 'not.is.null',
        'order': 'id.asc',
        'limit': '1',
    })
    rows = sb.request('GET', f'/rest/v1/media?{qs}')
    if not isinstance(rows, list) or not rows:
        return
    row = rows[0]
    remote = parse_pgvector(row.get('embedding'))
    if remote is None:
        return
    prompt = build_semantic_prompt(row)
    local = np.array(embed_batch(tok, sess, [prompt])[0], dtype=np.float32)
    cos = float(np.dot(local, remote) / (np.linalg.norm(local) * np.linalg.norm(remote) + 1e-12))
    print(f"Alignment check on #{row['id']} ({row['name']}): cosine = {cos:.4f}")


def upload_batch_adaptive(sb: SupabaseClient, items: list[dict]) -> None:
    """Save a batch of embeddings, halving automatically on Postgres statement timeouts."""
    try:
        sb.request('POST', '/rest/v1/rpc/dev_save_embeddings_batch', {'p_items': items})
    except RuntimeError as err:
        if ('57014' in str(err) or 'statement timeout' in str(err)) and len(items) > 1:
            mid = len(items) // 2
            upload_batch_adaptive(sb, items[:mid])
            upload_batch_adaptive(sb, items[mid:])
            return
        raise


def main() -> None:
    parser = argparse.ArgumentParser(description='Backfill 384D gte-small embeddings via local ONNX.')
    parser.add_argument('--reembed-all', action='store_true', help='Recompute embeddings for every row, not just NULLs.')
    parser.add_argument('--offset', type=int, default=0, help='Skip the first N ordered rows to resume an interrupted run.')
    parser.add_argument('--after-id', type=int, default=0, help='Resume from rows with id > N.')
    args = parser.parse_args()

    sb = connect_dev_client()

    tok, sess = load_gte_small()
    if not args.reembed_all:
        verify_alignment(sb, tok, sess)

    t0 = time.time()
    last_id = max(0, args.after_id)
    pending_offset = max(0, args.offset) if last_id == 0 else 0
    total_done = 0
    use_batch_rpc = True

    while True:
        query_params: dict[str, str] = {
            'select': 'id,media_type,name,summary,semantic_hint,feel_line,media_categories(categories(name)),media_themes(accuracy,themes(name))',
            'id': f'gt.{last_id}',
            'order': 'id.asc',
            'limit': '500',
        }
        if pending_offset > 0:
            query_params['offset'] = str(pending_offset)
            pending_offset = 0
        if not args.reembed_all:
            query_params['embedding'] = 'is.null'
        qs = urllib.parse.urlencode(query_params)
        rows = sb.request('GET', f'/rest/v1/media?{qs}')
        if not isinstance(rows, list) or not rows:
            break

        last_id = max(int(r['id']) for r in rows)
        prompts: list[tuple[int, str]] = []
        for r in rows:
            p = build_semantic_prompt(r)
            if len(p) >= 4:
                prompts.append((int(r['id']), p))

        encoded: list[dict] = []
        for i in range(0, len(prompts), DEFAULT_BATCH_EMBED):
            chunk = prompts[i:i + DEFAULT_BATCH_EMBED]
            vecs = embed_batch(tok, sess, [p for _, p in chunk])
            for (mid, _), vec in zip(chunk, vecs):
                encoded.append({'id': mid, 'embedding': vec})

        for j in range(0, len(encoded), DEFAULT_BATCH_UPLOAD):
            up = encoded[j:j + DEFAULT_BATCH_UPLOAD]
            if use_batch_rpc:
                try:
                    upload_batch_adaptive(sb, up)
                    total_done += len(up)
                    continue
                except RuntimeError as err:
                    if 'HTTP 404' in str(err) or 'PGRST202' in str(err):
                        print('dev_save_embeddings_batch RPC not found; falling back to save_media_ml...')
                        use_batch_rpc = False
                    else:
                        raise

            with ThreadPoolExecutor(max_workers=8) as pool:
                futs = [
                    pool.submit(
                        sb.request,
                        'POST',
                        '/rest/v1/rpc/save_media_ml',
                        {'p_media_id': item['id'], 'p_themes': {}, 'p_embedding': item['embedding']},
                    )
                    for item in up
                ]
                for fut in as_completed(futs):
                    fut.result()
                    total_done += 1

        elapsed = time.time() - t0
        rate = total_done / max(elapsed, 0.1)
        print(f'Embedded & uploaded {total_done} titles (last_id={last_id}, {elapsed:.1f}s, {rate:.1f}/s)...')

    try:
        status = sb.request('POST', '/rest/v1/rpc/dev_embedding_status', {})
    except RuntimeError as err:  # only a count; everything is already saved
        status = f'count not available ({err})'
    print(f'Done in {time.time() - t0:.1f}s! Status: {status}')


if __name__ == '__main__':
    main()
