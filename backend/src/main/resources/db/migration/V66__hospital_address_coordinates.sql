ALTER TABLE site_profile
    ADD COLUMN base_address VARCHAR(255) NULL,
    ADD COLUMN address_detail VARCHAR(255) NULL,
    ADD COLUMN latitude DECIMAL(9,7) NULL,
    ADD COLUMN longitude DECIMAL(10,7) NULL;
