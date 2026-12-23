package com.pentaworks.monitoring.workspace;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.security.core.Authentication;
import com.pentaworks.monitoring.auth.CurrentUserService;
import com.pentaworks.monitoring.common.*;
import org.springframework.context.ApplicationEventPublisher;
@EnabledIfEnvironmentVariable(named="WORKSPACE_TEST_DB_URL",matches="jdbc:mariadb://127\\.0\\.0\\.1:13369/mreyes_workspace_qa")
class WorkspaceDatabaseTest {
 JdbcTemplate db; TransactionTemplate tx; WorkspaceController controller; Authentication auth; CurrentUserService users;
 @BeforeEach void setup(){
  var ds=new DriverManagerDataSource(System.getenv("WORKSPACE_TEST_DB_URL"),"root","");db=new JdbcTemplate(ds);tx=new TransactionTemplate(new DataSourceTransactionManager(ds));
  for(String t:List.of("calendar_change_history","workspace_office_snapshot","workspace_hospital_plan","workspace_change_history","workspace_asset_history","workspace_preparation","workspace_photo","workspace_record","workspace_schedule","workspace_hospital","app_user","site"))db.execute("DROP TABLE IF EXISTS "+t);
  db.execute("CREATE TABLE calendar_change_history(company_id BIGINT,actor_id BIGINT,source_key VARCHAR(160),origin VARCHAR(12),operation VARCHAR(12),before_json LONGTEXT,after_json LONGTEXT,restored_from BIGINT)");
  db.execute("CREATE TABLE workspace_office_snapshot(site_id VARCHAR(32),company_id BIGINT,response_json LONGTEXT)");
  db.execute("CREATE TABLE app_user(id BIGINT PRIMARY KEY,name VARCHAR(100))");db.execute("INSERT INTO app_user VALUES(1,'QA')");
  db.execute("CREATE TABLE site(site VARCHAR(32) PRIMARY KEY,name VARCHAR(100))");db.execute("INSERT INTO site VALUES('001','허용병원'),('002','비허용병원')");
  db.execute("CREATE TABLE workspace_hospital(company_id BIGINT,site_id VARCHAR(32),name VARCHAR(100))");
  db.execute("CREATE TABLE workspace_schedule(id BIGINT AUTO_INCREMENT PRIMARY KEY,company_id BIGINT,author_id BIGINT,site_id VARCHAR(32),title VARCHAR(200),body TEXT,start_at DATETIME,end_at DATETIME,target_kind VARCHAR(20),personal_kind VARCHAR(20),service_type VARCHAR(20),revision BIGINT DEFAULT 1,deleted_at DATETIME)");
  db.execute("CREATE TABLE workspace_record(id BIGINT AUTO_INCREMENT PRIMARY KEY,company_id BIGINT,author_id BIGINT,site_id VARCHAR(32),engineer_name VARCHAR(200),counts_as_pm BOOLEAN,acr_kind VARCHAR(20),schedule_id BIGINT,source_id VARCHAR(128),kind VARCHAR(20),service_type VARCHAR(20),title VARCHAR(200),body LONGTEXT,work_date DATE,status VARCHAR(20),details_json JSON,revision BIGINT DEFAULT 1,updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,deleted_at DATETIME)");
  db.execute("CREATE TABLE workspace_change_history(id BIGINT AUTO_INCREMENT PRIMARY KEY,company_id BIGINT,resource_type VARCHAR(16),resource_id BIGINT,revision BIGINT,action VARCHAR(16),actor_id BIGINT,snapshot_json LONGTEXT,created_at DATETIME DEFAULT CURRENT_TIMESTAMP)");
  db.execute("CREATE TABLE workspace_asset_history(record_id BIGINT,asset_id BIGINT,change_kind VARCHAR(20))");db.execute("CREATE TABLE workspace_photo(id BIGINT,record_id BIGINT,company_id BIGINT)");
  db.execute("CREATE TABLE workspace_preparation(id BIGINT,record_id BIGINT,company_id BIGINT,author_id BIGINT,site_id VARCHAR(32),content TEXT,created_at DATETIME,done BOOLEAN,completed_at DATETIME(6))");
  db.execute("CREATE TABLE workspace_hospital_plan(company_id BIGINT,site_id VARCHAR(32),pm_interval_months INT,pm_override DATE,acr_full_override DATE,acr_doc_override DATE,last_pm_date DATE,last_acr_full_date DATE,last_acr_doc_date DATE,PRIMARY KEY(company_id,site_id))");
  new org.springframework.jdbc.datasource.init.ResourceDatabasePopulator(new org.springframework.core.io.ClassPathResource("db/migration/V69__link_pm_schedule.sql")).execute(ds);
  users=mock(CurrentUserService.class);auth=mock(Authentication.class);var user=new CurrentUserService.CurrentUser(1,1,"qa@example.invalid","QA","USER","ACTIVE");when(users.require(auth)).thenReturn(user);when(users.allowedSiteIds(user)).thenReturn(Set.of("001"));
  controller=new WorkspaceController(db,users,mock(ApplicationEventPublisher.class));
 }
 void record(long id,String site){db.update("INSERT INTO workspace_record(id,company_id,author_id,site_id,kind,title,body,work_date,status,details_json) VALUES(?,1,1,?,'GENERAL',?,'본문','2026-10-21','COMPLETED','{}')",id,site,"기록"+id);}
 WorkspaceController.WorkInput input(long revision){return new WorkspaceController.WorkInput("GENERAL",null,null,"수정제목","수정본문",LocalDate.of(2026,10,21),"COMPLETED",null,null,revision);}
 WorkspaceController.ScheduleInput pm(LocalDate date,LocalDate due,Long revision){
  return new WorkspaceController.ScheduleInput("001","점검","내용",date.atStartOfDay(),date.atTime(23,59),"HOSPITAL",null,"PM",revision,due,true);
 }
 @Test void directPmClearsOnlyMatchingOverrideWhenCompleted(){
  db.update("INSERT INTO workspace_hospital_plan(company_id,site_id,pm_interval_months,pm_override) VALUES(1,'001',2,'2035-12-20')");
  var pending=new WorkspaceController.WorkInput("FIELD","001","PM","점검","내용",LocalDate.of(2035,12,16),"IN_PROGRESS",Map.of("completedPmDue","2035-12-20","completedPmSite","001"),null,null);
  tx.executeWithoutResult(t->controller.create(pending,auth));
  assertNotNull(db.queryForObject("SELECT pm_override FROM workspace_hospital_plan",LocalDate.class));
  var done=new WorkspaceController.WorkInput("FIELD","001","PM","점검","내용",pending.workDate(),"COMPLETED",Map.of(),null,1L);
  tx.executeWithoutResult(t->controller.update(1,done,auth));
  assertNull(db.queryForObject("SELECT pm_override FROM workspace_hospital_plan",LocalDate.class));
 }
 @Test void linkedPmLifecycle(){
  var due=LocalDate.of(2035,12,20);
  db.update("INSERT INTO workspace_hospital_plan(company_id,site_id,pm_interval_months,pm_override) VALUES(1,'001',2,?)",due);
  tx.executeWithoutResult(t->controller.schedule(pm(due.minusDays(2),due,null),auth));
  assertThrows(ConflictException.class,()->tx.executeWithoutResult(t->controller.schedule(pm(due,due,null),auth)));
  assertThrows(ConflictException.class,()->tx.executeWithoutResult(t->controller.schedule(pm(due,due.plusDays(1),null),auth)));
  tx.executeWithoutResult(t->controller.schedule(pm(due.plusYears(1),null,null),auth));
  tx.executeWithoutResult(t->controller.updateSchedule(1,pm(due.minusDays(3),due,1L),auth));
  var visible=controller.schedules(due.minusYears(1),due.minusYears(1),true,auth);
  assertEquals(1,visible.size());
  assertEquals(due.toString(),visible.get(0).get("pmDue"));
  tx.executeWithoutResult(t->controller.deleteSchedule(1,auth));
  assertEquals(due,db.queryForObject("SELECT pm_override FROM workspace_hospital_plan",LocalDate.class));
  long id=((Number)tx.execute(t->controller.schedule(pm(due.minusDays(1),due,null),auth)).get("id")).longValue();
  var work=new WorkspaceController.WorkInput("FIELD","001","PM","점검","내용",due.minusDays(1),"COMPLETED",Map.of("scheduleId",id),null,null);
  tx.executeWithoutResult(t->controller.create(work,auth));
  assertNull(db.queryForObject("SELECT pm_override FROM workspace_hospital_plan",LocalDate.class));
  assertEquals(1,controller.sources(null,auth).size());
  assertTrue(controller.sources(due.minusDays(1),auth).isEmpty());
  assertEquals(1,controller.schedules(null,null,auth).size());
 }
 @Test void directoryUsesAccountVisibilityBeforeFirstRender(){
  tx.executeWithoutResult(t->{
   db.execute("CREATE TEMPORARY TABLE company_site(company_id BIGINT,site_id VARCHAR(32),is_dashboard_visible BOOLEAN)");
   db.execute("CREATE TEMPORARY TABLE user_dashboard_hidden_site(user_id BIGINT,site_id VARCHAR(32))");
   db.execute("CREATE TEMPORARY TABLE site_profile(site_id VARCHAR(32),address TEXT,latitude DOUBLE,longitude DOUBLE)");
   db.execute("CREATE TEMPORARY TABLE workspace_asset(id BIGINT,company_id BIGINT,site_id VARCHAR(32),asset_type VARCHAR(20),status VARCHAR(20),model TEXT,name TEXT,metadata_json JSON)");
   db.execute("CREATE TEMPORARY TABLE workspace_hospital(id BIGINT,company_id BIGINT,site_id VARCHAR(32),name TEXT,monitoring_site_id VARCHAR(32))");
   db.update("INSERT INTO company_site VALUES(1,'001',TRUE),(1,'002',TRUE)");
   db.update("INSERT INTO user_dashboard_hidden_site VALUES(2,'001')");
   var rows=controller.hospitals(auth);
   assertEquals(1,rows.size());
   assertEquals(true,rows.get(0).get("monitoringVisible"));
   db.update("INSERT INTO user_dashboard_hidden_site VALUES(1,'001')");
   assertEquals(false,controller.hospitals(auth).get(0).get("monitoringVisible"));
   db.update("DELETE FROM user_dashboard_hidden_site");
   db.update("UPDATE company_site SET is_dashboard_visible=FALSE");
   assertEquals(false,controller.hospitals(auth).get(0).get("monitoringVisible"));
  });
 }
 @Test void preparationChangesUpdateParentAndRejectStaleWrites(){
  record(1,"001");
  db.update("UPDATE workspace_record SET details_json=JSON_OBJECT('prepItems',?,'other',7) WHERE id=1","필터\n공구");
  db.update("INSERT INTO workspace_preparation(id,record_id,company_id,author_id,site_id,content,done) VALUES(3,1,1,1,'001','필터',FALSE)");
  tx.executeWithoutResult(t->controller.editPreparation(3,new WorkspaceController.PreparationChange("필터","새 필터",false),auth));
  assertEquals("새 필터\n공구",db.queryForObject("SELECT JSON_UNQUOTE(JSON_EXTRACT(details_json,'$.prepItems')) FROM workspace_record WHERE id=1",String.class));
  assertThrows(ConflictException.class,()->tx.executeWithoutResult(t->controller.editPreparation(3,new WorkspaceController.PreparationChange("필터",null,true),auth)));
  tx.executeWithoutResult(t->controller.editPreparation(3,new WorkspaceController.PreparationChange("새 필터",null,true),auth));
  assertEquals("공구",db.queryForObject("SELECT JSON_UNQUOTE(JSON_EXTRACT(details_json,'$.prepItems')) FROM workspace_record WHERE id=1",String.class));
  assertEquals(3,db.queryForObject("SELECT revision FROM workspace_record WHERE id=1",Integer.class));
  assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM workspace_preparation",Integer.class));
 }
 @Test void preparationOwnershipAndCompanyBoundary(){
  db.update("INSERT INTO workspace_preparation(id,company_id,author_id,site_id,content,done) VALUES(3,1,2,'001','필터',FALSE),(4,2,1,'001','필터',FALSE)");
  var cmd=new WorkspaceController.PreparationChange("필터",null,true);
  assertThrows(ForbiddenException.class,()->controller.editPreparation(3,cmd,auth));
  assertThrows(NotFoundException.class,()->controller.editPreparation(4,cmd,auth));
 }
 @Test void oldRecordsRemainAddressableAndPaginationFiltersBeforeLimiting(){
  for(int i=1;i<=520;i++)record(i,i>510?"002":null);
  var calendar=controller.calendarRecords(LocalDate.of(2026,10,1),LocalDate.of(2026,10,31),auth);
  assertEquals(510,calendar.size());
  assertFalse(calendar.get(0).containsKey("detailsJson"));
  assertTrue(controller.calendarRecords(LocalDate.of(2026,11,1),LocalDate.of(2026,11,30),auth).isEmpty());
  assertEquals(510,controller.records(auth).size());assertEquals(1L,((Number)controller.record(1,auth).get("id")).longValue());
  var page=controller.searchRecords(1,20,"","ALL",false,false,auth);assertEquals(510L,page.get("total"));var rows=(List<?>)page.get("records");assertEquals(20,rows.size());
  var summary=controller.searchRecords(1,20,"","ALL",false,true,auth);
  assertEquals(page.get("total"),summary.get("total"));
  var items=(List<?>)summary.get("records");
  assertEquals(rows.size(),items.size());
  for(int i=0;i<rows.size();i++){
   var item=(java.util.Map<?,?>)items.get(i);
   assertEquals(((java.util.Map<?,?>)rows.get(i)).get("id"),item.get("id"));
   assertFalse(item.containsKey("detailsJson")||item.containsKey("body"));
  }
  assertThrows(NotFoundException.class,()->controller.record(520,auth));
  assertEquals(111L,controller.searchRecords(1,20,"기록1","ALL",false,false,auth).get("total"));
 }
 @Test void hospitalInitialsMatchBothSearchesWithinAccessScope(){
  db.update("UPDATE site SET name='일등병원'");
  record(1,"001");record(2,"002");
  db.update("INSERT INTO workspace_schedule(company_id,author_id,site_id,title,body,start_at,end_at) VALUES(1,1,'001','점검','','2030-01-01','2030-01-02'),(1,1,'002','점검','','2030-01-01','2030-01-02')");
  for(String term:List.of("ㅇㄷ","ㄷㅂ","ㅇㄷㅂㅇ","일등","ㅇ ㄷ")) {
   assertEquals(1L,controller.searchRecords(1,20,term,"ALL",false,false,auth).get("total"));
   assertEquals(1L,controller.searchSchedules(1,10,term,auth).get("total"));
  }
  assertEquals(0L,controller.searchSchedules(1,10,"ㅇㅂ",auth).get("total"));
 }
 @Test void scheduleSearchPaginatesAcrossPastAndFutureAndRestrictsAccessBeforeCounting(){
  for(int i=0;i<15;i++)db.update("INSERT INTO workspace_schedule(company_id,author_id,site_id,title,body,start_at,end_at) VALUES(1,1,'001',?,'검사 메모','2030-01-01','2030-01-02')","점검"+i);
  db.update("INSERT INTO workspace_schedule(company_id,author_id,site_id,title,body,start_at,end_at) VALUES(1,1,'001','과거점검','','2020-01-01','2020-01-02'),(1,1,NULL,'팀점검','','2031-01-01','2031-01-02'),(1,1,'002','비허용점검','','2032-01-01','2032-01-02'),(2,1,'001','다른회사점검','','2033-01-01','2033-01-02')");
  db.update("INSERT INTO workspace_schedule(company_id,author_id,site_id,title,body,start_at,end_at,deleted_at) VALUES(1,1,'001','삭제점검','','2034-01-01','2034-01-02',NOW())");
  var first=controller.searchSchedules(1,10,"점검",auth);assertEquals(17L,first.get("total"));assertEquals(10,((List<?>)first.get("schedules")).size());
  assertEquals(7,((List<?>)controller.searchSchedules(2,10,"점검",auth).get("schedules")).size());
  assertEquals(16L,controller.searchSchedules(1,10,"허용병원",auth).get("total"));
  assertEquals(15L,controller.searchSchedules(1,10,"검사 메모",auth).get("total"));
  assertEquals(0L,controller.searchSchedules(1,10,"%' OR 1=1 --",auth).get("total"));
  var clamped=controller.searchSchedules(0,-1,"점검",auth);assertEquals(1,clamped.get("page"));assertEquals(1,((List<?>)clamped.get("schedules")).size());
  var latest=(Map<?,?>)((List<?>)first.get("schedules")).get(0);assertEquals("팀점검",latest.get("title"));assertTrue(latest.get("startAt").toString().startsWith("2031"));
  var user=users.require(auth);when(users.allowedSiteIds(user)).thenReturn(Set.of());assertEquals(1L,controller.searchSchedules(1,10,"점검",auth).get("total"));
  assertThrows(BadRequestException.class,()->controller.searchSchedules(1,10,"가".repeat(201),auth));
 }
 @Test void futureDateWindowAndOverlappingSchedulesDoNotUseTodayCutoff(){
  record(1,"001");record(2,"001");db.update("UPDATE workspace_record SET work_date='2029-10-15' WHERE id=2");
  var future=controller.records(LocalDate.of(2029,4,1),LocalDate.of(2030,3,31),null,auth);assertEquals(1,future.size());assertEquals(2L,((Number)future.get(0).get("id")).longValue());assertEquals(1L,((Number)controller.record(1,auth).get("id")).longValue());
  db.update("INSERT INTO workspace_schedule(company_id,author_id,title,body,start_at,end_at) VALUES(1,1,'長期','','2029-03-01','2030-05-01')");assertEquals(1,controller.schedules(LocalDate.of(2029,4,1),LocalDate.of(2030,3,31),auth).size());
  assertThrows(BadRequestException.class,()->controller.records(LocalDate.of(2030,1,1),LocalDate.of(2029,1,1),null,auth));
 }
 @Test void inspectionCompletionIncludesRecordsOlderThanCalendarWindow(){
  record(1,"001");record(2,"001");db.update("UPDATE workspace_record SET service_type='PM',work_date='2020-01-15' WHERE id=1");db.update("UPDATE workspace_record SET service_type='PM',work_date='2030-01-15',status='IN_PROGRESS' WHERE id=2");
  var planning=new WorkspacePlanning(db,users,mock(ApplicationEventPublisher.class));var plans=(List<?>)planning.planning(auth).get("plans");assertEquals(1,plans.size());assertEquals("2020-01-15",((Map<?,?>)plans.get(0)).get("lastPmDate"));
  db.update("INSERT INTO workspace_hospital_plan(company_id,site_id,pm_interval_months,last_pm_date) VALUES(1,'001',2,'2021-01-01')");plans=(List<?>)planning.planning(auth).get("plans");assertEquals("2021-01-01",((Map<?,?>)plans.get(0)).get("lastPmDate"));
 }
 @Test void competingEditsCommitOnceAndKeepBeforeAfterHistory() throws Exception {
  record(1,null);var pool=Executors.newFixedThreadPool(2);var gate=new CountDownLatch(1);
  try{var tasks=new ArrayList<Future<Boolean>>();for(int i=0;i<2;i++)tasks.add(pool.submit(()->{gate.await();try{tx.executeWithoutResult(s->controller.update(1,input(1),auth));return true;}catch(ConflictException expected){return false;}}));gate.countDown();int success=0;for(var f:tasks)if(f.get(10,TimeUnit.SECONDS))success++;assertEquals(1,success);
   assertEquals(2L,db.queryForObject("SELECT revision FROM workspace_record WHERE id=1",Long.class));assertEquals(2,db.queryForObject("SELECT COUNT(*) FROM workspace_change_history",Integer.class));assertTrue(controller.recordHistory(1,auth).get(0).get("snapshotJson").toString().contains("수정본문"));
  }finally{pool.shutdownNow();}
 }
 @Test void scheduleEditsKeepLinkedRecordAndRejectHospitalChange(){
  record(1,"001");db.update("INSERT INTO workspace_schedule(id,company_id,author_id,site_id,title,body,start_at,end_at,target_kind,service_type) VALUES(1,1,1,'001','PM','','2026-10-21 09:00:00','2026-10-21 10:00:00','HOSPITAL','PM')");db.update("UPDATE workspace_record SET schedule_id=1 WHERE id=1");
  var i=new WorkspaceController.ScheduleInput("001","변경","내용",LocalDateTime.of(2026,10,22,9,0),LocalDateTime.of(2026,10,22,10,0),"HOSPITAL",null,"PM",1L);
  tx.executeWithoutResult(s->controller.updateSchedule(1,i,auth));assertEquals(1L,db.queryForObject("SELECT schedule_id FROM workspace_record WHERE id=1",Long.class));assertEquals(2L,db.queryForObject("SELECT revision FROM workspace_schedule WHERE id=1",Long.class));assertThrows(ConflictException.class,()->tx.executeWithoutResult(s->controller.updateSchedule(1,i,auth)));
  var other=new WorkspaceController.ScheduleInput(null,"변경","내용",i.startAt(),i.endAt(),"GENERAL","etc",null,2L);assertThrows(BadRequestException.class,()->tx.executeWithoutResult(s->controller.updateSchedule(1,other,auth)));assertEquals("001",db.queryForObject("SELECT site_id FROM workspace_schedule WHERE id=1",String.class));
  assertEquals(1,controller.schedules(LocalDate.of(2026,10,22),LocalDate.of(2026,10,22),auth).size());assertTrue(controller.schedules(LocalDate.of(2026,10,21),LocalDate.of(2026,10,21),auth).isEmpty());
 }
 @Test void combinedHistoryPagesDoNotLoseSameDayRecordsAndLegacyCalendarExcludesMigratedItems() throws Exception {
  var office=mock(com.pentaworks.monitoring.importedhistory.ImportedHospitalAssetsService.class);
  var mapper=new com.fasterxml.jackson.databind.ObjectMapper();
  var history=new WorkspaceHistoryController(db,users,office,mapper);
  var maintenance=new com.pentaworks.monitoring.importedhistory.ImportedHospitalAssetsResponse.Maintenance(99,"MRI",null,"CALL","이전콜",null,null,null,null,"2026-10-20",null,null,null,null,null,null,"COMPLETED",null,null,List.of());
  var snapshot=new com.pentaworks.monitoring.importedhistory.ImportedHospitalAssetsResponse(new com.pentaworks.monitoring.importedhistory.ImportedHospitalAssetsResponse.Site(1,"001","병원",null,null,null),List.of(),List.of(),List.of(maintenance),"now");
  db.update("INSERT INTO workspace_office_snapshot VALUES('001',1,?)",mapper.writeValueAsString(snapshot));
  db.update("INSERT INTO workspace_office_snapshot VALUES('002',2,?)",mapper.writeValueAsString(snapshot));
  for(int id=1;id<=25;id++)record(id,"001");
  var seen=new HashSet<Object>();
  for(int page=1;page<=3;page++) {
   var result=history.hospital("1",page,10,"all",auth);assertEquals(26L,result.get("total"));
   for(Object item:(List<?>)result.get("items"))assertTrue(seen.add(((Map<?,?>)item).get("key")));
  }
  assertEquals(26,seen.size());verifyNoInteractions(office);
  db.update("UPDATE workspace_record SET service_type='COLDHEAD',work_date='2025-01-01' WHERE id=1");
  var cold=history.hospital("1",1,10,"coldhead",auth);
  assertEquals(1L,cold.get("total"));assertEquals("new-1",((Map<?,?>)((List<?>)cold.get("items")).get(0)).get("key"));
  assertEquals(25L,history.hospital("1",1,10,"general",auth).get("total"));
  db.update("UPDATE workspace_record SET service_type='CALL',work_date='2026-10-20' WHERE id=1");
  var calendar=history.calendar(LocalDate.of(2026,10,1),LocalDate.of(2026,10,31),auth);assertEquals(1,((List<?>)calendar.get("items")).size());
  assertTrue(((List<?>)history.calendar(LocalDate.of(2027,1,1),LocalDate.of(2027,12,31),auth).get("items")).isEmpty());
  db.update("UPDATE workspace_record SET source_id='office:001:maintenance:99' WHERE id=1");assertTrue(((List<?>)history.calendar(LocalDate.of(2026,10,1),LocalDate.of(2026,10,31),auth).get("items")).isEmpty());
 }
 @Test void savingFromScheduleKeepsOnlyTheWorkRecord() {
  db.update("INSERT INTO workspace_schedule(id,company_id,author_id,title,body,start_at,end_at) VALUES(1,1,1,'일정','','2026-10-21','2026-10-22')");
  var details=Map.<String,Object>of("scheduleId",1);
  var work=new WorkspaceController.WorkInput("GENERAL",null,null,"작업","본문",LocalDate.of(2026,10,21),"COMPLETED",details,null,null);
  assertThrows(IllegalStateException.class,()->tx.executeWithoutResult(status->{
   controller.create(work,auth);
   throw new IllegalStateException("Abort save");
  }));
  assertEquals(1,controller.schedules(null,null,auth).size());
  var saved=tx.execute(status->controller.create(work,auth));
  long id=((Number)saved.get("id")).longValue();
  assertEquals(1L,((Number)controller.record(id,auth).get("scheduleId")).longValue());
  assertTrue(controller.schedules(null,null,auth).isEmpty());
  assertEquals(0L,controller.searchSchedules(1,20,"",auth).get("total"));
  assertThrows(BadRequestException.class,()->tx.execute(status->controller.create(work,auth)));
  var edit=new WorkspaceController.WorkInput("GENERAL",null,null,"수정","본문",work.workDate(),"COMPLETED",details,null,1L);
  tx.execute(status->controller.update(id,edit,auth));
 }
 @Test void migrationArchivesOnlySchedulesWithExistingLinkedWork() {
  db.update("INSERT INTO workspace_schedule(id,company_id,author_id,site_id,title,body,start_at,end_at) VALUES(1,1,1,'001','점검','','2026-10-21','2026-10-22'),(2,1,1,'001','점검','','2026-10-21','2026-10-22')");
  record(1,"001");
  db.update("UPDATE workspace_record SET schedule_id=1 WHERE id=1");
  new org.springframework.jdbc.datasource.init.ResourceDatabasePopulator(
      new org.springframework.core.io.ClassPathResource("db/migration/V64__archive_schedules_with_work_records.sql")).execute(db.getDataSource());
  var schedules=controller.schedules(null,null,auth);
  assertEquals(1,schedules.size());
  assertEquals(2L,((Number)schedules.get(0).get("id")).longValue());
  assertEquals(1L,((Number)controller.record(1,auth).get("scheduleId")).longValue());
 }
 @Test void scheduleReturnsOnlyVisibleLinkedRecordsFromSameCompany() {
  db.update("INSERT INTO workspace_schedule(id,company_id,author_id,title,body,start_at,end_at) VALUES(1,1,1,'일정','','2026-10-21','2026-10-22')");
  record(1,"001");record(2,"002");record(3,"001");
  db.update("UPDATE workspace_record SET schedule_id=1");db.update("UPDATE workspace_record SET company_id=2 WHERE id=3");
  var rows=controller.schedules(LocalDate.of(2026,10,21),LocalDate.of(2026,10,21),auth);
  var linked=(List<?>)rows.get(0).get("linkedRecords");assertEquals(1,linked.size());assertEquals(1L,((Number)((Map<?,?>)linked.get(0)).get("id")).longValue());
 }

}
