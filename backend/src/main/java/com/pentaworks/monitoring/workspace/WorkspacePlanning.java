package com.pentaworks.monitoring.workspace;
import com.pentaworks.monitoring.auth.CurrentUserService;
import com.pentaworks.monitoring.common.*;
import com.pentaworks.monitoring.site.SiteService;
import java.time.LocalDate;
import java.util.*;
import com.pentaworks.monitoring.calendar.CalendarHistory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
@RestController
@RequestMapping("/api/v1/workspace")
@ConditionalOnProperty(name="app.workspace.enabled",havingValue="true")
public class WorkspacePlanning {
 private final JdbcTemplate db;private final CurrentUserService users;
 public WorkspacePlanning(JdbcTemplate db,CurrentUserService users,org.springframework.context.ApplicationEventPublisher changes){this.db=db;this.users=users;this.changes=changes;}
 private final org.springframework.context.ApplicationEventPublisher changes;
 @GetMapping("/planning")
 public Map<String,Object> planning(Authentication auth){var u=users.require(auth);var sites=users.allowedSiteIds(u);var plans=db.queryForList("SELECT site_id siteId,pm_interval_months pmIntervalMonths,DATE_FORMAT(pm_override,'%Y-%m-%d') pmOverride,DATE_FORMAT(acr_full_override,'%Y-%m-%d') acrFullOverride,DATE_FORMAT(acr_doc_override,'%Y-%m-%d') acrDocOverride,DATE_FORMAT(last_pm_date,'%Y-%m-%d') lastPmDate,DATE_FORMAT(last_acr_full_date,'%Y-%m-%d') lastAcrFullDate,DATE_FORMAT(last_acr_doc_date,'%Y-%m-%d') lastAcrDocDate FROM workspace_hospital_plan WHERE company_id=?",u.companyId()).stream().filter(p->sites.contains(p.get("siteId"))).toList();// Merge completed dates from the complete database, never from a calendar date window.
 var merged=new LinkedHashMap<String,Map<String,Object>>();
 for(var p:plans)merged.put(p.get("siteId").toString(),new LinkedHashMap<>(p));
 for(var last:db.queryForList("""
 SELECT site_id siteId,DATE_FORMAT(MAX(CASE WHEN COALESCE(service_type,'')<>'CALL' THEN work_date END),'%Y-%m-%d') lastVisitDate,
 DATE_FORMAT(MAX(CASE WHEN status='COMPLETED' AND (service_type='PM' OR counts_as_pm=TRUE) THEN work_date END),'%Y-%m-%d') lastPmDate,
 DATE_FORMAT(MAX(CASE WHEN status='COMPLETED' AND service_type='ACR' AND acr_kind='full' THEN work_date END),'%Y-%m-%d') lastAcrFullDate,
 DATE_FORMAT(MAX(CASE WHEN status='COMPLETED' AND service_type='ACR' AND acr_kind IN ('full','doc') THEN work_date END),'%Y-%m-%d') lastAcrDocDate
 FROM workspace_record WHERE company_id=? AND deleted_at IS NULL AND site_id IS NOT NULL GROUP BY site_id
 """,u.companyId())) {
  String sid=last.get("siteId").toString();if(!sites.contains(sid))continue;
  var plan=merged.computeIfAbsent(sid,key->{var row=new LinkedHashMap<String,Object>();row.put("siteId",key);row.put("pmIntervalMonths",2);return row;});
  for(String key:List.of("lastPmDate","lastAcrFullDate","lastAcrDocDate","lastVisitDate")){Object value=last.get(key),previous=plan.get(key);if(value!=null&&(previous==null||value.toString().compareTo(previous.toString())>0))plan.put(key,value);}
 }
 var prep=db.queryForList("SELECT p.id,p.author_id authorId,p.site_id siteId,COALESCE(h.name,s.name) siteName,p.content,p.done FROM workspace_preparation p LEFT JOIN site s ON s.site=p.site_id LEFT JOIN workspace_hospital h ON h.company_id=p.company_id AND h.site_id=p.site_id WHERE p.company_id=? AND NOT EXISTS (SELECT 1 FROM workspace_record r WHERE r.id=p.record_id AND r.company_id=p.company_id AND r.deleted_at IS NOT NULL) AND (p.done=FALSE OR p.completed_at IS NULL OR p.completed_at>DATE_SUB(CURRENT_TIMESTAMP(6), INTERVAL 24 HOUR)) ORDER BY p.created_at,p.id",u.companyId()).stream().filter(p->p.get("siteId")==null||sites.contains(p.get("siteId"))).toList();return Map.of("plans",new ArrayList<>(merged.values()),"preparations",prep);}
 public record PlanInput(int pmIntervalMonths,LocalDate pmOverride,LocalDate acrFullOverride,LocalDate acrDocOverride){}
 @PutMapping("/planning/{siteId}") @org.springframework.transaction.annotation.Transactional
 public Map<String,Boolean> plan(@PathVariable String siteId,@RequestBody PlanInput input,Authentication auth){var u=users.require(auth);String sid=SiteService.normalizeSiteId(siteId);users.requireSiteAccess(u,sid);if(!u.isAdmin())throw new ForbiddenException("관리자만 점검 주기를 변경할 수 있습니다.");if(input.pmIntervalMonths()<0||input.pmIntervalMonths()>120)throw new BadRequestException("PM 주기는 0(없음)~120개월로 입력해주세요.");
  var prior=new LinkedHashMap<String,CalendarHistory.State>();
  for(String kind:List.of("pm","acr_full","acr_doc")) { String key="due:"+sid+":"+kind; prior.put(key,CalendarHistory.lock(db,u,key)); }
  db.update("INSERT INTO workspace_hospital_plan(company_id,site_id,pm_interval_months,pm_override,acr_full_override,acr_doc_override) VALUES(?,?,?,?,?,?) ON DUPLICATE KEY UPDATE pm_interval_months=VALUES(pm_interval_months),pm_override=VALUES(pm_override),acr_full_override=VALUES(acr_full_override),acr_doc_override=VALUES(acr_doc_override)",u.companyId(),sid,input.pmIntervalMonths(),input.pmOverride(),input.acrFullOverride(),input.acrDocOverride());
  prior.forEach((key,value)->CalendarHistory.logWeb(db,u,key,value));
  changes.publishEvent(new com.pentaworks.monitoring.calendar.CalendarChanged(u.companyId()));return Map.of("saved",true);}

