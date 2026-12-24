package com.pentaworks.monitoring.calendar;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.pentaworks.monitoring.auth.CurrentUserService;
import com.pentaworks.monitoring.auth.CurrentUserService.CurrentUser;
import com.pentaworks.monitoring.common.*;
import java.util.*;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.springframework.mock.http.client.MockClientHttpRequest;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.client.RestClient;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.client.ExpectedCount.manyTimes;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

@EnabledIfEnvironmentVariable(named="CALENDAR_TWO_WAY_DB",matches="jdbc:mariadb://127\\.0\\.0\\.1:13429/mreyes_calendar_qa")
class CalendarTwoWayDatabaseTest {
    final ObjectMapper json=new ObjectMapper();
    final CurrentUserService users=mock(CurrentUserService.class);
    final ApplicationEventPublisher changes=mock(ApplicationEventPublisher.class);
    final CurrentUser admin=new CurrentUser(12,1,"qa@test","QA","SUPER_ADMIN","ACTIVE");
    final Map<String,ObjectNode> events=new LinkedHashMap<>();
    JdbcTemplate db;
    TransactionTemplate tx;
    GoogleCalendarSync sync;
    CalendarHistory history;
    int version;
    String watchChannel,watchToken;
    int registrations;
    boolean rejectWatch;

