ALTER TABLE user_calendar_connection
 ADD COLUMN inbound_since DATETIME(6) NULL,
 ADD COLUMN sync_token TEXT NULL;
ALTER TABLE calendar_event_mapping
 ADD COLUMN google_etag VARCHAR(255) NULL;

-- Independent of OAuth connections so disconnecting cannot erase recovery data.
CREATE TABLE calendar_change_history (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 company_id BIGINT NOT NULL,
 actor_id BIGINT NOT NULL,
 source_key VARCHAR(160) NOT NULL,
 origin VARCHAR(12) NOT NULL,
 operation VARCHAR(12) NOT NULL,
 before_json LONGTEXT NOT NULL,
 after_json LONGTEXT NOT NULL,
 restored_from BIGINT NULL,
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 INDEX ix_calendar_history (company_id,id),
 INDEX ix_calendar_resource (company_id,source_key,id)
);