 public record InspectionMemo(String memo) {}

 @GetMapping("/planning/{siteId}/memo/{type}")
 public InspectionMemo inspectionMemo(@PathVariable String siteId, @PathVariable String type, Authentication auth) {
  var user = users.require(auth);
  String sid = SiteService.normalizeSiteId(siteId);
  users.requireSiteAccess(user, sid);
  validateMemoType(type);
  var values = db.queryForList("SELECT memo FROM workspace_inspection_memo WHERE company_id=? AND site_id=? AND inspection_type=?", String.class, user.companyId(), sid, type);
  return new InspectionMemo(values.isEmpty() ? "" : values.get(0));
 }

 @PutMapping("/planning/{siteId}/memo/{type}")
 public InspectionMemo saveInspectionMemo(@PathVariable String siteId, @PathVariable String type, @RequestBody InspectionMemo input, Authentication auth) {
  var user = users.require(auth);
  String sid = SiteService.normalizeSiteId(siteId);
  users.requireSiteAccess(user, sid);
  validateMemoType(type);
  String memo = input.memo() == null ? "" : input.memo().trim();
  if (memo.length() > 2000) throw new BadRequestException("메모는 2000자 이내로 입력해주세요.");
  db.update("INSERT INTO workspace_inspection_memo(company_id,site_id,inspection_type,memo) VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE memo=VALUES(memo)", user.companyId(), sid, type, memo);
  return new InspectionMemo(memo);
 }

