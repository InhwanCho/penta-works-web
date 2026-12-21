package com.pentaworks.monitoring.calendar;

import java.util.concurrent.ConcurrentHashMap;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

@RestController
public class CalendarWebhook {
    private final JdbcTemplate db;
    private final CalendarSyncDispatch dispatch;
    private record Seen(String channel, long number) {}
    private final ConcurrentHashMap<Long,Seen> latest = new ConcurrentHashMap<>();

    public CalendarWebhook(JdbcTemplate db, CalendarSyncDispatch dispatch) {
        this.db=db;
        this.dispatch=dispatch;
    }

    @PostMapping(CalendarWatch.PATH)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void receive(@RequestHeader HttpHeaders headers) {
        String channel=headers.getFirst("X-Goog-Channel-ID");
        String token=headers.getFirst("X-Goog-Channel-Token");
        String resource=headers.getFirst("X-Goog-Resource-ID");
        String state=headers.getFirst("X-Goog-Resource-State");
        if (channel==null || channel.length()!=36 || token==null || token.length()!=72 ||
            resource==null || resource.isBlank() || resource.length()>512) return;
        String digest=CalendarWatch.hash(token);
        if ("sync".equals(state)) {
            CalendarWatch.handshake(channel,digest);
            return;
        }
        if (!"exists".equals(state) && !"not_exists".equals(state)) return;
        long number;
        try { number=Long.parseLong(headers.getFirst("X-Goog-Message-Number")); }
        catch (NumberFormatException ignored) { return; }
        if (number<1) return;
        var ids=db.queryForList("""
            SELECT id FROM user_calendar_connection WHERE watch_channel=? AND watch_resource=?
            AND watch_token_hash=? AND watch_expiry_ms>? AND status='CONNECTED'
            AND provider='GOOGLE' AND inbound_since IS NOT NULL
            """,Long.class,channel,resource,digest,System.currentTimeMillis());
        // Every pull reads all changes since the cursor, including out-of-order notifications.
        for (long id:ids) latest.compute(id,(key,old)->{
            if (old!=null && old.channel().equals(channel) && old.number()>=number) return old;
            dispatch.notified(id);
            return new Seen(channel,number);
        });
    }
}
