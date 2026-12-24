package com.pentaworks.monitoring.calendar;

import com.pentaworks.monitoring.common.HospitalSearch;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pentaworks.monitoring.auth.CurrentUserService;
import com.pentaworks.monitoring.auth.CurrentUserService.CurrentUser;
import com.pentaworks.monitoring.common.*;
import java.util.*;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

/** Only calendar-editable fields are replayed. Attachments and service details stay on the original row. */
@RestController
@RequestMapping("/api/v1/integrations/google-calendar/history")
public class CalendarHistory {
    private final JdbcTemplate db;
    private final CurrentUserService users;
    private final ApplicationEventPublisher changes;
    private static final ObjectMapper JSON = new ObjectMapper();
    static final List<String> KINDS = List.of("pm","acr_full","acr_doc");

    public CalendarHistory(JdbcTemplate db, CurrentUserService users, ApplicationEventPublisher changes) {
        this.db=db; this.users=users; this.changes=changes;
    }

    public record State(String site, String title, String body, String start, String end, boolean deleted, long revision) {
        State removed() { return new State(site,title,body,start,end,true,revision); }
        State edited(String name,String content,String from,String to) {
            return new State(site,name,content,from,to,false,revision);
        }
        String encode() {
            try { return JSON.writeValueAsString(this); }
            catch(JsonProcessingException e) { throw new IllegalStateException(e); }
        }
        static State read(Object source) {
            try { return JSON.readValue(source.toString(),State.class); }
            catch(JsonProcessingException e) { throw new IllegalStateException(e); }
        }
    }

    static String column(String key) {
        String kind=key.substring(key.lastIndexOf(':')+1);
        if(!KINDS.contains(kind)) throw new IllegalArgumentException();
        return kind+"_override";
    }
    static String site(String key) { return key.substring(4,key.lastIndexOf(':')); }
    static long id(String key) { return Long.parseLong(key.substring(key.indexOf(':')+1)); }
    static String table(String key) {
        if(key.startsWith("record:")) return "workspace_record";
        if(key.startsWith("schedule:")) return "workspace_schedule";
        throw new IllegalArgumentException();
    }

    public static State lock(JdbcTemplate db, CurrentUser u, String key) {
        return state(db,u,key,true);
    }
    private static State state(JdbcTemplate db,CurrentUser u,String key,boolean lock) {
        String suffix=lock?" FOR UPDATE":"";
        if(key.startsWith("due:")) {
            String sid=site(key);
            var rows=db.queryForList("SELECT "+column(key)+" d FROM workspace_hospital_plan WHERE company_id=? AND site_id=?"+suffix,u.companyId(),sid);
            return new State(sid,key,null,rows.isEmpty()?null:Objects.toString(rows.get(0).get("d"),null),null,false,0);
        }
        String dates=key.startsWith("record:")?"work_date d,NULL e":"start_at d,end_at e";
        var rows=db.queryForList("SELECT site_id,title,body,"+dates+",deleted_at,revision FROM "+table(key)+" WHERE company_id=? AND id=?"+suffix,u.companyId(),id(key));
        if(rows.isEmpty()) throw new NotFoundException("원본을 찾을 수 없습니다.");
        var r=rows.get(0);
        return new State((String)r.get("site_id"),(String)r.get("title"),(String)r.get("body"),
            r.get("d").toString(),Objects.toString(r.get("e"),null),r.get("deleted_at")!=null,((Number)r.get("revision")).longValue());
    }

    public static void logWeb(JdbcTemplate db,CurrentUser u,String key,State before) {
        State after=lock(db,u,key);
        if(!Objects.equals(before.site(),after.site())) return;
        if(before.deleted()==after.deleted() && Objects.equals(before.title(),after.title())
            && Objects.equals(before.body(),after.body()) && Objects.equals(before.start(),after.start())
            && Objects.equals(before.end(),after.end())) return;
        log(db,u,key,"WEB",after.deleted()?"DELETE":"UPDATE",before,after,null);
    }
    static void log(JdbcTemplate db,CurrentUser u,String key,String origin,String action,State before,State after,Long restored) {
        db.update("INSERT INTO calendar_change_history(company_id,actor_id,source_key,origin,operation,before_json,after_json,restored_from) VALUES(?,?,?,?,?,?,?,?)",
            u.companyId(),u.id(),key,origin,action,before.encode(),after.encode(),restored);
    }
    static void apply(JdbcTemplate db,CurrentUser u,String key,State before,State next,Long restored) {
        if(key.startsWith("due:")) {
            String col=column(key);
            db.update("INSERT INTO workspace_hospital_plan(company_id,site_id,"+col+") VALUES(?,?,?) ON DUPLICATE KEY UPDATE "+col+"=VALUES("+col+")",
                u.companyId(),site(key),next.start());
        } else {
            String sql="UPDATE "+table(key)+" SET revision=revision+1,deleted_at=IF(?,NOW(6),NULL),title=?,body=?,";
            String where=" WHERE company_id=? AND id=?";
            if(key.startsWith("record:"))
                db.update(sql+"work_date=?"+where,next.deleted(),next.title(),next.body(),next.start(),u.companyId(),id(key));
            else db.update(sql+"start_at=?,end_at=?"+where,next.deleted(),next.title(),next.body(),next.start(),next.end(),u.companyId(),id(key));
        }
        log(db,u,key,restored==null?"GOOGLE":"RESTORE",restored!=null?"RESTORE":next.deleted()||next.start()==null?"DELETE":"UPDATE",
            before,lock(db,u,key),restored);
    }

