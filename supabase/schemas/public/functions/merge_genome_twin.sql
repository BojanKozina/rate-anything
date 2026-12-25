CREATE OR REPLACE FUNCTION public.merge_genome_twin (
  p_media_id bigint
)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  v_twin bigint;
begin
  select max(b.id) into v_twin
  from public.media h
  join public.media b
    on b.external_source = 'bookgenome'
   and b.media_type = 'book'
   and regexp_replace(lower(trim(b.name)), '\s*\([^)]*\)\s*$', '') = regexp_replace(lower(trim(h.name)), '\s*\([^)]*\)\s*$', '')
   and (
     b.release_date is null or h.release_date is null
     or abs(extract(year from b.release_date) - extract(year from h.release_date)) <= 2
     -- the imported year is often a reprint (Brave New World 1998 vs 1932)
     or (extract(year from h.release_date) < 2000 and b.release_date > h.release_date)
   )
   -- same title is not same book: they must share an author ("J. R. R." = "J.R.R.")
   and exists (
     select 1
     from public.media_credits hc
     join public.people hp on hp.id = hc.person_id
     join public.media_credits bc on bc.media_id = b.id and bc.role = 'author'
     join public.people bp on bp.id = bc.person_id
     where hc.media_id = h.id and hc.role = 'author'
       and regexp_replace(lower(hp.name), '[[:space:][:punct:]]', '', 'g') = regexp_replace(lower(bp.name), '[[:space:][:punct:]]', '', 'g')
   )
  where h.id = p_media_id and h.external_source = 'hardcover' and h.media_type = 'book'
  having count(*) = 1;  -- two candidates means an ambiguous title: merge nothing

  if v_twin is null then return false; end if;

  -- the import's ML data is richer than Hardcover's broad genre tags
  update public.media h
  set svd = coalesce(t.svd, h.svd),
      cf_vec = coalesce(t.cf_vec, h.cf_vec),
      embedding = coalesce(t.embedding, h.embedding),
      semantic_hint = coalesce(t.semantic_hint, h.semantic_hint),
      feel_line = coalesce(t.feel_line, h.feel_line),
      summary = coalesce(h.summary, t.summary),
      from_import = true
  from public.media t
  where h.id = p_media_id and t.id = v_twin;

  if exists (select 1 from public.media_themes where media_id = v_twin) then
    delete from public.media_themes where media_id = p_media_id;
    update public.media_themes set media_id = p_media_id where media_id = v_twin;
  end if;
  insert into public.media_categories (media_id, category_id)
  select p_media_id, category_id from public.media_categories where media_id = v_twin
  on conflict do nothing;

  -- people's rows move over unless they already have one on the kept row; the rest cascade away.
  -- A picked cover belongs to the old row, and keeping it would make the whole merge fail.
  update public.user_media x set media_id = p_media_id, cover_asset_id = null where media_id = v_twin
    and not exists (select 1 from public.user_media y where y.media_id = p_media_id and y.user_id = x.user_id);
  update public.reviews x set media_id = p_media_id where media_id = v_twin
    and not exists (select 1 from public.reviews y where y.media_id = p_media_id and y.user_id = x.user_id);
  update public.recommendation_feedback x set media_id = p_media_id where media_id = v_twin
    and not exists (select 1 from public.recommendation_feedback y where y.media_id = p_media_id and y.user_id = x.user_id);
  update public.recommendation_feedback set seed_id = p_media_id where seed_id = v_twin;
  update public.profile_favourites x set media_id = p_media_id where media_id = v_twin
    and not exists (select 1 from public.profile_favourites y where y.media_id = p_media_id and y.user_id = x.user_id and y.kind = x.kind);
  update public.shelf_items x set media_id = p_media_id where media_id = v_twin
    and not exists (select 1 from public.shelf_items y where y.media_id = p_media_id and y.shelf_id = x.shelf_id);

  delete from public.media where id = v_twin;
  return true;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."merge_genome_twin"(bigint) FROM PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."merge_genome_twin"(bigint) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."merge_genome_twin"(bigint) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."merge_genome_twin"(bigint) TO "service_role";
