revoke all on public.profiles, public.sources, public.memories,
  public.memory_evidence, public.recommendations,
  public.recommendation_influences, public.crossings,
  public.memory_events from anon, authenticated;

grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.sources, public.memories,
  public.memory_evidence to authenticated;
grant select, insert, delete on public.recommendations,
  public.recommendation_influences, public.crossings to authenticated;
grant select, insert on public.memory_events to authenticated;
