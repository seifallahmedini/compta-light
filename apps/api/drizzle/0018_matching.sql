CREATE TABLE "lettering_lines" (
	"lettering_id" uuid NOT NULL,
	"tenant_id" uuid NOT NULL,
	"entry_line_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "letterings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bank_lines" ADD COLUMN "amount_tnd" numeric(18, 3);--> statement-breakpoint
ALTER TABLE "bank_lines" ADD COLUMN "rate" numeric(14, 6);--> statement-breakpoint
ALTER TABLE "lettering_lines" ADD CONSTRAINT "lettering_lines_lettering_id_letterings_id_fk" FOREIGN KEY ("lettering_id") REFERENCES "public"."letterings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lettering_lines" ADD CONSTRAINT "lettering_lines_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lettering_lines" ADD CONSTRAINT "lettering_lines_entry_line_id_entry_lines_id_fk" FOREIGN KEY ("entry_line_id") REFERENCES "public"."entry_lines"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "letterings" ADD CONSTRAINT "letterings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "letterings" ADD CONSTRAINT "letterings_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "lettering_lines_line" ON "lettering_lines" USING btree ("entry_line_id");