    @BeforeEach void setup() throws Exception {
        var ds=new DriverManagerDataSource(System.getenv("CALENDAR_TWO_WAY_DB"),"root","");
        db=new JdbcTemplate(ds);
        var manager=new DataSourceTransactionManager(ds);
        tx=new TransactionTemplate(manager);
        for(String name:List.of("calendar_change_history","calendar_event_mapping","calendar_oauth_state","user_calendar_connection",
            "workspace_asset_history","workspace_asset","workspace_photo","workspace_preparation","workspace_hospital_plan",
            "workspace_change_history","workspace_record","workspace_schedule","workspace_hospital","site","site_profile","app_user","company"))
            db.execute("DROP TABLE IF EXISTS "+name);
        db.execute("CREATE TABLE company(id BIGINT UNSIGNED PRIMARY KEY,status VARCHAR(20))");
        db.execute("CREATE TABLE app_user(id BIGINT UNSIGNED PRIMARY KEY,company_id BIGINT UNSIGNED,email VARCHAR(100),name VARCHAR(100),role VARCHAR(20),status VARCHAR(20))");
        db.execute("CREATE TABLE site(site VARCHAR(32),name VARCHAR(100))");
        db.execute("CREATE TABLE site_profile(site_id VARCHAR(32),address TEXT)");
        db.execute("CREATE TABLE workspace_hospital(company_id BIGINT,site_id VARCHAR(32),name VARCHAR(100))");
        for(String file:List.of("V38__workspace_records_and_schedule","V39__workspace_service_forms_and_photos",
            "V40__workspace_legacy_plan_baselines","V41__workspace_assets","V48__user_calendar_connection",
            "V49__calendar_connection_result","V50__calendar_schedule_sync","V51__calendar_all_entry_mapping",
            "V56__workspace_revisions_and_history","V67__calendar_two_way","V69__link_pm_schedule","V70__calendar_watch")) {
            var sql=new ClassPathResource("db/migration/"+file+".sql").getContentAsString(StandardCharsets.UTF_8);
            for(String line:sql.split(";")) if(!line.isBlank()) db.execute(line);
        }
        db.execute("ALTER TABLE workspace_schedule ADD target_kind VARCHAR(20),ADD personal_kind VARCHAR(24),ADD service_type VARCHAR(24)");
        db.execute("ALTER TABLE workspace_record ADD counts_as_pm BOOLEAN DEFAULT FALSE,ADD acr_kind VARCHAR(20)");
        db.execute("ALTER TABLE workspace_record ADD schedule_id BIGINT");
        migrateHistory();
        db.execute("INSERT INTO company VALUES(1,'ACTIVE')");
        db.execute("INSERT INTO app_user VALUES(12,1,'qa@test','QA','SUPER_ADMIN','ACTIVE')");
        db.execute("INSERT INTO workspace_hospital VALUES(1,'001','병원')");
        db.execute("INSERT INTO workspace_record(company_id,author_id,site_id,kind,service_type,title,body,work_date,status) VALUES(1,12,'001','FIELD','PM','점검','메모','2026-10-19','COMPLETED')");
        when(users.require(null)).thenReturn(admin);
        when(users.allowedSiteIds(admin)).thenReturn(Set.of("001"));
        history=new CalendarHistory(db,users,changes);
        var controller=new GoogleCalendarController(db,users,changes);
        String secret=Base64.getEncoder().encodeToString(new byte[32]);
        ReflectionTestUtils.setField(controller,"encryptionKey",secret);
        String refresh=ReflectionTestUtils.invokeMethod(controller,"encrypt","test");
        db.update("INSERT INTO user_calendar_connection(company_id,user_id,status,calendar_id,refresh_token_encrypted,inbound_since) VALUES(1,12,'CONNECTED','test',?,'2026-01-01')",refresh);
        sync=new GoogleCalendarSync(db,users,manager,json);
        ReflectionTestUtils.setField(sync,"changes",changes);
        ReflectionTestUtils.setField(sync,"encryptionKey",secret);
        ReflectionTestUtils.setField(sync,"clientId","local");
        ReflectionTestUtils.setField(sync,"clientSecret","local");
        ReflectionTestUtils.setField(sync,"publicBase","https://example.invalid");
        var builder=RestClient.builder();
        var server=MockRestServiceServer.bindTo(builder).build();
        server.expect(manyTimes(),request->{}).andRespond(request->{
            String path=request.getURI().getPath(), id=path.substring(path.lastIndexOf('/')+1);
            Object response;
            if(path.endsWith("/token")) response=Map.of("access_token","test");
            else if(path.endsWith("/events/watch")) {
                registrations++;
                if(rejectWatch) return org.springframework.test.web.client.response.MockRestResponseCreators
                    .withServerError().createResponse(request);
                var body=json.readTree(((MockClientHttpRequest)request).getBodyAsBytes());
                assertEquals("https://example.invalid"+CalendarWatch.PATH,body.required("address").asText());
                watchChannel=body.required("id").asText();
                watchToken=body.required("token").asText();
                response=Map.of("id",watchChannel,"resourceId","resource","expiration",String.valueOf(System.currentTimeMillis()+604800000L));
            }
            else if(request.getMethod()==HttpMethod.GET) response=Map.of("items",events.values(),"nextSyncToken","cursor");
            else if(request.getMethod()==HttpMethod.DELETE) { events.remove(id); response=Map.of(); }
            else {
                var event=(ObjectNode)json.readTree(((MockClientHttpRequest)request).getBodyAsBytes());
                if(request.getMethod()==HttpMethod.POST) id=event.required("id").asText();
                else assertEquals(events.get(id).get("etag").asText(),request.getHeaders().getFirst("If-Match"));
                event.put("id",id).put("status","confirmed").put("etag","v"+(++version));
                events.put(id,event);response=event;
            }
            return withSuccess(json.writeValueAsString(response),MediaType.APPLICATION_JSON).createResponse(request);
        });
        ReflectionTestUtils.setField(sync,"http",builder.build());
        runSync();
    }
    void runSync() {
        if(!sync.sync(1)) fail("sync error "+db.queryForObject("SELECT sync_error_code FROM user_calendar_connection",String.class));
    }
    String eventId(String key) { return db.queryForObject("SELECT google_event_id FROM calendar_event_mapping WHERE source_key=?",String.class,key); }
    long latest() { return ((Number)history.history(null,0).get(0).get("id")).longValue(); }
    void restore(long id) { tx.executeWithoutResult(s->history.restore(null,id)); }

    @Test void onlyLinkedPmReplacesDeadlineAndDeletionRestoresIt() {
        String key="due:001:pm";
        String prior=eventId(key);
        db.update("INSERT INTO workspace_schedule(company_id,author_id,site_id,title,body,start_at,end_at,target_kind,service_type) VALUES(1,12,'001','점검','메모','2035-12-21','2035-12-22','HOSPITAL','PM')");
        runSync();
        assertTrue(events.containsKey(prior));
        db.update("UPDATE workspace_schedule SET pm_due='2026-12-19'");
        runSync();
        assertFalse(events.containsKey(prior));
        assertTrue(events.containsKey(eventId("schedule:1")));
        db.update("UPDATE workspace_schedule SET deleted_at=NOW()");
        runSync();
        assertTrue(events.containsKey(eventId(key)));
        assertFalse(events.containsKey(eventId("schedule:1")));
    }

