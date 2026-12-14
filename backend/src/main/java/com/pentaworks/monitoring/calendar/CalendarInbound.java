package com.pentaworks.monitoring.calendar;

import com.fasterxml.jackson.databind.JsonNode;
import com.pentaworks.monitoring.auth.CurrentUserService.CurrentUser;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import java.util.function.Function;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;
import org.springframework.web.util.HtmlUtils;

import static com.pentaworks.monitoring.calendar.CalendarHistory.*;

/** Invoked with the connection locked. Sync tokens commit with local edits and their audit records. */
final class CalendarInbound {
    private final JdbcTemplate db;
    private final RestClient http;
    private final CurrentUser user;
    private final long connection;
    private final String calendar, access;
    private static final ZoneId SEOUL=ZoneId.of("Asia/Seoul");

    CalendarInbound(JdbcTemplate db, RestClient http, CurrentUser user, long connection, String calendar, String access) {
        this.db=db; this.http=http; this.user=user; this.connection=connection; this.calendar=calendar; this.access=access;
    }

    private record Batch(Map<String,JsonNode> events,String token,boolean baseline) {}
    private Batch fetch(String token) {
        Map<String,JsonNode> events=new LinkedHashMap<>();
        String page=null;
        while(true) {
            String url="https://www.googleapis.com/calendar/v3/calendars/{id}/events?showDeleted=true&maxResults=500";
            var args=new LinkedHashMap<String,String>();
            args.put("id",calendar);
            if(token!=null) { url+="&syncToken={token}"; args.put("token",token); }
            if(page!=null) { url+="&pageToken={page}"; args.put("page",page); }
            JsonNode response;
            try {
                response=http.get().uri(url,args).header("Authorization","Bearer "+access).retrieve().body(JsonNode.class);
            } catch(HttpClientErrorException e) {
                if(token!=null && e.getStatusCode().value()==410) return fetch(null);
                throw e;
            }
            if(response==null) throw new IllegalStateException("Empty calendar response");
            for(var event:response.path("items")) events.put(event.required("id").asText(),event);
            page=response.path("nextPageToken").asText(null);
            if(page==null) return new Batch(events,response.required("nextSyncToken").asText(),token==null);
        }
    }

    boolean pull(Map<String,Object> account, Map<String,Map<String,Object>> mappings,
                 Map<String,Map<String,Object>> entries, Map<String,Map<String,Object>> sources,
                 Map<String,LocalDate> lastDates, Function<Object,String> hash) {
        String token=(String)account.get("sync_token");
        Batch batch=fetch(token);
        boolean changed=false;
        for(var mapping:mappings.values()) {
            String key=(String)mapping.get("source_key");
            var remote=batch.events.remove(mapping.get("google_event_id"));
            if("REMOVED".equals(mapping.get("sync_status")) || (remote==null && !batch.baseline)) continue;
            boolean removed=remote==null || "cancelled".equals(remote.path("status").asText());
            String etag=removed?null:remote.required("etag").asText();
            if(!removed && etag.equals(mapping.get("google_etag"))) continue;
            // Enabling inbound sync establishes a cursor, not an edit. Preserve existing
            // Google-only fields and avoid rewriting every previously exported event.
            if(token==null && !removed) {
                db.update("UPDATE calendar_event_mapping SET google_etag=? WHERE connection_id=? AND source_key=?",etag,connection,key);
                continue;
            }
            var local=entries.get(key);
            // Trust only a server-side mapping and a currently visible, unchanged source.
            // Initial authorization never imports historical edits or deletions.
            if(local!=null && token!=null && remote!=null && hash.apply(local).equals(mapping.get("payload_hash"))) {
                try {
                    changed |= update(key,local,sources.get(key),lastDates.get(key),removed?null:remote);
                } catch(DateTimeException | IllegalArgumentException invalid) {
                    // Unsupported edits are repaired from the app on the outbound pass.
                }
            }
            if(removed) {
                db.update("UPDATE calendar_event_mapping SET sync_status='REMOVED',payload_hash=NULL,google_etag=NULL WHERE connection_id=? AND source_key=?",connection,key);
            } else {
                db.update("UPDATE calendar_event_mapping SET google_etag=?,sync_status='PENDING' WHERE connection_id=? AND source_key=?",etag,connection,key);
            }
        }
        if(token!=null) {
            Instant since=((Timestamp)account.get("inbound_since")).toInstant();
            for(var remote:batch.events.values()) {
                if(!eligible(remote) || remote.path("id").asText().length()>255 || remote.has("attendees") || remote.has("extendedProperties")
                    || !remote.path("organizer").path("self").asBoolean() || !remote.has("created")
                    || !Instant.parse(remote.get("created").asText()).isAfter(since)) continue;
                try { changed |= create(remote); }
                catch(DateTimeException | IllegalArgumentException invalid) { /* Unsupported standalone event. */ }
            }
        }
        db.update("UPDATE user_calendar_connection SET sync_token=? WHERE id=?",batch.token,connection);
        return changed;
    }