    private CurrentUser admin(Authentication auth) {
        var u=users.require(auth);
        if(!u.isSuperAdmin()) throw new ForbiddenException("최고관리자만 변경 이력을 조회하고 복구할 수 있습니다.");
        return u;
    }
    private static final String FROM = """
        FROM calendar_change_history h LEFT JOIN app_user a ON a.id=h.actor_id AND a.company_id=h.company_id
        LEFT JOIN workspace_hospital hospital ON hospital.company_id=h.company_id
          AND hospital.site_id=JSON_UNQUOTE(JSON_EXTRACT(h.after_json,'$.site'))
        WHERE h.company_id=?
        """;
    private static final String FIELDS = """
        SELECT h.id,h.source_key sourceKey,h.origin,h.operation,h.created_at createdAt,a.name actor,
          h.before_json,h.after_json,h.restored_from restoredFrom,hospital.name hospitalName,h.trashed_at trashedAt
        """;

    // Keep the previous cursor contract for already open settings pages.
    @GetMapping
    public List<Map<String,Object>> history(Authentication auth,@RequestParam(defaultValue="0") long before) {
        var u=admin(auth);
        var rows=db.queryForList(FIELDS+FROM+" AND h.trashed_at IS NULL AND (?=0 OR h.id<?) ORDER BY h.id DESC LIMIT 20",
            u.companyId(),before,before);
        rows.forEach(row->decode(row));
        return rows;
    }
    private static void decode(Map<String,Object> row) {
        row.put("previous",State.read(row.remove("before_json")));
        row.put("current",State.read(row.remove("after_json")));
    }

    @GetMapping("/search")
    @Transactional(readOnly=true)
    public Map<String,Object> search(Authentication auth,
        @RequestParam(defaultValue="") String q,@RequestParam(defaultValue="") String kind,
        @RequestParam(defaultValue="") String action,@RequestParam(defaultValue="") String origin,
        @RequestParam(required=false) java.time.LocalDate from,@RequestParam(required=false) java.time.LocalDate to,
        @RequestParam(defaultValue="false") boolean trash,@RequestParam(defaultValue="1") int page) {
        var u=admin(auth);
        if(q.length()>200 || page<1 || (from!=null && to!=null && from.isAfter(to))
            || !Set.of("","schedule","record","due").contains(kind)
            || !Set.of("","DELETE","CREATE","UPDATE","RESTORE","RECREATE").contains(action)
            || !Set.of("","WEB","GOOGLE","RESTORE","LEGACY").contains(origin))
            throw new BadRequestException("검색 조건과 날짜를 확인해주세요.");
        String where=FROM+(trash?" AND h.trashed_at IS NOT NULL":" AND h.trashed_at IS NULL");
        var args=new ArrayList<Object>();
        args.add(u.companyId());
        if(!kind.isEmpty()){where+=" AND h.source_key LIKE ?";args.add(kind+":%");}
        if("DELETE".equals(action)) {
            where+=" AND (h.operation='DELETE' OR JSON_UNQUOTE(JSON_EXTRACT(h.after_json,'$.deleted')) IN ('true','1'))";
        } else if(!action.isEmpty()){where+=" AND h.operation=?";args.add(action);}
        if(!origin.isEmpty()){where+=" AND h.origin=?";args.add(origin);}
        if(from!=null){where+=" AND h.created_at>=?";args.add(from);}
        if(to!=null){where+=" AND h.created_at<DATE_ADD(?,INTERVAL 1 DAY)";args.add(to);}
        if(!q.isBlank()) {
            where+="""
                 AND (LOCATE(LOWER(?),LOWER(CONCAT_WS(' ',h.source_key,hospital.name,a.name,
                    DATE_FORMAT(h.created_at,'%Y-%m-%d'),
                    JSON_UNQUOTE(JSON_EXTRACT(h.before_json,'$.title')),JSON_UNQUOTE(JSON_EXTRACT(h.after_json,'$.title')),
                    JSON_UNQUOTE(JSON_EXTRACT(h.before_json,'$.body')),JSON_UNQUOTE(JSON_EXTRACT(h.after_json,'$.body')),
                    JSON_UNQUOTE(JSON_EXTRACT(h.before_json,'$.start')),JSON_UNQUOTE(JSON_EXTRACT(h.after_json,'$.start')),
                    JSON_UNQUOTE(JSON_EXTRACT(h.after_json,'$.site')),
                    CASE SUBSTRING_INDEX(h.source_key,':',-1) WHEN 'pm' THEN 'PM' WHEN 'acr_full' THEN 'ACR 정밀'
                       WHEN 'acr_doc' THEN 'ACR 서류' ELSE '' END)))>0
                """;
            args.add(q.strip());
            where+=HospitalSearch.CALENDAR.orInitials(q,args)+")";
        }
        long total=db.queryForObject("SELECT COUNT(*) "+where,Long.class,args.toArray());
        args.add(20L*(page-1));
        var rows=db.queryForList(FIELDS+where+" ORDER BY h.created_at DESC,h.id DESC LIMIT 20 OFFSET ?",args.toArray());
        var states=new HashMap<String,State>();
        for(var row:rows) {
            decode(row);
            String key=row.get("sourceKey").toString();
            State previous=(State)row.get("previous"), current=(State)row.get("current");
            boolean available=false;
            if(!trash && !previous.equals(current)) {
                try {
                    available=current.equals(states.computeIfAbsent(key,k->state(db,u,k,false)));
                } catch(NotFoundException ignored) { /* Keep the audit trail visible. */ }
            }
            row.put("available",available);
        }
        return Map.of("items",rows,"total",total);
    }

