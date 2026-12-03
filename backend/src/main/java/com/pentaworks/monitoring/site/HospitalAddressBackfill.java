package com.pentaworks.monitoring.site;

import java.util.concurrent.CompletableFuture;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name = "JUSO_BACKFILL_ENABLED", havingValue = "true")
public class HospitalAddressBackfill {
    private static final Logger log = LoggerFactory.getLogger(HospitalAddressBackfill.class);
    private final JdbcTemplate db;
    private final HospitalAddresses addresses;

    public HospitalAddressBackfill(JdbcTemplate db, HospitalAddresses addresses) {
        this.db = db;
        this.addresses = addresses;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void start() {
        if (!addresses.configured()) {
            log.warn("Hospital coordinate backfill skipped: address and coordinate API keys are required");
            return;
        }
        CompletableFuture.runAsync(this::backfill).exceptionally(error -> {
            log.error("Hospital coordinate backfill stopped", error);
            return null;
        });
    }

    private void backfill() {
        var rows = db.queryForList("""
            SELECT s.site site_id, COALESCE(NULLIF(TRIM(p.address),''),
                NULLIF(NULLIF(TRIM(JSON_UNQUOTE(JSON_EXTRACT(o.response_json,'$.site.address'))),''),'null')) AS candidate,
                p.address AS stored_address
            FROM site s
            LEFT JOIN site_profile p ON p.site_id=s.site
            LEFT JOIN workspace_office_snapshot o ON o.site_id=s.site
                AND EXISTS (SELECT 1 FROM company_site cs WHERE cs.site_id=s.site AND cs.company_id=o.company_id)
            WHERE (p.latitude IS NULL OR p.longitude IS NULL)
              AND EXISTS (SELECT 1 FROM company_site cs WHERE cs.site_id=s.site)
            ORDER BY s.site
            """);
        int updated = 0;
        int unmatched = 0;
        int missing = 0;
        for (var row : rows) {
            String siteId = (String) row.get("site_id");
            String original = (String) row.get("stored_address");
            String candidate = (String) row.get("candidate");
            if (candidate == null) {
                missing++;
                continue;
            }

            HospitalAddresses.Address found;
            try {
                found = addresses.lookup(candidate, null, true);
            } catch (HospitalAddresses.UnmatchedAddressException error) {
                log.warn("Hospital coordinate backfill could not resolve site {}", siteId);
                unmatched++;
                continue;
            }
            if (found.display().length() > 255) {
                unmatched++;
                continue;
            }

            db.update("""
                INSERT IGNORE INTO site_profile(site_id,address) SELECT site,? FROM site WHERE site=?
                """, candidate, siteId);
            updated += db.update("""
                UPDATE site_profile SET address=COALESCE(NULLIF(address,''),?),
                    base_address=?,address_detail=?,latitude=?,longitude=?
                WHERE site_id=? AND (latitude IS NULL OR longitude IS NULL)
                  AND (address <=> ? OR (? IS NULL AND address=?))
                """, candidate, found.base(), found.detail(), found.latitude(), found.longitude(),
                siteId, original, original, candidate);
        }
        log.info("Hospital coordinate backfill complete: {} updated, {} unmatched, {} no address",
            updated, unmatched, missing);
    }
}
