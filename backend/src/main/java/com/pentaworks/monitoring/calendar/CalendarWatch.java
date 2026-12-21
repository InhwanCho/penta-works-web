package com.pentaworks.monitoring.calendar;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;

final class CalendarWatch {
    static final String PATH = "/api/v1/integrations/google-calendar/webhook";
    private static final org.slf4j.Logger log = LoggerFactory.getLogger(CalendarWatch.class);
    private static final Map<String,String> registering = new ConcurrentHashMap<>();

    static String hash(String token) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                .digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (java.security.NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }

    // Google may deliver the initial sync notification before watch returns.
    static void handshake(String channel, String digest) {
        if (digest.equals(registering.get(channel))) log.info("Calendar watch handshake received");
    }

    static void ensure(JdbcTemplate db, RestClient http, Map<String,Object> row, String base,
                       String calendar, String access) {
        long now = System.currentTimeMillis();
        if (!base.startsWith("https://") ||
            row.get("watch_expiry_ms") instanceof Number expiry && expiry.longValue() > now + 86400000L ||
            row.get("watch_retry_ms") instanceof Number retry && retry.longValue() > now) return;
        String channel = UUID.randomUUID().toString();
        String token = UUID.randomUUID().toString() + UUID.randomUUID();
        String digest = hash(token);
        registering.put(channel,digest);
        JsonNode result;
        try {
            result = http.post().uri("https://www.googleapis.com/calendar/v3/calendars/{id}/events/watch", calendar)
                .headers(h -> h.setBearerAuth(access))
                .body(Map.of("id", channel, "token", token, "type", "web_hook",
                    "address", base.replaceAll("/+$","") + PATH, "params", Map.of("ttl","604800")))
                .retrieve().body(JsonNode.class);
            if (result == null || !channel.equals(result.path("id").asText()) ||
                result.path("resourceId").asText("").isBlank() || result.path("resourceId").asText().length()>512 ||
                result.path("expiration").asLong() <= now) throw new IllegalStateException();
        } catch (RuntimeException ex) {
            log.warn("Calendar watch unavailable ({}), retaining scheduled sync",
                ex instanceof RestClientResponseException re ? re.getStatusCode().value() : ex.getClass().getSimpleName());
            db.update("UPDATE user_calendar_connection SET watch_retry_ms=? WHERE id=?",now+600000L,row.get("id"));
            return;
        } finally { registering.remove(channel); }
        db.update("""
            UPDATE user_calendar_connection SET watch_channel=?,watch_resource=?,watch_token_hash=?,
            watch_expiry_ms=?,watch_retry_ms=NULL WHERE id=?
            """,channel,result.path("resourceId").asText(),digest,result.path("expiration").asLong(),row.get("id"));
        log.info("Calendar watch registered");
    }
}