    @Test void repeatedEnablePreservesCursorAndSyncStatus() {
        var controller=new GoogleCalendarController(db,users,changes);
        ReflectionTestUtils.setField(controller,"syncEnabled",true);
        ReflectionTestUtils.setField(controller,"sync",sync);
        assertTrue(sync.sync(1));
        controller.direction(null,new GoogleCalendarController.Direction(true));
        assertEquals("cursor",db.queryForObject("SELECT sync_token FROM user_calendar_connection",String.class));
        assertEquals(false,controller.status(null).get("syncing"));
        controller.direction(null,new GoogleCalendarController.Direction(false));
        assertEquals(false,controller.status(null).get("ready"));
        controller.direction(null,new GoogleCalendarController.Direction(true));
        assertEquals(true,controller.status(null).get("twoWay"));
        assertTrue(sync.sync(1));
        assertEquals(true,controller.status(null).get("ready"));
    }

    @Test void deleteRestoreAndRejectStaleOrUnauthorizedReplay() {
        String old=eventId("record:1");
        events.put(old,json.createObjectNode().put("id",old).put("status","cancelled"));
        runSync();
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM workspace_record WHERE deleted_at IS NULL",Integer.class));
        long change=latest();
        when(users.require(null)).thenReturn(new CurrentUser(13,1,"user@test","User","ADMIN","ACTIVE"));
        assertThrows(ForbiddenException.class,()->restore(change));
        assertThrows(ForbiddenException.class,()->history.history(null,0));
        when(users.require(null)).thenReturn(new CurrentUser(14,2,"other@test","Other","SUPER_ADMIN","ACTIVE"));
        assertThrows(NotFoundException.class,()->restore(change));
        when(users.require(null)).thenReturn(admin);
        restore(change);
        assertThrows(ConflictException.class,()->restore(change));
        runSync();
        assertNotEquals(old,eventId("record:1"));
        assertEquals(2,history.history(null,0).size());
        assertEquals(2,events.values().stream().filter(e->!"cancelled".equals(e.path("status").asText())).count());
    }

    @Test void moveDueAndRecordAndUndo() {
        var due=events.get(eventId("due:001:pm"));
        due.put("etag","moved").putObject("start").put("date","2026-12-25");
        runSync();
        assertEquals("2026-12-25",db.queryForObject("SELECT pm_override FROM workspace_hospital_plan",String.class));
        restore(latest());runSync();
        assertNull(db.queryForObject("SELECT pm_override FROM workspace_hospital_plan",String.class));
        var record=events.get(eventId("record:1"));
        record.put("etag","edited").put("summary","다른 제목").put("description","새 메모");
        record.putObject("start").put("date","2026-10-18");
        runSync();runSync();
        assertEquals("다른 제목 새 메모 2026-10-18",db.queryForObject("SELECT CONCAT_WS(' ',title,body,work_date) FROM workspace_record",String.class));
        assertEquals(3,history.history(null,0).size());
        restore(latest());
        assertEquals("점검",db.queryForObject("SELECT title FROM workspace_record",String.class));
    }

    @Test void importStandaloneOnceAndProtectConcurrentWebChanges() {
        var event=json.createObjectNode().put("id","abc").put("etag","new").put("created","2026-12-10T00:00:00Z").put("summary","회의").put("status","confirmed");
        event.putObject("organizer").put("self",true);
        event.putObject("start").put("dateTime","2026-12-10T01:00:00Z");
        event.putObject("end").put("dateTime","2026-12-10T02:00:00Z");
        events.put("abc",event);
        db.update("UPDATE workspace_record SET title='웹 수정',revision=revision+1");
        events.get(eventId("record:1")).put("status","cancelled");
        runSync();runSync();
        assertEquals(1,db.queryForObject("SELECT COUNT(*) FROM workspace_schedule",Integer.class));
        assertEquals(10,db.queryForObject("SELECT HOUR(start_at) FROM workspace_schedule",Integer.class));
        assertEquals("웹 수정",db.queryForObject("SELECT title FROM workspace_record WHERE deleted_at IS NULL",String.class));
    }

    @Test void webDeletionRetainsPhotosAndPreparationsAndRestoresSameRow() {
        db.update("INSERT INTO workspace_preparation(company_id,author_id,site_id,record_id,content) VALUES(1,12,'001',1,'준비물')");
        db.update("INSERT INTO workspace_photo(company_id,author_id,record_id,original_name,mime_type,image_data,byte_size,width_px,height_px) VALUES(1,12,1,'a.jpg','image/jpeg',0x01,1,1,1)");
        var workspace=new com.pentaworks.monitoring.workspace.WorkspaceController(db,users,changes);
        tx.executeWithoutResult(s->workspace.delete(1,null));
        runSync();
        assertTrue(events.isEmpty());
        assertEquals("WEB",history.history(null,0).get(0).get("origin"));
        restore(latest());runSync();
        assertEquals(2,events.size());
        assertEquals(1,db.queryForObject("SELECT COUNT(*) FROM workspace_record r JOIN workspace_photo p ON p.record_id=r.id JOIN workspace_preparation w ON w.record_id=r.id WHERE r.id=1 AND r.deleted_at IS NULL",Integer.class));
    }

