ALTER TABLE "reference_rates" DROP CONSTRAINT "reference_rates_rate_bps_ck";--> statement-breakpoint
ALTER TABLE "reference_rates" DROP CONSTRAINT "reference_rates_kind_ck";--> statement-breakpoint
ALTER TABLE "reference_rates" ADD CONSTRAINT "reference_rates_rate_bps_ck" CHECK (rate_bps >= 0 or kind = 'cpi_annual');--> statement-breakpoint
ALTER TABLE "reference_rates" ADD CONSTRAINT "reference_rates_kind_ck" CHECK (kind in ('boe_base', 'cpi_annual', 'benchmark_easy_access', 'benchmark_notice', 'benchmark_cash_isa', 'benchmark_fixed_1y'));