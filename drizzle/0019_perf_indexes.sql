CREATE INDEX "attendance_time_idx" ON "attendance_logs" USING btree ("punched_at");--> statement-breakpoint
CREATE INDEX "requests_ot_date_idx" ON "requests" USING btree ("type","ot_date");--> statement-breakpoint
CREATE INDEX "requests_leave_range_idx" ON "requests" USING btree ("type","start_date");