    private static boolean eligible(JsonNode e) {
        return "confirmed".equals(e.path("status").asText()) && "default".equals(e.path("eventType").asText("default"))
            && !e.has("recurrence") && !e.has("recurringEventId");
    }
    static LocalDateTime time(JsonNode field,boolean end) {
        if(field.has("date")) {
            LocalDateTime midnight=LocalDate.parse(field.get("date").asText()).atStartOfDay();
            return end?midnight.minusSeconds(1):midnight;
        }
        return OffsetDateTime.parse(field.path("dateTime").asText()).atZoneSameInstant(SEOUL).toLocalDateTime().withNano(0);
    }
    private static String body(JsonNode e) {
        String text=e.path("description").asText("").replace("\r\n","\n");
        int footer=text.lastIndexOf("\n\nMReyes에서 ");
        if(footer>=0 && (text.startsWith("\n\nMReyes에서 보기: ",footer)||text.startsWith("\n\nMReyes에서 일정 관리: ",footer)))
            text=text.substring(0,footer);
        return HtmlUtils.htmlUnescape(text.replaceAll("(?i)<br\\s*/?>","\n"));
    }
    private boolean create(JsonNode remote) {
        String title=remote.path("summary").asText("").strip(), body=body(remote);
        String etag=remote.required("etag").asText();
        var start=time(remote.path("start"),false);
        var end=time(remote.path("end"),true);
        if(title.isBlank() || title.length()>200 || body.length()>10000 || end.isBefore(start)) return false;
        db.update("INSERT INTO workspace_schedule(company_id,author_id,title,body,start_at,end_at,target_kind,personal_kind) VALUES(?,?,?,?,?,?,'GENERAL','etc')",
            user.companyId(),user.id(),title,body,start,end);
        String key="schedule:"+db.queryForObject("SELECT LAST_INSERT_ID()",Long.class);
        State after=lock(db,user,key);
        log(db,user,key,"GOOGLE","CREATE",after.removed(),after,null);
        db.update("INSERT INTO calendar_event_mapping(connection_id,source_key,google_event_id,google_etag) VALUES(?,?,?,?)",
            connection,key,remote.required("id").asText(),etag);
        return true;
    }

    private boolean update(String key,Map<String,Object> local,Map<String,Object> source,LocalDate last,JsonNode remote) {
        if(remote!=null && !eligible(remote)) return false;
        State before=lock(db,user,key);
        State next;
        if(key.startsWith("due:")) {
            if(!Objects.equals(before.start(),Objects.toString(source.get(column(key)),null))) return false;
            if(remote==null && before.start()==null) {
                // A calculated deadline has no override to remove. Keep the inspection intact.
                log(db,user,key,"GOOGLE","RECREATE",before,before,null);
                return false;
            }
            LocalDate date=remote==null?null:time(remote.path("start"),false).toLocalDate();
            if(date!=null && ((last!=null && !date.isAfter(last)) || date.toString().equals(((Map<?,?>)local.get("start")).get("date")))) return false;
            next=before.edited(before.title(),null,Objects.toString(date,null),null);
        } else {
            if(before.deleted() || before.revision()!=((Number)source.get("revision")).longValue()) return false;
            boolean record=key.startsWith("record:");
            if(record && !db.queryForList("SELECT 1 FROM workspace_asset_history WHERE record_id=? AND change_kind IN ('REGISTER','UPDATE') LIMIT 1",id(key)).isEmpty()) return false;
            if(remote==null) next=before.removed();
            else {
                String title=remote.path("summary").asText("").strip(), summary=local.get("summary").toString();
                if(title.equals(summary)) title=before.title();
                else {
                    String prefix=summary.endsWith(before.title())?summary.substring(0,summary.length()-before.title().length()):summary+" · ";
                    if(title.startsWith(prefix)) title=title.substring(prefix.length()).strip();
                }
                String content=remote.path("description").asText("").equals(local.get("description"))?before.body():body(remote);
                if(title.isBlank() || title.length()>200 || content.length()>(record?100000:10000) || (record && content.isBlank())) return false;
                var start=time(remote.path("start"),false);
                var end=time(remote.path("end"),true);
                if(end.isBefore(start)) return false;
                next=before.edited(title,content,record?start.toLocalDate().toString():Timestamp.valueOf(start).toString(),
                    record?null:Timestamp.valueOf(end).toString());
            }
        }
        if(before.equals(next)) return false;
        apply(db,user,key,before,next,null);
        return true;
    }
}
