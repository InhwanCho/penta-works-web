ALTER TABLE user_calendar_connection
 ADD COLUMN watch_channel CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
 ADD COLUMN watch_resource VARCHAR(512) CHARACTER SET ascii COLLATE ascii_bin NULL,
 ADD COLUMN watch_token_hash CHAR(64) NULL,
 ADD COLUMN watch_expiry_ms BIGINT NULL,
 ADD COLUMN watch_retry_ms BIGINT NULL,
 ADD UNIQUE KEY uq_calendar_watch(watch_channel);
