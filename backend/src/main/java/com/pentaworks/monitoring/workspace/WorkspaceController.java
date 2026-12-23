package com.pentaworks.monitoring.workspace;

import com.pentaworks.monitoring.config.ApiPerformance;
import com.pentaworks.monitoring.auth.CurrentUserService;
import com.pentaworks.monitoring.auth.CurrentUserService.CurrentUser;
import com.pentaworks.monitoring.common.BadRequestException;
import com.pentaworks.monitoring.common.ConflictException;
import com.pentaworks.monitoring.common.ForbiddenException;
import com.pentaworks.monitoring.common.NotFoundException;
import com.pentaworks.monitoring.site.SiteService;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import com.pentaworks.monitoring.calendar.CalendarHistory;
import java.util.Map;
import java.util.Set;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.core.JsonProcessingException;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/workspace")
@ConditionalOnProperty(name="app.workspace.enabled",havingValue="true")
public class WorkspaceController {
    private final JdbcTemplate db;
    private final CurrentUserService users;
    private final org.springframework.context.ApplicationEventPublisher changes;
    public WorkspaceController(JdbcTemplate db, CurrentUserService users, org.springframework.context.ApplicationEventPublisher changes) {this.db=db;this.users=users;this.changes=changes;}
    private void changed(long companyId) { changes.publishEvent(new com.pentaworks.monitoring.calendar.CalendarChanged(companyId)); }
    public record WorkInput(String kind,String siteId,String serviceType,String title,String body,LocalDate workDate,String status,Map<String,Object> details,List<Long> photoIds,Long revision) {
        public WorkInput(String kind,String siteId,String serviceType,String title,String body,LocalDate workDate,String status) {this(kind,siteId,serviceType,title,body,workDate,status,null,null,null);}
    }
    private final ObjectMapper mapper=new ObjectMapper();
    private String detailsJson(WorkInput input) {
        try {String json=mapper.writeValueAsString(input.details()==null?Map.of():input.details());if(json.length()>250000)throw new BadRequestException("점검 항목의 내용이 너무 큽니다.");return json;}
        catch(JsonProcessingException e){throw new BadRequestException("작업 상세를 확인해주세요.");}
    }
    public record ScheduleInput(String siteId,String title,String body,LocalDateTime startAt,LocalDateTime endAt,String targetKind,String personalKind,String serviceType,Long revision,LocalDate pmDue,Boolean updatePmLink) {
        public ScheduleInput(String site,String title,String body,LocalDateTime start,LocalDateTime end,String target,String personal,String service,Long revision) {
            this(site,title,body,start,end,target,personal,service,revision,null,null);
        }
    }
    static final String RECORDS="""
        SELECT w.id,w.revision,w.author_id authorId,u.name authorName,w.site_id siteId,COALESCE(h.name,s.name) siteName,
               w.engineer_name engineerName,w.counts_as_pm countsAsPm,w.acr_kind acrKind,w.schedule_id scheduleId,w.source_id sourceId,
               (SELECT DATE_FORMAT(sc.start_at,'%Y-%m-%d') FROM workspace_schedule sc WHERE sc.id=w.schedule_id AND sc.company_id=w.company_id) scheduleDate,
               w.kind,w.service_type serviceType,w.title,w.body,DATE_FORMAT(w.work_date,'%Y-%m-%d') workDate,w.status,w.details_json detailsJson,w.updated_at updatedAt,
               EXISTS(SELECT 1 FROM workspace_asset_history h WHERE h.record_id=w.id AND h.change_kind IN ('REGISTER','UPDATE')) assetChange
        FROM workspace_record w JOIN app_user u ON u.id=w.author_id LEFT JOIN site s ON s.site=w.site_id LEFT JOIN workspace_hospital h ON h.company_id=w.company_id AND h.site_id=w.site_id
        WHERE w.company_id=? AND w.deleted_at IS NULL ORDER BY w.work_date DESC,w.id DESC
        """;
    @GetMapping("/hospitals")
    public List<Map<String,Object>> hospitals(Authentication auth) {
        var u=users.require(auth);var allowed=users.allowedSiteIds(u);
        var equipment=new java.util.HashMap<String,List<String>>();
        for(var asset:db.queryForList("SELECT site_id,model,name,metadata_json FROM workspace_asset WHERE company_id=? AND asset_type='MRI' AND status='ACTIVE' ORDER BY id",u.companyId())) {
            String sid=asset.get("site_id").toString();if(!allowed.contains(sid))continue;
            var labels=new java.util.ArrayList<String>();
            String model=java.util.Objects.toString(asset.get("model"),"").trim();
            if(!model.isEmpty())labels.add(model);else labels.add(asset.get("name").toString());
            try {
                var meta=mapper.readTree(java.util.Objects.toString(asset.get("metadata_json"),"{}"));
                String vendor=meta.path("manufacturer").asText("").trim();
                if(!vendor.isEmpty()&&!model.toLowerCase(java.util.Locale.ROOT).contains(vendor.toLowerCase(java.util.Locale.ROOT)))labels.add(0,vendor);
                String tesla=meta.path("magneticFieldTesla").asText("").trim();
                if(!tesla.isEmpty()&&!model.toLowerCase(java.util.Locale.ROOT).contains(tesla.toLowerCase(java.util.Locale.ROOT)+"t"))labels.add(tesla+"T");
            }catch(JsonProcessingException ignored) { /* Existing model/serial fields remain available. */ }
            equipment.computeIfAbsent(sid,k->new java.util.ArrayList<>()).add(String.join(" · ",labels));
        }
        var snapshots=new java.util.HashMap<String,Map<String,Object>>();
        for(var row:db.queryForList("SELECT site_id,JSON_UNQUOTE(JSON_EXTRACT(response_json,'$.site.address')) address,JSON_EXTRACT(response_json,'$.equipment') equipment FROM workspace_office_snapshot WHERE company_id=?",u.companyId())) {
            String sid=row.get("site_id").toString();if(allowed.contains(sid))snapshots.put(sid,row);
        }
        var result=new java.util.ArrayList<Map<String,Object>>();
        for(var site:db.queryForList("SELECT s.site siteId,CASE WHEN cs.is_dashboard_visible=TRUE AND NOT EXISTS (SELECT 1 FROM user_dashboard_hidden_site hidden WHERE hidden.user_id=? AND hidden.site_id=s.site) THEN 1 ELSE 0 END monitoringVisible,COALESCE(h.name,s.name) name,p.address,p.latitude,p.longitude,h.id hospitalId,COALESCE(h.monitoring_site_id,IF(h.id IS NULL,s.site,NULL)) monitoringSiteId FROM site s JOIN company_site cs ON cs.site_id=s.site LEFT JOIN site_profile p ON p.site_id=s.site LEFT JOIN workspace_hospital h ON h.company_id=cs.company_id AND h.site_id=s.site WHERE cs.company_id=? AND NOT EXISTS(SELECT 1 FROM workspace_hospital connected WHERE connected.company_id=cs.company_id AND connected.monitoring_site_id=s.site AND connected.site_id<>s.site) ORDER BY s.name,s.site",u.id(),u.companyId())) {
            String sid=site.get("siteId").toString();if(!allowed.contains(sid))continue;
            var snapshot=snapshots.get(sid);
            String address=java.util.Objects.toString(site.get("address"),"").trim();
            if(address.isEmpty()&&snapshot!=null)address=java.util.Objects.toString(snapshot.get("address"),"").trim();
            if("null".equals(address))address="";
            List<String> models=equipment.get(sid);
            if(models==null&&snapshot!=null) {
                models=new java.util.ArrayList<>();
                try { for(var item:mapper.readTree(java.util.Objects.toString(snapshot.get("equipment"),"[]"))) {
                    String model=item.path("model").asText("");if(!model.isBlank())models.add(model);
                }}catch(JsonProcessingException ignored) { /* Unmigrated metadata can be absent. */ }
            }
            var row=new java.util.LinkedHashMap<String,Object>();row.put("siteDb",sid);row.put("name",site.get("name"));row.put("address",address);row.put("latitude",site.get("latitude"));row.put("longitude",site.get("longitude"));row.put("hospitalId",site.get("hospitalId"));row.put("monitoringVisible",((Number)site.get("monitoringVisible")).intValue()==1);row.put("monitoringConnected",site.get("monitoringSiteId")!=null);row.put("equipment",models==null?List.of():models);result.add(row);
        }
        return result;
    }
    public List<Map<String,Object>> records(Authentication auth){return records(null,null,null,auth);}
    static final String SUMMARY = """
        SELECT w.id,w.author_id authorId,u.name authorName,w.site_id siteId,COALESCE(h.name,s.name) siteName,
               w.engineer_name engineerName,w.kind,w.service_type serviceType,w.title,
               DATE_FORMAT(w.work_date,'%Y-%m-%d') workDate,w.status
        """;
    static final String RECORD_FROM = RECORDS.substring(RECORDS.indexOf("FROM workspace_record"));
    @GetMapping("/records/calendar")
    public List<Map<String,Object>> calendarRecords(
            @RequestParam @org.springframework.format.annotation.DateTimeFormat(iso=org.springframework.format.annotation.DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam @org.springframework.format.annotation.DateTimeFormat(iso=org.springframework.format.annotation.DateTimeFormat.ISO.DATE) LocalDate to, Authentication auth) {
        var user=users.require(auth);
        if(from.isAfter(to)||to.isAfter(from.plusDays(100)))throw new BadRequestException("조회 기간을 확인해주세요.");
        var sites=users.allowedSiteIds(user);
        var args=new java.util.ArrayList<Object>();
        args.add(user.companyId()); args.add(from); args.add(to); args.addAll(sites);
        String scope=sites.isEmpty()?"":" OR w.site_id IN ("+String.join(",",java.util.Collections.nCopies(sites.size(),"?"))+")";
        String sql=SUMMARY+"""
            ,w.counts_as_pm countsAsPm,COALESCE(w.acr_kind,NULLIF(JSON_UNQUOTE(JSON_EXTRACT(w.details_json,'$.acrKind')),'null')) acrKind,
             EXISTS(SELECT 1 FROM workspace_asset_history a WHERE a.record_id=w.id AND a.change_kind IN ('REGISTER','UPDATE')) assetChange
            """+RECORD_FROM.replace("ORDER BY w.work_date","AND w.work_date BETWEEN ? AND ? AND (w.site_id IS NULL"+scope+") ORDER BY w.work_date");
        return ApiPerformance.read("calendar.records",()->db.queryForList(sql,args.toArray()));
    }
    @GetMapping("/records")
    public List<Map<String,Object>> records(
        @RequestParam(required=false) @org.springframework.format.annotation.DateTimeFormat(iso=org.springframework.format.annotation.DateTimeFormat.ISO.DATE) LocalDate from,
        @RequestParam(required=false) @org.springframework.format.annotation.DateTimeFormat(iso=org.springframework.format.annotation.DateTimeFormat.ISO.DATE) LocalDate to,
        @RequestParam(required=false) String siteId,Authentication auth) {
        var u=users.require(auth);var allowed=users.allowedSiteIds(u);
        if(from!=null&&to!=null&&from.isAfter(to))throw new BadRequestException("조회 시작일과 종료일을 확인해주세요.");
        var args=new java.util.ArrayList<Object>();args.add(u.companyId());String extra="";
        if(from!=null){extra+=" AND w.work_date>=?";args.add(from);}
        if(to!=null){extra+=" AND w.work_date<=?";args.add(to);}
        if(siteId!=null&&!siteId.isBlank()){String sid=site(u,siteId);extra+=" AND w.site_id=?";args.add(sid);}
        String sql=RECORDS.replace("ORDER BY w.work_date",extra+" ORDER BY w.work_date");
        return db.queryForList(sql,args.toArray()).stream().filter(r->visible(r,allowed)).toList();
    }
    @GetMapping("/records/{id}")
    public Map<String,Object> record(@PathVariable long id,Authentication auth) {
        var u=users.require(auth);var rows=db.queryForList(RECORDS.replace("WHERE w.company_id=?", "WHERE w.id=? AND w.company_id=?"),id,u.companyId());
        if(rows.isEmpty()||!visible(rows.get(0),users.allowedSiteIds(u)))throw new NotFoundException("업무기록을 찾을 수 없습니다.");return rows.get(0);
    }
    private static String searchCondition(String query, java.util.List<Object> args) {
        if (query.length()>200) throw new BadRequestException("검색어는 200자 이내로 입력해주세요.");
        if (query.isBlank()) return "";
        String term=query.trim();
        args.addAll(java.util.Collections.nCopies(3,term));
        String literal=" AND (LOCATE(?,w.title)>0 OR LOCATE(?,w.body)>0 OR LOCATE(?,COALESCE(h.name,s.name))>0";
        // Generate ranges exclusively from known initial consonants, never from raw regex input.
        String initials="ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
        var pattern=new StringBuilder();
        for (char c:term.toCharArray()) {
            if (Character.isWhitespace(c)) continue;
            int index=initials.indexOf(c);
            if (index<0) return literal+")";
            int first=0xAC00+index*588;
            pattern.append('[').append((char)first).append('-').append((char)(first+587)).append(']');
        }
        args.add(pattern.toString());
        return literal+" OR REPLACE(COALESCE(h.name,s.name),' ','') REGEXP ?)";
    }

    @GetMapping("/records/search")
    public Map<String,Object> searchRecords(@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int size,@RequestParam(defaultValue="") String query,@RequestParam(defaultValue="ALL") String kind,@RequestParam(defaultValue="false") boolean openOnly,@RequestParam(defaultValue="false") boolean summary,Authentication auth) {
        var u=users.require(auth);var allowed=users.allowedSiteIds(u);size=Math.max(1,Math.min(size,100));page=Math.max(1,page);
        var args=new java.util.ArrayList<Object>();args.add(u.companyId());
        String where="WHERE w.company_id=? AND w.deleted_at IS NULL";
        where += " AND (w.site_id IS NULL";
        if(!allowed.isEmpty()){where+=" OR w.site_id IN ("+String.join(",",java.util.Collections.nCopies(allowed.size(),"?"))+")";args.addAll(allowed);}where+=")";
        if(!"ALL".equals(kind)){where+=" AND w.kind=?";args.add(kind);}
        if(openOnly)where+=" AND w.status<>'COMPLETED'";
        where+=searchCondition(query,args);
        String from=RECORDS.substring(RECORDS.indexOf("FROM workspace_record"),RECORDS.indexOf("WHERE w.company_id"));
        Long total=db.queryForObject("SELECT COUNT(*) "+from+where,Long.class,args.toArray());
        String projection=summary ? """
            SELECT w.id,u.name authorName,COALESCE(h.name,s.name) siteName,w.engineer_name engineerName,
                   w.kind,w.service_type serviceType,w.title,DATE_FORMAT(w.work_date,'%Y-%m-%d') workDate,w.status
            """ : RECORDS.substring(0,RECORDS.indexOf("FROM workspace_record"));
        args.add(size);args.add((long)(page-1)*size);
        return Map.of("records",db.queryForList(projection+from+where+" ORDER BY w.work_date DESC,w.id DESC LIMIT ? OFFSET ?",args.toArray()),"total",total==null?0:total,"page",page);
    }
    private void snapshot(CurrentUser u,String type,long id,String action) {
        String table=type.equals("RECORD")?"workspace_record":"workspace_schedule";
        var row=db.queryForMap("SELECT * FROM "+table+" WHERE id=? AND company_id=?",id,u.companyId());
        // Explicit serializable text preserves dates and details without embedding photo bytes.
        var safe=new java.util.LinkedHashMap<String,Object>();row.forEach((k,v)->safe.put(k,v==null?null:v.toString()));
        try {db.update("INSERT INTO workspace_change_history(company_id,resource_type,resource_id,revision,action,actor_id,snapshot_json) VALUES(?,?,?,?,?,?,?)",u.companyId(),type,id,row.get("revision"),action,u.id(),mapper.writeValueAsString(safe));}
        catch(JsonProcessingException e){throw new IllegalStateException("변경 이력을 저장하지 못했습니다.",e);}
    }
    @GetMapping("/records/{id}/history")
    public List<Map<String,Object>> recordHistory(@PathVariable long id,Authentication auth){record(id,auth);var u=users.require(auth);return db.queryForList("SELECT h.id,h.revision,h.action,u.name actorName,h.created_at createdAt,h.snapshot_json snapshotJson FROM workspace_change_history h LEFT JOIN app_user u ON u.id=h.actor_id WHERE h.company_id=? AND h.resource_type='RECORD' AND h.resource_id=? ORDER BY h.id DESC",u.companyId(),id);}
    static void checkRevision(Long expected,Object current) {if(expected==null||!(current instanceof Number n)||expected.longValue()!=n.longValue())throw new ConflictException("다른 사람이 수정했거나 최신 버전이 아닙니다. 작성 내용을 보관한 뒤 최신 내용을 다시 불러와주세요.");}
    private boolean visible(Map<String,Object> r,Set<String> allowed) {return r.get("siteId")==null||allowed.contains(r.get("siteId").toString());}
    static void validate(WorkInput input) {
        if(input==null||!Set.of("FIELD","GENERAL").contains(input.kind()==null?"":input.kind()))throw new BadRequestException("업무 구분을 선택해주세요.");
        text(input.title(),200,"제목");text(input.body(),100000,"내용");
        if(input.workDate()==null)throw new BadRequestException("작업일을 선택해주세요.");
        if(!Set.of("IN_PROGRESS","COMPLETED","REVISIT").contains(input.status()==null?"":input.status()))throw new BadRequestException("상태를 선택해주세요.");
        if("FIELD".equals(input.kind())&&(input.siteId()==null||input.siteId().isBlank()))throw new BadRequestException("현장 서비스의 병원을 선택해주세요.");
        if("FIELD".equals(input.kind())&&!Set.of("REPAIR","PM","ACR","CALL","COLDHEAD","INSTALL","ETC").contains(input.serviceType()==null?"":input.serviceType()))throw new BadRequestException("서비스 유형을 선택해주세요.");
    }
    private static void text(String s,int max,String label){if(s==null||s.isBlank()||s.length()>max)throw new BadRequestException(label+"을 확인해주세요.");}
    private String site(CurrentUser u,String id){if(id==null||id.isBlank())return null;String normalized=SiteService.normalizeSiteId(id);users.requireSiteAccess(u,normalized);return normalized;}
    @PostMapping("/records") @Transactional
    public Map<String,Object> create(@RequestBody WorkInput input,Authentication auth) {
        var u=users.require(auth);validate(input);String sid="FIELD".equals(input.kind())?site(u,input.siteId()):null;
        db.update("INSERT INTO workspace_record(company_id,author_id,site_id,kind,service_type,title,body,work_date,status,details_json) VALUES(?,?,?,?,?,?,?,?,?,?)",u.companyId(),u.id(),sid,input.kind(),sid==null?null:input.serviceType(),input.title().trim(),input.body(),input.workDate(),input.status(),detailsJson(input));
        long id=db.queryForObject("SELECT LAST_INSERT_ID()",Long.class);
        new WorkspacePhotos(db,users).attach(u,id,input.photoIds());
        syncRecordFields(u,id,sid,input);consumePm(u,id,sid,input);syncPreparation(u,id,sid,input.details());new WorkspaceAssets(db,users).sync(u,id,sid,input.details());
        snapshot(u,"RECORD",id,"CREATE");changed(u.companyId());
        return Map.of("id",id);
    }
    private void syncRecordFields(CurrentUser u,long id,String sid,WorkInput input) {
        Map<String,Object> details=input.details()==null?Map.of():input.details();
        if(details.containsKey("engineer")) {
            Object value=details.get("engineer");
            if(!(value instanceof String name)||name.length()>200)throw new BadRequestException("담당자는 200자 이내로 입력해주세요.");
            db.update("UPDATE workspace_record SET engineer_name=? WHERE id=? AND company_id=?",name.trim(),id,u.companyId());
        }
        if(details.containsKey("countsAsPm")) {
            if(!(details.get("countsAsPm") instanceof Boolean))throw new BadRequestException("PM 점검 포함 여부를 확인해주세요.");
            db.update("UPDATE workspace_record SET counts_as_pm=? WHERE id=? AND company_id=?",details.get("countsAsPm"),id,u.companyId());
        }
        if(details.containsKey("acrKind")) {
            Object value=details.get("acrKind");
            if(!(value instanceof String kind)||!Set.of("","doc","full","pretest").contains(kind))throw new BadRequestException("ACR 구분을 확인해주세요.");
            db.update("UPDATE workspace_record SET acr_kind=? WHERE id=? AND company_id=?",value,id,u.companyId());
        }
        // Convert only the explicitly linked schedule in the record save transaction.
        if(details.containsKey("scheduleId")) {
            Object raw=details.get("scheduleId");Long schedule=null;
            if(raw!=null) {
                if(!(raw instanceof Number n)||n.longValue()<=0||n.doubleValue()!=n.longValue())throw new BadRequestException("연결할 일정을 확인해주세요.");
                schedule=n.longValue();
                var rows=db.queryForList("SELECT site_id,personal_kind FROM workspace_schedule WHERE id=? AND company_id=? AND (deleted_at IS NULL OR id=(SELECT schedule_id FROM workspace_record WHERE id=? AND company_id=?)) FOR UPDATE",schedule,u.companyId(),id,u.companyId());
                if(rows.isEmpty()||!java.util.Objects.equals(sid,rows.get(0).get("site_id")))throw new BadRequestException("같은 병원의 일정만 연결할 수 있습니다.");
                if(List.of("leave","annual").contains(String.valueOf(rows.get(0).get("personal_kind"))))throw new BadRequestException("휴가 일정에는 업무기록을 작성할 수 없습니다.");
                if(sid!=null)users.requireSiteAccess(u,sid);
            }
            db.update("UPDATE workspace_record SET schedule_id=? WHERE id=? AND company_id=?",schedule,id,u.companyId());
            if (schedule != null) {
                db.update("UPDATE workspace_schedule SET deleted_at=CURRENT_TIMESTAMP(6),revision=revision+1 WHERE id=? AND company_id=? AND deleted_at IS NULL",
                    schedule,u.companyId());
            }
        } else {
            // Older clients must not leave a hospital-changing edit attached to another hospital.
            if(Boolean.TRUE.equals(db.queryForObject("SELECT EXISTS(SELECT 1 FROM workspace_record r JOIN workspace_schedule s ON s.id=r.schedule_id AND s.company_id=r.company_id WHERE r.id=? AND r.company_id=? AND NOT(s.site_id <=> ?))",Boolean.class,id,u.companyId(),sid)))throw new BadRequestException("연결된 일정과 같은 병원을 선택해주세요.");
        }
    }
    private void consumePm(CurrentUser u,long record,String sid,WorkInput input) {
        if(sid==null || !"COMPLETED".equals(input.status()))return;
        var rows=db.queryForList("""
            SELECT s.pm_due,r.schedule_id,JSON_UNQUOTE(JSON_EXTRACT(r.details_json,'$.completedPmDue')) direct_due,
                   JSON_UNQUOTE(JSON_EXTRACT(r.details_json,'$.completedPmSite')) direct_site FROM workspace_record r LEFT JOIN workspace_schedule s
            ON s.id=r.schedule_id AND s.company_id=r.company_id AND s.site_id=r.site_id
            WHERE r.company_id=? AND r.id=? AND (r.service_type='PM' OR r.counts_as_pm=TRUE)
            """,u.companyId(),record);
        if(rows.isEmpty())return;
        var row=rows.get(0);
        Object due=row.get("pm_due");
        if(row.get("schedule_id")==null && sid.equals(row.get("direct_site")))due=row.get("direct_due");
        if(due==null)return;
        String key="due:"+sid+":pm";
        var prior=CalendarHistory.lock(db,u,key);
        if(!due.toString().equals(prior.start()))return;
        if(db.update("UPDATE workspace_hospital_plan SET pm_override=NULL WHERE company_id=? AND site_id=? AND pm_override=?",u.companyId(),sid,due.toString())>0)
            CalendarHistory.logWeb(db,u,key,prior);
    }

    private void syncPreparation(CurrentUser u,long id,String sid,Map<String,Object> details){
        if(details==null||!details.containsKey("prepItems"))return;
        // Preserve checked items; replace only this record's still-open preparation list.
        Object raw=details.get("prepItems");String text=raw instanceof String value?value:"";
        if(text.length()>10000)throw new BadRequestException("방문 전 확인사항은 10,000자 이내로 입력해주세요.");
        java.util.Set<String> lines=new java.util.LinkedHashSet<>();
        for(String line:text.split("\\R")){line=line.trim();if(line.isEmpty())continue;if(line.length()>1000)throw new BadRequestException("방문 전 확인사항 한 항목은 1,000자 이내로 입력해주세요.");lines.add(line);}
        db.update("UPDATE workspace_preparation SET site_id=? WHERE record_id=? AND company_id=? AND done=FALSE AND NOT(site_id <=> ?)",sid,id,u.companyId(),sid);
        for(var previous:db.queryForList("SELECT id,content,done FROM workspace_preparation WHERE record_id=? AND company_id=?",id,u.companyId())){
            if(!lines.contains(previous.get("content"))&&!Boolean.TRUE.equals(previous.get("done")))db.update("DELETE FROM workspace_preparation WHERE id=? AND company_id=? AND done=FALSE",previous.get("id"),u.companyId());
        }
        for(String line:lines)db.update("INSERT INTO workspace_preparation(company_id,author_id,site_id,record_id,content) SELECT ?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM workspace_preparation WHERE record_id=? AND company_id=? AND content=?)",u.companyId(),u.id(),sid,id,line,id,u.companyId(),line);
    }
    public record PreparationChange(String original, String content, boolean remove) {}

    @PostMapping("/preparations/{id}/edit")
    @Transactional
    public Map<String,Boolean> editPreparation(@PathVariable long id, @RequestBody PreparationChange change, Authentication auth) {
        var user=users.require(auth);
        String next=change.content()==null?"":change.content().strip();
        if(!change.remove() && (next.isBlank() || next.length()>1000 || next.lines().count()!=1))
            throw new BadRequestException("한 항목을 1,000자 이내로 입력해주세요.");
        var rows=db.queryForList("SELECT author_id, site_id, record_id FROM workspace_preparation WHERE id=? AND company_id=?",id,user.companyId());
        if(rows.isEmpty())throw new NotFoundException("방문 전 확인사항을 찾을 수 없습니다.");
        var item=rows.get(0);
        if(!user.isAdmin() && (!(item.get("author_id") instanceof Number author) || author.longValue()!=user.id()))
            throw new ForbiddenException("작성자와 관리자만 변경할 수 있습니다.");
        if(item.get("site_id")!=null)users.requireSiteAccess(user,item.get("site_id").toString());

        // Lock the parent before its items, matching the work-record editor's lock order.
        if(item.get("record_id") instanceof Number parent){
            long record=parent.longValue();
            requireRecordAccess(record,user);
            String raw=db.queryForObject("SELECT JSON_UNQUOTE(JSON_EXTRACT(details_json,'$.prepItems')) FROM workspace_record WHERE id=? AND company_id=?",String.class,record,user.companyId());
            var lines=new java.util.LinkedHashSet<String>();
            if(raw!=null)raw.lines().map(String::trim).filter(line->!line.isEmpty()).forEach(lines::add);
            if(!lines.contains(change.original()))throw new ConflictException("원본 업무기록이 변경됐습니다. 다시 확인해주세요.");
            if(!change.remove() && !next.equals(change.original()) && lines.contains(next))
                throw new BadRequestException("이미 같은 항목이 있습니다.");
            String updated=lines.stream().filter(line->!change.remove()||!line.equals(change.original()))
                .map(line->line.equals(change.original())?next:line).collect(java.util.stream.Collectors.joining("\n"));
            if(updated.length()>10000)throw new BadRequestException("방문 전 확인사항은 총 10,000자 이내로 입력해주세요.");
            snapshot(user,"RECORD",record,"BEFORE");
            db.update("UPDATE workspace_record SET details_json=JSON_SET(details_json,'$.prepItems',?), revision=revision+1 WHERE id=? AND company_id=?",updated,record,user.companyId());
            snapshot(user,"RECORD",record,"UPDATE");
        }
        int affected=change.remove()
            ? db.update("DELETE FROM workspace_preparation WHERE id=? AND company_id=? AND BINARY content=BINARY ?",id,user.companyId(),change.original())
            : db.update("UPDATE workspace_preparation SET content=? WHERE id=? AND company_id=? AND BINARY content=BINARY ?",next,id,user.companyId(),change.original());
        if(affected!=1)throw new ConflictException("다른 사용자가 변경한 항목입니다. 다시 확인해주세요.");
        return Map.of("saved",true);
    }

    private void requireRecordAccess(long id,CurrentUser u) {
        var rows=db.queryForList("SELECT author_id,site_id siteId FROM workspace_record WHERE id=? AND company_id=? AND deleted_at IS NULL FOR UPDATE",id,u.companyId());
        if(rows.isEmpty())throw new NotFoundException("업무 기록을 찾을 수 없습니다.");
        var r=rows.get(0);if(r.get("siteId")!=null)users.requireSiteAccess(u,r.get("siteId").toString());
    }
    @PutMapping("/records/{id}") @Transactional
    public Map<String,Object> update(@PathVariable long id,@RequestBody WorkInput input,Authentication auth){
        var u=users.require(auth);requireRecordAccess(id,u);checkRevision(input.revision(),db.queryForObject("SELECT revision FROM workspace_record WHERE id=? AND company_id=?",Long.class,id,u.companyId()));var calendarBefore=CalendarHistory.lock(db,u,"record:"+id);
        boolean alreadyCompleted=Boolean.TRUE.equals(db.queryForObject("SELECT status='COMPLETED' AND (service_type='PM' OR counts_as_pm=TRUE) FROM workspace_record WHERE id=? AND company_id=?",Boolean.class,id,u.companyId()));
        snapshot(u,"RECORD",id,"BEFORE");validate(input);String sid="FIELD".equals(input.kind())?site(u,input.siteId()):null;
        db.update("UPDATE workspace_record SET revision=revision+1,site_id=?,kind=?,service_type=?,title=?,body=?,work_date=?,status=?,details_json=JSON_MERGE_PATCH(COALESCE(details_json,JSON_OBJECT()),?) WHERE id=? AND company_id=? AND deleted_at IS NULL",sid,input.kind(),sid==null?null:input.serviceType(),input.title().trim(),input.body(),input.workDate(),input.status(),detailsJson(input),id,u.companyId());new WorkspacePhotos(db,users).attach(u,id,input.photoIds());syncRecordFields(u,id,sid,input);if(!alreadyCompleted)consumePm(u,id,sid,input);syncPreparation(u,id,sid,input.details());new WorkspaceAssets(db,users).sync(u,id,sid,input.details());snapshot(u,"RECORD",id,"UPDATE");
        CalendarHistory.logWeb(db,u,"record:"+id,calendarBefore);changed(u.companyId());return Map.of("saved",true,"revision",input.revision()+1);
    }
    @DeleteMapping("/records/{id}") @Transactional
    public Map<String,Boolean> delete(@PathVariable long id,Authentication auth){var u=users.require(auth);requireRecordAccess(id,u);if(Boolean.TRUE.equals(db.queryForObject("SELECT EXISTS(SELECT 1 FROM workspace_asset_history WHERE record_id=? AND change_kind IN ('REGISTER','UPDATE'))",Boolean.class,id)))throw new BadRequestException("장비·부품 변경 이력은 삭제할 수 없습니다. 정보 변경에서 정정 내용을 남겨주세요.");snapshot(u,"RECORD",id,"DELETE");
        var before=CalendarHistory.lock(db,u,"record:"+id);
        db.update("UPDATE workspace_record SET revision=revision+1,deleted_at=CURRENT_TIMESTAMP(6) WHERE id=? AND company_id=?",id,u.companyId());
        CalendarHistory.logWeb(db,u,"record:"+id,before);changed(u.companyId());return Map.of("deleted",true);}
    @GetMapping("/inspection-sources")
    public List<Map<String,Object>> sources(@RequestParam(required=false) LocalDate before,Authentication auth) {
        var u=users.require(auth);
        var allowed=users.allowedSiteIds(u);
        return db.queryForList("""
            SELECT id,site_id siteId,service_type serviceType,counts_as_pm countsAsPm,acr_kind acrKind,
                   title,status,DATE_FORMAT(work_date,'%Y-%m-%d') workDate FROM (
              SELECT id,site_id,service_type,counts_as_pm,acr_kind,title,status,work_date,
                ROW_NUMBER() OVER(PARTITION BY site_id,service_type,acr_kind,counts_as_pm ORDER BY work_date DESC,id DESC) AS seq
              FROM workspace_record WHERE company_id=? AND deleted_at IS NULL AND status='COMPLETED'
                AND site_id IS NOT NULL AND (service_type IN ('PM','ACR') OR counts_as_pm=TRUE)
                AND (? IS NULL OR work_date<?)
            ) ranked WHERE seq=1
            """,u.companyId(),before,before).stream().filter(r->visible(r,allowed)).toList();
    }

    public List<Map<String,Object>> schedules(LocalDate from,LocalDate to,Authentication auth) {
        return schedules(from,to,false,auth);
    }
    @GetMapping("/schedules")
    public List<Map<String,Object>> schedules(@RequestParam(required=false) @org.springframework.format.annotation.DateTimeFormat(iso=org.springframework.format.annotation.DateTimeFormat.ISO.DATE) LocalDate from,@RequestParam(required=false) @org.springframework.format.annotation.DateTimeFormat(iso=org.springframework.format.annotation.DateTimeFormat.ISO.DATE) LocalDate to,@RequestParam(defaultValue="false") boolean overview,Authentication auth){
        var u=users.require(auth);var allowed=users.allowedSiteIds(u);
        var argsForRange=new java.util.ArrayList<Object>(java.util.Arrays.asList(u.companyId(),from,from==null?null:from.atStartOfDay(),to,to==null?null:to.plusDays(1).atStartOfDay()));
        String extra="";
        if(overview) {
            // Also keep the upcoming list and the nearest visit stable when paging the calendar.
            LocalDateTime now=LocalDateTime.now(java.time.ZoneId.of("Asia/Seoul")).withSecond(0).withNano(0);
            extra="""
                OR (w.site_id IS NOT NULL AND w.end_at>=? AND (w.start_at<? OR w.pm_due IS NOT NULL OR w.id IN (
                    SELECT id FROM (
                      SELECT id,ROW_NUMBER() OVER(PARTITION BY site_id ORDER BY start_at,id) AS seq
                      FROM workspace_schedule WHERE company_id=? AND deleted_at IS NULL AND site_id IS NOT NULL AND end_at>=?
                    ) nearest WHERE seq=1
                )))
                """;
            argsForRange.addAll(List.of(now,now.toLocalDate().plusDays(46).atStartOfDay(),u.companyId(),now));
        }
        var rows=db.queryForList("""
        SELECT w.id,w.revision,DATE_FORMAT(w.pm_due,'%Y-%m-%d') pmDue,w.author_id authorId,u.name authorName,w.site_id siteId,COALESCE(h.name,s.name) siteName,w.target_kind targetKind,w.personal_kind personalKind,w.service_type serviceType,w.title,w.body,DATE_FORMAT(w.start_at,'%Y-%m-%dT%H:%i:%s') startAt,DATE_FORMAT(w.end_at,'%Y-%m-%dT%H:%i:%s') endAt
        FROM workspace_schedule w JOIN app_user u ON u.id=w.author_id LEFT JOIN site s ON s.site=w.site_id LEFT JOIN workspace_hospital h ON h.company_id=w.company_id AND h.site_id=w.site_id
        WHERE w.company_id=? AND w.deleted_at IS NULL AND (((? IS NULL OR w.end_at>=?) AND (? IS NULL OR w.start_at<?))
        """+extra+") ORDER BY w.start_at,w.id",argsForRange.toArray()).stream().filter(r->visible(r,allowed)).toList();
        if(!overview && !rows.isEmpty()) {
            var ids=rows.stream().map(r->r.get("id")).toList();
            var args=new java.util.ArrayList<Object>();args.add(u.companyId());args.addAll(ids);
            var linked=db.queryForList("SELECT id,schedule_id scheduleId,title,DATE_FORMAT(work_date,'%Y-%m-%d') workDate,site_id siteId FROM workspace_record WHERE company_id=? AND deleted_at IS NULL AND schedule_id IN ("+String.join(",",java.util.Collections.nCopies(ids.size(),"?"))+") ORDER BY work_date DESC,id DESC",args.toArray()).stream().filter(r->visible(r,allowed)).collect(java.util.stream.Collectors.groupingBy(r->((Number)r.get("scheduleId")).longValue()));
            rows.forEach(r->r.put("linkedRecords",linked.getOrDefault(((Number)r.get("id")).longValue(),List.of())));
        }
        return rows;}
    @GetMapping("/schedules/search")
    public Map<String,Object> searchSchedules(@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int size,@RequestParam(defaultValue="") String query,Authentication auth) {
        var u=users.require(auth);var allowed=users.allowedSiteIds(u);
        size=Math.max(1,Math.min(size,100));page=Math.max(1,page);
        var args=new java.util.ArrayList<Object>();args.add(u.companyId());
        String from="FROM workspace_schedule w JOIN app_user u ON u.id=w.author_id LEFT JOIN site s ON s.site=w.site_id LEFT JOIN workspace_hospital h ON h.company_id=w.company_id AND h.site_id=w.site_id ";
        String where="WHERE w.company_id=? AND w.deleted_at IS NULL AND (w.site_id IS NULL";
        if(!allowed.isEmpty()){where+=" OR w.site_id IN ("+String.join(",",java.util.Collections.nCopies(allowed.size(),"?"))+")";args.addAll(allowed);}where+=")";
        where+=searchCondition(query,args);
        Long total=db.queryForObject("SELECT COUNT(*) "+from+where,Long.class,args.toArray());
        args.add(size);args.add((long)(page-1)*size);
        String projection="SELECT w.id,w.revision,DATE_FORMAT(w.pm_due,'%Y-%m-%d') pmDue,w.author_id authorId,u.name authorName,w.site_id siteId,COALESCE(h.name,s.name) siteName,w.target_kind targetKind,w.personal_kind personalKind,w.service_type serviceType,w.title,w.body,DATE_FORMAT(w.start_at,'%Y-%m-%dT%H:%i:%s') startAt,DATE_FORMAT(w.end_at,'%Y-%m-%dT%H:%i:%s') endAt ";
        return Map.of("schedules",db.queryForList(projection+from+where+" ORDER BY w.start_at DESC,w.id DESC LIMIT ? OFFSET ?",args.toArray()),"total",total==null?0:total,"page",page);
    }
    private void linkPm(CurrentUser user,long id,String site,String service,LocalDate due) {
        if(due!=null) {
            if(site==null || !"PM".equals(service))throw new BadRequestException("정기점검 일정만 연결할 수 있습니다.");
            db.update("INSERT INTO workspace_hospital_plan(company_id,site_id,pm_interval_months) VALUES(?,?,2) ON DUPLICATE KEY UPDATE site_id=VALUES(site_id)",user.companyId(),site);
            var plan=db.queryForMap("SELECT pm_interval_months,pm_override,last_pm_date FROM workspace_hospital_plan WHERE company_id=? AND site_id=? FOR UPDATE",user.companyId(),site);
            var latest=db.queryForList("SELECT work_date FROM workspace_record WHERE company_id=? AND site_id=? AND deleted_at IS NULL AND status='COMPLETED' AND (service_type='PM' OR counts_as_pm=TRUE) ORDER BY work_date DESC LIMIT 1 FOR UPDATE",LocalDate.class,user.companyId(),site);
            LocalDate last=plan.get("last_pm_date")==null?null:LocalDate.parse(plan.get("last_pm_date").toString());
            if(!latest.isEmpty() && (last==null||latest.get(0).isAfter(last)))last=latest.get(0);
            int months=((Number)plan.get("pm_interval_months")).intValue();
            LocalDate override=plan.get("pm_override")==null?null:LocalDate.parse(plan.get("pm_override").toString());
            LocalDate expected=override!=null&&(last==null||override.isAfter(last))?override:last==null?null:last.plusMonths(months);
            if(months==0 || !due.equals(expected)) throw new ConflictException("PM 예정일이 변경되었습니다. 다시 확인해주세요.");
            if(!db.queryForList("SELECT id FROM workspace_schedule WHERE company_id=? AND site_id=? AND pm_due=? AND deleted_at IS NULL AND id<>? AND end_at>=? FOR UPDATE",user.companyId(),site,due,id,LocalDateTime.now(java.time.ZoneId.of("Asia/Seoul")).withSecond(0).withNano(0)).isEmpty())
                throw new ConflictException("이미 연결된 일정이 있습니다. 기존 일정을 수정하거나 별도 일정으로 등록해주세요.");
        }
        db.update("UPDATE workspace_schedule SET pm_due=? WHERE company_id=? AND id=?",due,user.companyId(),id);
    }

    @PostMapping("/schedules") @Transactional
    public Map<String,Object> schedule(@RequestBody ScheduleInput input,Authentication auth){
        var u=users.require(auth);text(input.title(),200,"제목");if(input.body()!=null&&input.body().length()>10000)throw new BadRequestException("내용이 너무 깁니다.");
        if(input.startAt()==null||input.endAt()==null||input.endAt().isBefore(input.startAt()))throw new BadRequestException("일정의 시작·종료 시간을 확인해주세요.");
        String sid=site(u,input.siteId());
        String target=input.targetKind()==null?(sid==null?"GENERAL":"HOSPITAL"):input.targetKind();
        if(!List.of("HOSPITAL","GENERAL").contains(target))throw new BadRequestException("일정 대상을 확인해주세요.");
        String personal="GENERAL".equals(target)?input.personalKind():null;
        String service="HOSPITAL".equals(target)?input.serviceType():null;
        if("HOSPITAL".equals(target)&&sid==null)throw new BadRequestException("병원을 선택해주세요.");
        if("GENERAL".equals(target)&&sid!=null)throw new BadRequestException("병원 외 일정에는 병원을 지정할 수 없습니다.");
        if(personal!=null&&!List.of("office","edu","leave","annual","etc").contains(personal))throw new BadRequestException("병원 외 일정 분류를 확인해주세요.");
        if(service!=null&&!List.of("PM","REPAIR","COLDHEAD","ACR","CALL","INSTALL","ETC").contains(service))throw new BadRequestException("서비스 유형을 확인해주세요.");
        db.update("INSERT INTO workspace_schedule(company_id,author_id,site_id,title,body,start_at,end_at,target_kind,personal_kind,service_type) VALUES(?,?,?,?,?,?,?,?,?,?)",u.companyId(),u.id(),sid,input.title().trim(),input.body()==null?"":input.body(),input.startAt(),input.endAt(),target,personal,service);
        long id=db.queryForObject("SELECT LAST_INSERT_ID()",Long.class);
        if(input.pmDue()!=null)linkPm(u,id,sid,service,input.pmDue());
        changed(u.companyId());return Map.of("id",id);
    }
    @PutMapping("/schedules/{id}") @Transactional
    public Map<String,Boolean> updateSchedule(@PathVariable long id,@RequestBody ScheduleInput input,Authentication auth){
        var u=users.require(auth);text(input.title(),200,"제목");if(input.body()!=null&&input.body().length()>10000)throw new BadRequestException("내용이 너무 깁니다.");
        if(input.startAt()==null||input.endAt()==null||input.endAt().isBefore(input.startAt()))throw new BadRequestException("일정의 시작·종료 시간을 확인해주세요.");
        String sid=site(u,input.siteId());
        String target=input.targetKind()==null?(sid==null?"GENERAL":"HOSPITAL"):input.targetKind();
        if(!List.of("HOSPITAL","GENERAL").contains(target))throw new BadRequestException("일정 대상을 확인해주세요.");
        String personal="GENERAL".equals(target)?input.personalKind():null;
        String service="HOSPITAL".equals(target)?input.serviceType():null;
        if("HOSPITAL".equals(target)&&sid==null)throw new BadRequestException("병원을 선택해주세요.");
        if("GENERAL".equals(target)&&sid!=null)throw new BadRequestException("병원 외 일정에는 병원을 지정할 수 없습니다.");
        if(personal!=null&&!List.of("office","edu","leave","annual","etc").contains(personal))throw new BadRequestException("병원 외 일정 분류를 확인해주세요.");
        if(service!=null&&!List.of("PM","REPAIR","COLDHEAD","ACR","CALL","INSTALL","ETC").contains(service))throw new BadRequestException("서비스 유형을 확인해주세요.");
        var rows=db.queryForList("SELECT author_id,site_id,revision FROM workspace_schedule WHERE id=? AND company_id=? AND deleted_at IS NULL FOR UPDATE",id,u.companyId());
        if(rows.isEmpty())throw new NotFoundException("일정을 찾을 수 없습니다.");var row=rows.get(0);
        if(row.get("site_id")!=null)users.requireSiteAccess(u,row.get("site_id").toString());
        checkRevision(input.revision(),row.get("revision"));
        if(!java.util.Objects.equals(sid,row.get("site_id"))&&Boolean.TRUE.equals(db.queryForObject("SELECT EXISTS(SELECT 1 FROM workspace_record WHERE company_id=? AND schedule_id=? AND deleted_at IS NULL)",Boolean.class,u.companyId(),id)))throw new BadRequestException("연결된 업무기록이 있어 병원은 변경할 수 없습니다. 날짜와 내용은 수정할 수 있습니다.");
        var calendarBefore=CalendarHistory.lock(db,u,"schedule:"+id);
        snapshot(u,"SCHEDULE",id,"BEFORE");
        db.update("UPDATE workspace_schedule SET site_id=?,title=?,body=?,start_at=?,end_at=?,target_kind=?,personal_kind=?,service_type=?,revision=revision+1 WHERE id=? AND company_id=?",sid,input.title().trim(),input.body()==null?"":input.body(),input.startAt(),input.endAt(),target,personal,service,id,u.companyId());
        if(!"PM".equals(service)||!java.util.Objects.equals(sid,row.get("site_id"))||Boolean.TRUE.equals(input.updatePmLink()))
            linkPm(u,id,sid,service,"PM".equals(service)&&Boolean.TRUE.equals(input.updatePmLink())?input.pmDue():null);
        snapshot(u,"SCHEDULE",id,"UPDATE");
        CalendarHistory.logWeb(db,u,"schedule:"+id,calendarBefore);changed(u.companyId());return Map.of("saved",true);
    }
    @DeleteMapping("/schedules/{id}") @Transactional
    public Map<String,Boolean> deleteSchedule(@PathVariable long id,Authentication auth){var u=users.require(auth);var rows=db.queryForList("SELECT author_id,site_id siteId FROM workspace_schedule WHERE id=? AND company_id=? AND deleted_at IS NULL FOR UPDATE",id,u.companyId());if(rows.isEmpty())throw new NotFoundException("일정을 찾을 수 없습니다.");var r=rows.get(0);if(r.get("siteId")!=null)users.requireSiteAccess(u,r.get("siteId").toString());
        var before=CalendarHistory.lock(db,u,"schedule:"+id);
        db.update("UPDATE workspace_schedule SET revision=revision+1,deleted_at=CURRENT_TIMESTAMP(6) WHERE id=? AND company_id=?",id,u.companyId());
        CalendarHistory.logWeb(db,u,"schedule:"+id,before);changed(u.companyId());return Map.of("deleted",true);}
}
