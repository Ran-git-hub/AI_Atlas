-- One topic per Signals item, used by the /news topic filter.
-- Nullable: rows the news pipeline has not classified yet show only under "All".
alter table public."AI_Atlas_News" add column if not exists category text;

alter table public."AI_Atlas_News"
  add constraint ai_atlas_news_category_check
  check (category is null or category in ('models', 'agents', 'research', 'enterprise', 'safety', 'work'));

comment on column public."AI_Atlas_News".category is
  'Signals topic: models | agents | research | enterprise | safety | work. Set by the news pipeline at curation; null = not yet classified.';