    public record Trash(boolean trashed) {}
    @PostMapping("/{changeId}/trash")
    @Transactional
    public Map<String,Boolean> trash(Authentication auth,@PathVariable long changeId,@RequestBody Trash input) {
        var u=admin(auth);
        int count=db.update("""
            UPDATE calendar_change_history SET trashed_at=IF(?,NOW(6),NULL),trashed_by=IF(?,?,NULL)
            WHERE company_id=? AND id=? AND (trashed_at IS NULL)=?
            """,input.trashed(),input.trashed(),u.id(),u.companyId(),changeId,input.trashed());
        if(count!=1) throw new NotFoundException("해당 이력을 찾을 수 없습니다. 목록을 새로고침해주세요.");
        return Map.of("trashed",input.trashed());
    }

    public record Edit(String title,String body,String start,String end) {}
    @PostMapping("/{changeId}/restore-edited")
    @Transactional
    public Map<String,Boolean> restoreEdited(Authentication auth,@PathVariable long changeId,@RequestBody Edit edit) {
        return replay(auth,changeId,edit);
    }

    private static State edited(String key,State previous,Edit edit) {
        boolean record=key.startsWith("record:");
        if(previous.deleted() || key.startsWith("due:") || edit.title()==null || edit.title().isBlank()
            || edit.title().length()>200 || edit.body()==null || edit.body().length()>(record?100000:10000)
            || (record && edit.body().isBlank()) || edit.start()==null)
            throw new BadRequestException("복구할 제목과 내용을 확인해주세요.");
        try {
            if(record) return previous.edited(edit.title().strip(),edit.body(),java.time.LocalDate.parse(edit.start()).toString(),null);
            if(edit.end()==null) throw new BadRequestException("종료 시간을 확인해주세요.");
            var start=java.time.LocalDateTime.parse(edit.start());
            var end=java.time.LocalDateTime.parse(edit.end());
            if(end.isBefore(start)) throw new BadRequestException("종료 시간이 시작 시간보다 빠릅니다.");
            return previous.edited(edit.title().strip(),edit.body(),java.sql.Timestamp.valueOf(start).toString(),java.sql.Timestamp.valueOf(end).toString());
        } catch(java.time.DateTimeException e) {throw new BadRequestException("복구할 날짜를 확인해주세요.");}
    }

    @PostMapping("/{changeId}/restore")
    @Transactional
    public Map<String,Boolean> restore(Authentication auth,@PathVariable long changeId) {
        return replay(auth,changeId,null);
    }
    private Map<String,Boolean> replay(Authentication auth,long changeId,Edit edit) {
        var u=admin(auth);
        var rows=db.queryForList("SELECT * FROM calendar_change_history WHERE company_id=? AND id=? AND trashed_at IS NULL FOR UPDATE",u.companyId(),changeId);
        if(rows.isEmpty()) throw new NotFoundException("변경 이력을 찾을 수 없습니다.");
        var row=rows.get(0);
        String key=row.get("source_key").toString();
        State previous=State.read(row.get("before_json")), expected=State.read(row.get("after_json"));
        State current=lock(db,u,key);
        if(current.site()!=null) users.requireSiteAccess(u,current.site());
        if(previous.equals(expected) || !Objects.equals(previous.site(),current.site()) || !current.equals(expected))
            throw new ConflictException("이후 변경된 내용이 있습니다. 최신 이력을 확인해주세요.");
        State target=edit==null?previous:edited(key,previous,edit);
        apply(db,u,key,current,target,changeId);
        changes.publishEvent(new CalendarChanged(u.companyId()));
        return Map.of("restored",true);
    }
}
