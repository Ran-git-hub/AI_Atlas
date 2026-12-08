-- Per (industry, country) counts of published use cases. The hub pages
-- (/industries/[industry], /countries/[country], /sectors/[sector]) read this
-- to resolve slugs, sibling counts and existence without loading the whole
-- catalogue. It counts exactly the rows the catalogue lists: status =
-- 'published'. An archived company does not remove its published cases from
-- the catalogue (only the company name is dropped), so no company filter here.

CREATE OR REPLACE FUNCTION public.atlas_published_taxonomy_counts()
RETURNS TABLE (industry text, country text, n bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.industry, u.country, count(*)::bigint AS n
  FROM public."AI_Atlas_Use_Cases" u
  WHERE u.status = 'published'
  GROUP BY u.industry, u.country
$$;

REVOKE ALL ON FUNCTION public.atlas_published_taxonomy_counts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.atlas_published_taxonomy_counts() TO service_role;
