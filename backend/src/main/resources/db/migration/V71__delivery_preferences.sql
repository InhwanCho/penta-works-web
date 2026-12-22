-- Existing users receive one notification. Legacy repeat_minutes was never applied to company incidents.
CREATE TABLE user_alert_channel (
    user_id BIGINT UNSIGNED NOT NULL,
    channel VARCHAR(20) NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    daily_reminder BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (user_id, channel),
    FOREIGN KEY (user_id) REFERENCES app_user(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_alert_excluded_site (
    user_id BIGINT UNSIGNED NOT NULL,
    site_id VARCHAR(32) NOT NULL,
    PRIMARY KEY (user_id, site_id),
    FOREIGN KEY (user_id) REFERENCES app_user(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO user_alert_excluded_site (user_id,site_id)
SELECT user_id,site_id FROM user_dashboard_hidden_site;
