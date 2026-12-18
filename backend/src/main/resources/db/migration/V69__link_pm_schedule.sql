ALTER TABLE workspace_schedule
  ADD COLUMN pm_due DATE NULL,
  ADD INDEX idx_schedule_pm_due (company_id,site_id,pm_due,deleted_at);
