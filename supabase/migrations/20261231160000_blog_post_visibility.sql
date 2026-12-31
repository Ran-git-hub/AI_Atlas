-- Blog visibility, set by a human in /admin/blog.
--
-- Existing articles stay visible, weekly reports are hidden, and every new post
-- starts hidden until it is switched on.
--
-- The immediate purge on write goes away: blog changes now wait in
-- cache_purge.pending for the scheduled cache_purge.flush(), as news does.
-- It is replaced first so the backfill below does not purge on its own.

DROP TRIGGER IF EXISTS trg_ai_atlas_blog_posts_revalidate ON public."AI_Atlas_Blog_Posts";
DROP FUNCTION IF EXISTS public.ai_atlas_blog_posts_revalidate();

CREATE TRIGGER cache_purge_mark
AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON public."AI_Atlas_Blog_Posts"
FOR EACH STATEMENT EXECUTE FUNCTION cache_purge.mark('blog');

ALTER TABLE public."AI_Atlas_Blog_Posts" ADD COLUMN is_visible boolean NOT NULL DEFAULT true;
UPDATE public."AI_Atlas_Blog_Posts" SET is_visible = false WHERE post_kind = 'weekly_report';
ALTER TABLE public."AI_Atlas_Blog_Posts" ALTER COLUMN is_visible SET DEFAULT false;

DROP POLICY "Public read AI_Atlas_Blog_Posts" ON public."AI_Atlas_Blog_Posts";
CREATE POLICY "Public read AI_Atlas_Blog_Posts"
  ON public."AI_Atlas_Blog_Posts"
  FOR SELECT
  TO anon, authenticated
  USING (is_visible);
