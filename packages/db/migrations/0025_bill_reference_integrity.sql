-- Keep settlement derived from surviving evidence, including cascading source deletes.
CREATE FUNCTION public.bill_allocation_removed() RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF OLD.kind = 'payment' THEN
    UPDATE public.bill_occurrences SET settled = false WHERE user_id = OLD.user_id AND id = OLD.occurrence_id;
  END IF;
  RETURN OLD;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER bill_allocation_removed AFTER DELETE ON public.bill_allocations FOR EACH ROW EXECUTE FUNCTION public.bill_allocation_removed();
--> statement-breakpoint
-- Clear optional links on permanent deletion, preserving schedules and history.
-- The trigger runs with the caller's permissions and forced user-scoped RLS.
CREATE FUNCTION public.bill_reference_removed() RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_TABLE_NAME = 'accounts' THEN
    UPDATE public.bill_revisions SET config = jsonb_set(jsonb_set(config, '{source}',
      CASE WHEN config->'source'->>'kind' = 'account' AND config->'source'->>'id' = OLD.id THEN 'null'::jsonb ELSE COALESCE(config->'source', 'null'::jsonb) END), '{reserveAccountId}',
      CASE WHEN config->>'reserveAccountId' = OLD.id THEN 'null'::jsonb ELSE COALESCE(config->'reserveAccountId', 'null'::jsonb) END)
    WHERE user_id = OLD.user_id AND ((config->'source'->>'kind' = 'account' AND config->'source'->>'id' = OLD.id) OR config->>'reserveAccountId' = OLD.id);
  ELSIF TG_TABLE_NAME = 'credit_cards' THEN
    UPDATE public.bill_revisions SET config = jsonb_set(config, '{source}', 'null'::jsonb)
    WHERE user_id = OLD.user_id AND config->'source'->>'kind' = 'card' AND config->'source'->>'id' = OLD.id;
  ELSIF TG_TABLE_NAME = 'categories' THEN
    UPDATE public.bill_revisions SET config = jsonb_set(config, '{categoryId}', 'null'::jsonb)
    WHERE user_id = OLD.user_id AND config->>'categoryId' = OLD.id;
  ELSIF TG_TABLE_NAME = 'goals' THEN
    UPDATE public.bill_revisions SET config = jsonb_set(config, '{goalId}', 'null'::jsonb)
    WHERE user_id = OLD.user_id AND config->>'goalId' = OLD.id;
  END IF;
  RETURN OLD;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER bill_account_removed BEFORE DELETE ON public.accounts FOR EACH ROW EXECUTE FUNCTION public.bill_reference_removed();
--> statement-breakpoint
CREATE TRIGGER bill_card_removed BEFORE DELETE ON public.credit_cards FOR EACH ROW EXECUTE FUNCTION public.bill_reference_removed();
--> statement-breakpoint
CREATE TRIGGER bill_category_removed BEFORE DELETE ON public.categories FOR EACH ROW EXECUTE FUNCTION public.bill_reference_removed();
--> statement-breakpoint
CREATE TRIGGER bill_goal_removed BEFORE DELETE ON public.goals FOR EACH ROW EXECUTE FUNCTION public.bill_reference_removed();