 private void validateMemoType(String type) {
  if (!Set.of("PM", "ACR_DOC", "ACR_FULL").contains(type)) throw new BadRequestException("점검 유형을 확인해주세요.");
 }
 public record PmDateInput(LocalDate date){}
 @PatchMapping("/planning/{siteId}/pm-date") @org.springframework.transaction.annotation.Transactional
 public Map<String,Boolean> pmDate(@PathVariable String siteId,@RequestBody PmDateInput input,Authentication auth){
  var u=users.require(auth);String sid=SiteService.normalizeSiteId(siteId);users.requireSiteAccess(u,sid);
  if(input.date()==null)throw new BadRequestException("변경할 날짜를 선택해주세요.");
  LocalDate last=db.queryForObject("""
   SELECT MAX(d) FROM (
    SELECT last_pm_date d FROM workspace_hospital_plan WHERE company_id=? AND site_id=?
    UNION ALL
    SELECT MAX(work_date) d FROM workspace_record WHERE company_id=? AND site_id=? AND deleted_at IS NULL AND status='COMPLETED' AND (service_type='PM' OR counts_as_pm=TRUE)
   ) completed_pm
   """,LocalDate.class,u.companyId(),sid,u.companyId(),sid);
  if(last!=null&&!input.date().isAfter(last))throw new BadRequestException("최근 PM 날짜("+last+") 이후로 선택해주세요.");
  String key="due:"+sid+":pm";
  var prior=CalendarHistory.lock(db,u,key);
  db.update("INSERT INTO workspace_hospital_plan(company_id,site_id,pm_interval_months,pm_override) VALUES(?,?,2,?) ON DUPLICATE KEY UPDATE pm_override=VALUES(pm_override)",u.companyId(),sid,input.date());
  CalendarHistory.logWeb(db,u,key,prior);
  changes.publishEvent(new com.pentaworks.monitoring.calendar.CalendarChanged(u.companyId()));return Map.of("saved",true);
 }
 public record DueDateInput(String type,LocalDate date,boolean automatic){}
 @PatchMapping("/planning/{siteId}/due-date") @org.springframework.transaction.annotation.Transactional
 public Map<String,Boolean> dueDate(@PathVariable String siteId,@RequestBody DueDateInput input,Authentication auth){
  var u=users.require(auth);String sid=SiteService.normalizeSiteId(siteId);users.requireSiteAccess(u,sid);
  String column,lastColumn,condition;
  switch(input.type()==null?"":input.type()) {
   case "PM" -> {column="pm_override";lastColumn="last_pm_date";condition="(service_type='PM' OR counts_as_pm=TRUE)";}
   case "ACR_FULL" -> {column="acr_full_override";lastColumn="last_acr_full_date";condition="service_type='ACR' AND acr_kind='full'";}
   case "ACR_DOC" -> {column="acr_doc_override";lastColumn="last_acr_doc_date";condition="service_type='ACR' AND acr_kind IN ('full','doc')";}
   default -> throw new BadRequestException("점검 유형을 확인해주세요.");
  }
  if(!input.automatic()&&input.date()==null)throw new BadRequestException("변경할 날짜를 선택해주세요.");
  {
   LocalDate last=db.queryForObject("SELECT MAX(d) FROM (SELECT "+lastColumn+" d FROM workspace_hospital_plan WHERE company_id=? AND site_id=? UNION ALL SELECT MAX(work_date) d FROM workspace_record WHERE company_id=? AND site_id=? AND deleted_at IS NULL AND status='COMPLETED' AND "+condition+") completed_inspection",LocalDate.class,u.companyId(),sid,u.companyId(),sid);
   if(input.automatic()&&last==null)throw new BadRequestException("최근 점검 기록이 없어 자동 계산할 수 없습니다. 지정일을 유지합니다.");
   if(!input.automatic()&&last!=null&&!input.date().isAfter(last))throw new BadRequestException("최근 점검 날짜("+last+") 이후로 선택해주세요.");
  }
  String key="due:"+sid+":"+column.replace("_override","");
  var prior=CalendarHistory.lock(db,u,key);
  db.update("INSERT INTO workspace_hospital_plan(company_id,site_id,pm_interval_months,"+column+") VALUES(?,?,2,?) ON DUPLICATE KEY UPDATE "+column+"=VALUES("+column+")",u.companyId(),sid,input.automatic()?null:input.date());
  CalendarHistory.logWeb(db,u,key,prior);
  changes.publishEvent(new com.pentaworks.monitoring.calendar.CalendarChanged(u.companyId()));return Map.of("saved",true);
 }
 public record PreparationInput(String siteId,String content){}
 @PostMapping("/preparations")
 @org.springframework.transaction.annotation.Transactional
 public Map<String,Boolean> createPreparation(@RequestBody PreparationInput input,Authentication auth){
  var u=users.require(auth);
  if(input.siteId()==null||input.siteId().isBlank())throw new BadRequestException("병원을 선택해주세요.");
  var items = input.content() == null ? List.<String>of() : input.content().lines()
   .map(String::strip)
   .map(line -> line.replaceFirst("^(?:[-*+]\\s+|•\\s*|-$)", "").strip())
   .filter(line -> !line.isEmpty())
   .toList();
  if(items.isEmpty())throw new BadRequestException("확인사항을 입력해주세요.");
  if(items.size()>100)throw new BadRequestException("확인사항은 한 번에 100개까지 등록할 수 있습니다.");
  if(items.stream().anyMatch(item -> item.length()>1000))throw new BadRequestException("각 확인사항을 1,000자 이내로 입력해주세요.");
  String sid=SiteService.normalizeSiteId(input.siteId());users.requireSiteAccess(u,sid);
  for(String item : items){
   db.update("INSERT INTO workspace_preparation(company_id,author_id,site_id,content) VALUES(?,?,?,?)",u.companyId(),u.id(),sid,item);
  }
  return Map.of("saved",true);
 }
 public record Checked(boolean done){}
 @PatchMapping("/preparations/{id}")
 public Map<String,Boolean> checked(@PathVariable long id,@RequestBody Checked input,Authentication auth){var u=users.require(auth);var rows=db.queryForList("SELECT site_id FROM workspace_preparation WHERE id=? AND company_id=?",id,u.companyId());if(rows.isEmpty())throw new NotFoundException("방문 전 확인사항을 찾을 수 없습니다.");Object sid=rows.get(0).get("site_id");if(sid!=null)users.requireSiteAccess(u,sid.toString());db.update("UPDATE workspace_preparation SET completed_at=CASE WHEN ? THEN COALESCE(completed_at,CURRENT_TIMESTAMP(6)) ELSE NULL END,done=? WHERE id=? AND company_id=?",input.done(),input.done(),id,u.companyId());return Map.of("saved",true);}
}
