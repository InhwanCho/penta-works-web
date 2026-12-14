ALTER TABLE calendar_change_history
 ADD COLUMN trashed_at DATETIME(6) NULL,
 ADD COLUMN trashed_by BIGINT NULL,
 ADD INDEX ix_calendar_history_time(company_id,created_at,id);

-- Recover retained soft deletions that predate calendar history. Never invent a
-- deleting user, or treat an appointment converted to a work record as deleted.
INSERT INTO calendar_change_history(company_id,actor_id,source_key,origin,operation,before_json,after_json,created_at)
SELECT old.company_id,0,old.source_key,'LEGACY','DELETE',
       JSON_SET(old.snapshot,'$.deleted',0),JSON_SET(old.snapshot,'$.deleted',1),old.deleted_at
FROM (
 SELECT w.company_id,CONCAT('record:',w.id) source_key,w.deleted_at,
        JSON_OBJECT('site',w.site_id,'title',w.title,'body',w.body,'start',DATE_FORMAT(w.work_date,'%Y-%m-%d'),
                    'end',NULL,'revision',w.revision) snapshot
 FROM workspace_record w
 WHERE w.deleted_at IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM workspace_asset_history a WHERE a.record_id=w.id AND a.change_kind IN ('REGISTER','UPDATE'))
 UNION ALL
 SELECT s.company_id,CONCAT('schedule:',s.id),s.deleted_at,
        JSON_OBJECT('site',s.site_id,'title',s.title,'body',s.body,'start',DATE_FORMAT(s.start_at,'%Y-%m-%d %H:%i:%s.0'),
                    'end',DATE_FORMAT(s.end_at,'%Y-%m-%d %H:%i:%s.0'),'revision',s.revision)
 FROM workspace_schedule s
 WHERE s.deleted_at IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM workspace_record r WHERE r.company_id=s.company_id AND r.schedule_id=s.id)
) old
WHERE NOT EXISTS (SELECT 1 FROM calendar_change_history h WHERE h.company_id=old.company_id AND h.source_key=old.source_key);
