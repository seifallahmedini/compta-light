CREATE TABLE "tax_rates" (
	"code" text NOT NULL,
	"kind" text NOT NULL,
	"rate_bp" integer NOT NULL,
	"label" text NOT NULL,
	"base" text NOT NULL,
	"valid_from" date NOT NULL,
	"valid_to" date,
	CONSTRAINT "tax_rates_code_valid_from_pk" PRIMARY KEY("code","valid_from")
);