    @Test void deletingAnOverrideRestoresAutomaticDueAndCanBeUndone() {
        db.update("INSERT INTO workspace_hospital_plan(company_id,site_id,pm_override) VALUES(1,'001','2026-12-22')");
        runSync();
        events.get(eventId("due:001:pm")).put("status","cancelled");
        runSync();
        assertEquals("2026-12-19",events.get(eventId("due:001:pm")).at("/start/date").asText());
        long deleted=latest();
        events.get(eventId("due:001:pm")).put("status","cancelled");
        runSync();
        assertEquals("RECREATE",history.history(null,0).get(0).get("operation"));
        restore(deleted);runSync();
        assertEquals("2026-12-22",events.get(eventId("due:001:pm")).at("/start/date").asText());
    }

    @Test void initialSyncDoesNotImportExistingDeletions() {
        db.update("UPDATE user_calendar_connection SET sync_token=NULL");
        events.get(eventId("record:1")).put("status","cancelled");
        runSync();
        assertEquals(1,db.queryForObject("SELECT COUNT(*) FROM workspace_record WHERE deleted_at IS NULL",Integer.class));
        assertTrue(history.history(null,0).isEmpty());
    }

    @Test void allDayScheduleMoveDeleteAndRestore() {
        db.update("INSERT INTO workspace_schedule(company_id,author_id,title,body,start_at,end_at,target_kind) VALUES(1,12,'회의','안건','2026-12-21 10:00:00','2026-12-21 11:00:00','GENERAL')");
        runSync();
        var schedule=events.get(eventId("schedule:1"));
        schedule.put("etag","moved").put("summary","[일정] 연말 회의");
        schedule.putObject("start").put("date","2026-12-22");
        schedule.putObject("end").put("date","2026-12-24");
        runSync();
        assertEquals("연말 회의",db.queryForObject("SELECT title FROM workspace_schedule",String.class));
        assertEquals("2026-12-23 23:59:59",db.queryForObject("SELECT DATE_FORMAT(end_at,'%Y-%m-%d %H:%i:%s') FROM workspace_schedule",String.class));
        events.get(eventId("schedule:1")).put("status","cancelled");
        runSync();
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM workspace_schedule WHERE deleted_at IS NULL",Integer.class));
        restore(latest());runSync();
        assertEquals("2026-12-24",events.get(eventId("schedule:1")).at("/end/date").asText());
    }

    @Test void enablingInboundDoesNotRewriteExistingEvents() {
        db.update("UPDATE user_calendar_connection SET sync_token=NULL");
        db.update("UPDATE calendar_event_mapping SET google_etag=NULL");
        int original=version;
        runSync();
        assertEquals(original,version);
        assertEquals(2,db.queryForObject("SELECT COUNT(*) FROM calendar_event_mapping WHERE google_etag IS NOT NULL",Integer.class));
        assertTrue(history.history(null,0).isEmpty());
    }

    void migrateHistory() throws Exception {
        var sql=new ClassPathResource("db/migration/V68__calendar_history_search.sql").getContentAsString(StandardCharsets.UTF_8);
        for(String line:sql.split(";")) if(!line.isBlank()) db.execute(line);
    }
    Map<String,Object> find(String q,boolean trash) {
        return history.search(null,q,"","","",null,null,trash,1);
    }
    @Test void historicalDeletesCanBeFoundEditedAndRestoredWithoutResurrectingConversions() throws Exception {
        db.execute("ALTER TABLE calendar_change_history DROP INDEX ix_calendar_history_time,DROP COLUMN trashed_at,DROP COLUMN trashed_by");
        db.update("INSERT INTO workspace_schedule(company_id,author_id,title,body,start_at,end_at,deleted_at) VALUES(1,12,'방문','지난 일정','2020-01-03','2020-01-04','2020-02-01'),(1,12,'전환된 일정','메모','2020-01-03','2020-01-04','2020-02-01')");
        db.update("UPDATE workspace_record SET deleted_at='2020-02-02',schedule_id=2");
        migrateHistory();
        assertEquals(2L,find("",false).get("total"));
        assertEquals(0L,find("전환된",false).get("total"));
        assertEquals(1L,find("병원",false).get("total"));
        assertEquals(1L,find("ㅂㅇ",false).get("total"));
        assertEquals(1L,history.search(null,"지난 일정","schedule","DELETE","LEGACY",java.time.LocalDate.parse("2020-02-01"),java.time.LocalDate.parse("2020-02-01"),false,1).get("total"));
        var rows=history.history(null,0);
        for(var item:rows) {
            long id=((Number)item.get("id")).longValue();
            if(item.get("sourceKey").equals("schedule:1")) restore(id);
            else tx.executeWithoutResult(s->history.restoreEdited(null,id,new CalendarHistory.Edit("수정 복구","메모","2020-01-03",null)));
        }
        assertEquals("수정 복구",db.queryForObject("SELECT title FROM workspace_record WHERE deleted_at IS NULL",String.class));
        assertEquals(1,db.queryForObject("SELECT COUNT(*) FROM workspace_schedule WHERE deleted_at IS NULL",Integer.class));
    }
    @Test void paginationSearchAndTrashNeverChangeSourceAndRequireCompanyAdmin() {
        var before=CalendarHistory.lock(db,admin,"record:1");
        for(int i=0;i<25;i++) CalendarHistory.log(db,admin,"record:1","WEB","UPDATE",
            before.edited("복구대상"+i,"내용",before.start(),null),before,null);
        assertEquals(25L,find("복구대상",false).get("total"));
        assertEquals(5,((List<?>)history.search(null,"","record","","WEB",null,null,false,2).get("items")).size());
        assertEquals(1L,find("복구대상0",false).get("total"));
        long id=latest();
        history.trash(null,id,new CalendarHistory.Trash(true));
        assertEquals(24L,find("",false).get("total"));
        assertEquals(1L,find("",true).get("total"));
        assertThrows(NotFoundException.class,()->restore(id));
        assertEquals(before,CalendarHistory.lock(db,admin,"record:1"));
        when(users.require(null)).thenReturn(new CurrentUser(13,2,"a@test","X","SUPER_ADMIN","ACTIVE"));
        assertEquals(0L,find("",true).get("total"));
        assertThrows(NotFoundException.class,()->history.trash(null,id,new CalendarHistory.Trash(false)));
        when(users.require(null)).thenReturn(new CurrentUser(14,1,"b@test","Y","ADMIN","ACTIVE"));
        assertThrows(ForbiddenException.class,()->find("",true));
        assertThrows(ForbiddenException.class,()->history.trash(null,id,new CalendarHistory.Trash(false)));
        when(users.require(null)).thenReturn(admin);
        history.trash(null,id,new CalendarHistory.Trash(false));
        restore(id);
        assertEquals("복구대상24",CalendarHistory.lock(db,admin,"record:1").title());
    }

    @Test void watchAuthenticatesCoalescesAndRenews() {
        runSync();
        assertEquals(1,registrations);
        var queue=new ArrayList<Runnable>();
        var webhook=new CalendarWebhook(db,new CalendarSyncDispatch(db,sync,queue::add,true));
        var h=new org.springframework.http.HttpHeaders();
        h.set("X-Goog-Channel-ID",watchChannel);
        h.set("X-Goog-Resource-ID","resource");
        h.set("X-Goog-Channel-Token","x".repeat(72));
        h.set("X-Goog-Message-Number","2");
        h.set("X-Goog-Resource-State","exists");
        webhook.receive(h);
        assertTrue(queue.isEmpty());
        h.set("X-Goog-Channel-Token",watchToken);
        webhook.receive(h);
        h.set("X-Goog-Message-Number","4");
        webhook.receive(h);
        assertEquals(1,queue.size());
        queue.remove(0).run();
        webhook.receive(h);
        assertTrue(queue.isEmpty());
        db.update("UPDATE user_calendar_connection SET watch_expiry_ms=1");
        runSync();
        assertEquals(2,registrations);
        h.set("X-Goog-Message-Number","5");
        webhook.receive(h);
        assertTrue(queue.isEmpty());
        h.set("X-Goog-Channel-ID",watchChannel);
        h.set("X-Goog-Channel-Token",watchToken);
        db.update("UPDATE user_calendar_connection SET inbound_since=NULL");
        webhook.receive(h);
        assertTrue(queue.isEmpty());
    }

    @Test void failedWatchDoesNotBlockPolling() {
        rejectWatch=true;
        db.update("UPDATE user_calendar_connection SET watch_expiry_ms=0,sync_token=NULL");
        runSync();
        runSync();
        assertEquals(2,registrations);
        assertEquals("cursor",db.queryForObject("SELECT sync_token FROM user_calendar_connection",String.class));
    }
}
