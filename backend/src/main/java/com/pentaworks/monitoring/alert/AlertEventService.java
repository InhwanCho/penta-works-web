package com.pentaworks.monitoring.alert;

import com.pentaworks.monitoring.common.WaterChiller;

import com.pentaworks.monitoring.common.HospitalSearch;
import com.pentaworks.monitoring.config.ApiPerformance;
import com.pentaworks.monitoring.admin.AuditService;
import com.pentaworks.monitoring.auth.CurrentUserService;
import com.pentaworks.monitoring.auth.CurrentUserService.CurrentUser;
import com.pentaworks.monitoring.common.NotFoundException;
import com.pentaworks.monitoring.common.BadRequestException;
import com.pentaworks.monitoring.common.ForbiddenException;
import com.pentaworks.monitoring.dashboard.DashboardService;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AlertEventService {
    private final JdbcTemplate jdbcTemplate;
    private final CurrentUserService currentUsers;
    private final AuditService audit;
    private final com.pentaworks.monitoring.company.CompanyMetricService companyMetrics;

    public AlertEventService(JdbcTemplate jdbcTemplate, CurrentUserService currentUsers, AuditService audit) {
        this(jdbcTemplate, currentUsers, audit, null);
    }

    @org.springframework.beans.factory.annotation.Autowired
    public AlertEventService(JdbcTemplate jdbcTemplate, CurrentUserService currentUsers, AuditService audit,
                             com.pentaworks.monitoring.company.CompanyMetricService companyMetrics) {
        this.companyMetrics = companyMetrics;
        this.jdbcTemplate = jdbcTemplate;
        this.currentUsers = currentUsers;
        this.audit = audit;
    }

    public record SnoozeView(String siteId, String metricKey, String eventType, Instant until) {}

    public List<SnoozeView> snoozes(CurrentUser actor) {
        var allowed = currentUsers.allowedSiteIds(actor);
        return jdbcTemplate.query("""
            SELECT r.site_id,r.metric_key,z.event_type,z.until_at FROM alert_snooze z
            JOIN alert_rule r ON r.id=z.rule_id
            WHERE r.user_id=? AND z.until_at>CURRENT_TIMESTAMP(6)
            """, (rs,n)->new SnoozeView(rs.getString(1),rs.getString(2),rs.getString(3),rs.getTimestamp(4).toInstant()),actor.id())
            .stream().filter(z->allowed.contains(z.siteId())).toList();
    }

    @Transactional
    public void snooze(CurrentUser actor, long eventId, Instant until) {
        requireEventAccess(eventId,actor);
        if (until != null && (!until.isAfter(Instant.now()) || until.isAfter(Instant.now().plus(Duration.ofDays(7)))))
            throw new BadRequestException("현재 이후부터 7일 이내의 시간을 지정해주세요.");
        if (until == null) {
            jdbcTemplate.update("DELETE z FROM alert_snooze z JOIN alert_event e ON e.rule_id=z.rule_id AND e.event_type=z.event_type WHERE e.id=?",eventId);
        } else {
            jdbcTemplate.update("""
                INSERT INTO alert_snooze(rule_id,event_type,until_at)
                SELECT rule_id,event_type,? FROM alert_event WHERE id=? AND event_type<>'RECOVERY'
                ON DUPLICATE KEY UPDATE until_at=VALUES(until_at)
                """,Timestamp.from(until),eventId);
        }
        audit.record(actor,"ALERT_SNOOZE_UPDATED","ALERT_EVENT",Long.toString(eventId),Map.of("until",until==null?"RESUMED":until.toString()));
    }

    public boolean isSnoozed(long eventId) {
        return Boolean.TRUE.equals(jdbcTemplate.query("""
            SELECT 1 FROM alert_event e JOIN alert_snooze z
              ON z.rule_id=e.rule_id AND z.event_type=e.event_type
            WHERE e.id=? AND z.until_at>CURRENT_TIMESTAMP(6)
            """,rs->{ return rs.next(); },eventId));
    }

    public boolean airCooled(String siteId) {
        return Boolean.TRUE.equals(jdbcTemplate.query("SELECT air_cooled FROM site_cooling_config WHERE site_id=?", rs->rs.next()?rs.getBoolean(1):false, siteId));
    }

    public Map<String, Boolean> coolingTypes(CurrentUser actor) {
        var allowed = currentUsers.allowedSiteIds(actor);
        Map<String, Boolean> values = new java.util.HashMap<>();
        jdbcTemplate.query("SELECT site_id,air_cooled FROM site_cooling_config", (org.springframework.jdbc.core.RowCallbackHandler) rs->{if(allowed.contains(rs.getString(1))) values.put(rs.getString(1),rs.getBoolean(2));});
        return values;
    }

    @Transactional
    public void saveCoolingType(CurrentUser actor, String siteId, boolean airCooled) {
        if (!"PLATFORM_ADMIN".equals(actor.role())) throw new ForbiddenException("플랫폼 관리자만 병원 냉각 방식을 변경할 수 있습니다.");
        currentUsers.requireSiteAccess(actor,siteId);
        jdbcTemplate.update("INSERT INTO site_cooling_config(site_id,air_cooled,updated_by) VALUES(?,?,?) ON DUPLICATE KEY UPDATE air_cooled=VALUES(air_cooled),updated_by=VALUES(updated_by),updated_at=CURRENT_TIMESTAMP(6)",siteId,airCooled,actor.id());
        if(airCooled) {
            jdbcTemplate.update("UPDATE alert_event e JOIN alert_rule r ON r.id=e.rule_id SET e.recovered_at=CURRENT_TIMESTAMP(6) WHERE r.site_id=? AND r.metric_key='__cold_chiller__' AND e.recovered_at IS NULL",siteId);
            jdbcTemplate.update("DELETE p FROM alert_pending_state p JOIN alert_rule r ON r.id=p.rule_id WHERE r.site_id=? AND r.metric_key='__cold_chiller__'",siteId);
            jdbcTemplate.update("UPDATE alert_rule SET is_enabled=FALSE WHERE site_id=? AND metric_key='__cold_chiller__'",siteId);
        }
        audit.record(actor,"SITE_COOLING_TYPE_UPDATED","SITE",siteId,java.util.Map.of("airCooled",airCooled));
    }

    public List<Transition> notificationTransitions(long userId, List<Transition> transitions) {
        if (companyMetrics == null || transitions.isEmpty()) return transitions;
        Long companyId = jdbcTemplate.queryForObject("SELECT company_id FROM app_user WHERE id=?", Long.class, userId);
        var metrics = companyMetrics.metrics(companyId);
        return transitions.stream().map(event -> {
            var metric = metrics.stream().filter(item -> item.key().equals(event.metricKey())).findFirst().orElse(null);
            if (metric == null) return event;
            boolean missing = "METRIC_MISSING".equals(event.eventType());
            return new Transition(event.eventId(), event.siteId(), event.siteName(), event.metricKey(),
                metric.displayName() + (missing ? " 측정 누락" : ""),
                missing ? "회" : metric.unit(), event.eventType(), event.value(), event.min(), event.max(), event.message());
        }).toList();
    }

    public List<AlertEventSummary> events(Set<String> allowedSiteIds, int requestedLimit, long actorId) {
        return events(allowedSiteIds, requestedLimit, actorId, null);
    }

    private List<AlertEventSummary> events(Set<String> allowedSiteIds, int requestedLimit, long actorId, Long eventId) {
        return queryEvents(allowedSiteIds, requestedLimit, actorId, eventId, "", List.of(), 0);
    }

    private List<AlertEventSummary> queryEvents(Set<String> allowedSiteIds, int requestedLimit, long actorId, Long eventId, String conditions, List<Object> filters, int offset) {
        if (allowedSiteIds.isEmpty()) return List.of();
        int limit = Math.min(Math.max(requestedLimit, 1), 500);
        String placeholders = String.join(",", Collections.nCopies(allowedSiteIds.size(), "?"));
        List<Object> args = new ArrayList<>();
        args.add(actorId);
        args.addAll(allowedSiteIds);
        args.add(actorId);
        if (eventId != null) args.add(eventId);
        args.addAll(filters);
        args.add(limit);
        args.add(offset);
        return jdbcTemplate.query("""
            SELECT e.id,e.site_id,s.name,r.metric_key,e.event_type,e.severity,e.measured_value,
                   e.threshold_min AS min_value,e.threshold_max AS max_value,
                   e.message,e.delivery_status,e.occurred_at,
                   ack.acknowledged_at,e.recovered_at,e.last_notified_at,e.notification_count,
                   CASE WHEN e.delivery_batch_id IS NULL AND e.delivery_status='FAILED'
                        THEN '기존 전송에 실패했습니다. 수신 채널 설정을 확인해주세요.'
                        ELSE e.delivery_error END AS safe_delivery_error
              FROM alert_event e
              JOIN alert_rule r ON r.id=e.rule_id
              LEFT JOIN site s ON s.site=e.site_id
              LEFT JOIN alert_event_acknowledgement ack ON ack.event_id=e.id AND ack.user_id=?
             WHERE e.event_type<>'RECOVERY' AND e.site_id IN (%s) AND r.user_id=?
               %s
             ORDER BY e.occurred_at DESC,e.id DESC LIMIT ? OFFSET ?
            """.formatted(placeholders, (eventId == null ? "" : "AND e.id=?") + conditions), (rs, row) -> new AlertEventSummary(
                rs.getLong("id"), rs.getString("site_id"), rs.getString("name"), rs.getString("metric_key"),
                rs.getString("event_type"), rs.getString("severity"), number(rs.getObject("measured_value")),
                number(rs.getObject("min_value")), number(rs.getObject("max_value")), WaterChiller.display(rs.getString("message")),
                rs.getString("delivery_status"), instant(rs.getTimestamp("occurred_at")),
                instant(rs.getTimestamp("acknowledged_at")), instant(rs.getTimestamp("recovered_at")),
                rs.getString("safe_delivery_error"), instant(rs.getTimestamp("last_notified_at")), rs.getInt("notification_count")),
            args.toArray());
    }

    public record EventPage(List<AlertEventSummary> events, long total, int page, int size, Map<String,Long> counts) {}

    public EventPage search(Set<String> allowedSiteIds, long actorId, int page, int size,
                            String keyword, String siteId, String status, String kind, Instant from, Instant to) {
        if (page < 1 || size < 1 || size > 100 || page > 100000) throw new BadRequestException("조회 페이지를 확인해주세요.");
        if (from != null && to != null && from.isAfter(to)) throw new BadRequestException("시작일은 종료일보다 이전이어야 합니다.");
        StringBuilder where = new StringBuilder();
        List<Object> filters = new ArrayList<>();
        switch (status) {
            case "all" -> {}
            case "unacknowledged" -> where.append(" AND ack.acknowledged_at IS NULL AND e.recovered_at IS NULL");
            case "open" -> where.append(" AND e.recovered_at IS NULL");
            case "failed" -> where.append(" AND e.delivery_status IN ('FAILED','PARTIAL','UNKNOWN')");
            case "skipped" -> where.append(" AND e.delivery_status='SKIPPED'");
            default -> throw new BadRequestException("알림 상태를 확인해주세요.");
        }
        String state=where.toString();
        where.setLength(0);
        switch (kind) {
            case "all" -> {}
            case "site" -> where.append(" AND r.metric_key='__data__'");
            case "chiller" -> where.append(" AND r.metric_key='__cold_chiller__'");
            case "missing" -> where.append(" AND e.event_type='METRIC_MISSING'");
            case "range" -> where.append(" AND LEFT(r.metric_key,2)<>'__' AND e.event_type<>'METRIC_MISSING'");
            default -> throw new BadRequestException("알림 종류를 확인해주세요.");
        }
        if (siteId != null && !siteId.isBlank()) { where.append(" AND e.site_id=?"); filters.add(siteId); }
        if (from != null) { where.append(" AND e.occurred_at>=?"); filters.add(Timestamp.from(from)); }
        if (to != null) { where.append(" AND e.occurred_at<=?"); filters.add(Timestamp.from(to)); }
        if (keyword != null && !keyword.isBlank()) {
            if (keyword.length() > 200) throw new BadRequestException("검색어는 200자 이내로 입력해주세요.");
            where.append(" AND (LOCATE(LOWER(?), LOWER(CONCAT_WS(' ',s.name,e.site_id,REPLACE(REPLACE(e.message,'콜드칠러','워터칠러'),'실드쿨러','워터칠러'),r.metric_key)))>0");
            filters.add(keyword.trim());
            where.append(HospitalSearch.ALERT.orInitials(keyword,filters)).append(")");
        }
        if (allowedSiteIds.isEmpty()) return new EventPage(List.of(), 0, page, size,Map.of("all",0L,"open",0L,"unacknowledged",0L));
        String placeholders = String.join(",", Collections.nCopies(allowedSiteIds.size(), "?"));
        List<Object> args = new ArrayList<>(); args.add(actorId); args.addAll(allowedSiteIds); args.add(actorId); args.addAll(filters);
        var counts = ApiPerformance.read("alerts.counts",()->jdbcTemplate.queryForObject("""
            SELECT COUNT(*),COUNT(CASE WHEN e.recovered_at IS NULL THEN 1 END),
                   COUNT(CASE WHEN ack.acknowledged_at IS NULL AND e.recovered_at IS NULL THEN 1 END),
                   COUNT(CASE WHEN 1=1 %s THEN 1 END)
            FROM alert_event e JOIN alert_rule r ON r.id=e.rule_id
            LEFT JOIN site s ON s.site=e.site_id
            LEFT JOIN alert_event_acknowledgement ack ON ack.event_id=e.id AND ack.user_id=?
            WHERE e.event_type<>'RECOVERY' AND e.site_id IN (%s) AND r.user_id=? %s
            """.formatted(state,placeholders,where), (rs,n)->Map.of("all",rs.getLong(1),"open",rs.getLong(2),
                "unacknowledged",rs.getLong(3),"filtered",rs.getLong(4)),args.toArray()));
        var events=queryEvents(allowedSiteIds,size,actorId,null,where+state,filters,(page-1)*size);
        return new EventPage(events,counts.get("filtered"),page,size,counts);
    }

    public void requireEventAccess(long eventId, Set<String> allowedSiteIds) {
        String siteId = jdbcTemplate.query("SELECT site_id FROM alert_event WHERE id=?",
            rs -> rs.next() ? rs.getString(1) : null, eventId);
        if (siteId == null || !allowedSiteIds.contains(siteId)) throw new NotFoundException("알림 이력을 찾을 수 없습니다.");
    }

    public void requireEventAccess(long eventId, CurrentUser actor) {
        requireEventAccess(eventId,currentUsers.allowedSiteIds(actor));
        Long owner=jdbcTemplate.query("""
            SELECT r.user_id FROM alert_event e JOIN alert_rule r ON r.id=e.rule_id
             WHERE e.id=? AND r.user_id=?
            """, rs->rs.next()?rs.getLong(1):null,eventId,actor.id());
        if(owner==null || owner!=actor.id()) throw new NotFoundException("알림 이력을 찾을 수 없습니다.");
    }

    public long owner(long eventId) {
        Long owner=jdbcTemplate.query("SELECT r.user_id FROM alert_event e JOIN alert_rule r ON r.id=e.rule_id WHERE e.id=?",rs->rs.next()?rs.getLong(1):null,eventId);
        if(owner==null)throw new NotFoundException("알림 이력을 찾을 수 없습니다.");
        return owner;
    }

    @Transactional
    public Transition evaluate(SiteAlertSettings site, AlertThreshold threshold, Double value) {
        return evaluate(0, site, threshold, value);
    }

    @Transactional
    public Transition evaluate(long userId, SiteAlertSettings site, AlertThreshold threshold, Double value) {
        int count=site.dashboardVisible() && site.alertsEnabled() && threshold.active() && RangeExcursions.outside(value,threshold)
            ? RangeExcursions.count(DashboardService.readRecentSamples(jdbcTemplate,site.siteid(),576),threshold,site.collectionIntervalMinutes(),null) : 0;
        return evaluate(userId,site,threshold,value,count);
    }

    @Transactional
    public Transition evaluate(long userId, SiteAlertSettings site, AlertThreshold threshold, Double value, int consecutiveCount) {
        return evaluateCondition(userId, site, threshold, value, false, null, consecutiveCount);
    }

    @Transactional
    public Transition evaluateColdChiller(SiteAlertSettings site, Double inlet, Double outlet) {
        return evaluateColdChiller(0,site,inlet,outlet);
    }

    @Transactional
    public Transition evaluateColdChiller(long userId, SiteAlertSettings site, Double inlet, Double outlet) {
        if (!site.coldChillerActive() || inlet == null || outlet == null ||
            !Double.isFinite(inlet) || !Double.isFinite(outlet) ||
            DashboardService.isUnmeasured(inlet) || DashboardService.isUnmeasured(outlet)) return null;
        if (airCooled(site.siteid())) return null;
        return evaluateCondition(userId, site,
            new AlertThreshold("__cold_chiller__", "워터칠러 정지 의심 (온도 차이 ≤ 0.1°C)", "°C", null, null, true),
            inlet, true, coldChillerStopped(inlet, outlet) ? "HIGH" : null, 2);
    }

    static boolean coldChillerStopped(double inlet,double outlet) {
        // Decimal comparison includes the 0.1 boundary without binary floating-point error.
        return java.math.BigDecimal.valueOf(inlet).subtract(java.math.BigDecimal.valueOf(outlet)).abs()
            .compareTo(java.math.BigDecimal.valueOf(0.1)) <= 0;
    }

    private Transition evaluateCondition(long userId, SiteAlertSettings site, AlertThreshold threshold, Double value,
                                         boolean coldChiller, String conditionDirection, int consecutiveCount) {
        if (!site.dashboardVisible() || !site.alertsEnabled() || !threshold.active() ||
            value == null || DashboardService.isUnmeasured(value)) return null;
        Double min = threshold.effectiveMin();
        Double max = threshold.effectiveMax();
        jdbcTemplate.update("""
            INSERT INTO alert_rule
                (user_id,site_id,metric_key,rule_type,min_value,max_value,severity,is_enabled,created_at,updated_at)
            VALUES (?,?,?, 'RANGE', ?,?, 'WARNING', TRUE, CURRENT_TIMESTAMP(6),CURRENT_TIMESTAMP(6))
            ON DUPLICATE KEY UPDATE min_value=VALUES(min_value),max_value=VALUES(max_value),
                                    severity=VALUES(severity),is_enabled=TRUE,updated_at=CURRENT_TIMESTAMP(6)
            """, userId, site.siteid(), threshold.key(), min, max);
        long ruleId = jdbcTemplate.queryForObject("""
            SELECT id FROM alert_rule WHERE user_id=? AND site_id=? AND metric_key=? AND rule_type='RANGE' FOR UPDATE
            """, Long.class, userId, site.siteid(), threshold.key());
        OpenEvent open = openEvent(ruleId);
        String direction = coldChiller ? conditionDirection : direction(value, min, max);
        if (direction == null) {
            clearPending(ruleId);
            if (open == null) return null;
            Instant now = Instant.now();
            jdbcTemplate.update("UPDATE alert_event SET recovered_at=? WHERE id=?", Timestamp.from(now), open.id());
            return null;
        }
        String eventType = direction.toUpperCase();
        if (open != null) {
            if (!coldChiller && consecutiveCount < 2) return null;
            if (!repeatDue(open, site.repeatMinutes())) return null;
            String message = site.name() + " · " + threshold.label() + " 값이 계속 " +
                ("LOW".equals(eventType) ? "최소값보다 낮습니다." : "최대값보다 높습니다.");
            if (coldChiller) message = site.name() + " · 워터칠러 IN/OUT 온도 차이가 0.1°C 이하입니다. IN 온도는 " + value + "°C입니다. 정지 상태를 확인해주세요.";
            jdbcTemplate.update("UPDATE alert_event SET event_type=?,measured_value=?,threshold_min=?,threshold_max=?,message=? WHERE id=?",
                eventType, value, min, max, message, open.id());
            return new Transition(open.id(), site.siteid(), site.name(), threshold.key(), threshold.label(),
                threshold.unit(), eventType, value, min, max, message);
        }
        Instant now = Instant.now();
        boolean durationReady=sustained(ruleId, eventType, site.triggerAfterMinutes(), now);
        if (!durationReady || !coldChiller && consecutiveCount < 2) return null;
        clearPending(ruleId);
        String message = site.name() + " · " + threshold.label() + " 값이 " +
            ("LOW".equals(eventType) ? "최소값보다 낮습니다." : "최대값보다 높습니다.");
        if (coldChiller) message = site.name() + " · 워터칠러 IN/OUT 온도 차이가 0.1°C 이하입니다. IN 온도는 " + value + "°C입니다. 정지 상태를 확인해주세요.";
        long eventId = insertEvent(ruleId, site.siteid(), eventType, value, message, now, null);
        return new Transition(eventId, site.siteid(), site.name(), threshold.key(), threshold.label(),
            threshold.unit(), eventType, value, min, max, message);
    }

    @Transactional
    public Transition evaluateNoData(SiteAlertSettings site, Long lagMinutes) {
        return evaluateNoData(0,site,lagMinutes);
    }

    @Transactional
    public Transition evaluateNoData(long userId, SiteAlertSettings site, Long lagMinutes) {
        if (!site.dashboardVisible()) return null;
        if (!site.alertsEnabled() || !site.noDataActive()) return null;
        jdbcTemplate.update("""
            INSERT INTO alert_rule
                (user_id,site_id,metric_key,rule_type,no_data_minutes,severity,is_enabled,created_at,updated_at)
            VALUES (?,?,'__data__','NO_DATA',?,'WARNING',TRUE,CURRENT_TIMESTAMP(6),CURRENT_TIMESTAMP(6))
            ON DUPLICATE KEY UPDATE no_data_minutes=VALUES(no_data_minutes),severity=VALUES(severity),
                                    is_enabled=TRUE,updated_at=CURRENT_TIMESTAMP(6)
            """, userId, site.siteid(), site.noDataMinutes());
        long ruleId = jdbcTemplate.queryForObject("""
            SELECT id FROM alert_rule WHERE user_id=? AND site_id=? AND metric_key='__data__' AND rule_type='NO_DATA' FOR UPDATE
            """, Long.class, userId, site.siteid());
        OpenEvent open = openEvent(ruleId, "NO_DATA");
        boolean stale = CollectionHealth.isMissing(lagMinutes, site.collectionIntervalMinutes(), site.missingCollectionThreshold());
        Long missedCount = CollectionHealth.missedCount(lagMinutes, site.collectionIntervalMinutes());
        Double measured = lagMinutes == null ? null : lagMinutes.doubleValue();
        if (!stale) {
            clearPending(ruleId);
            if (open == null) return null;
            Instant now = Instant.now();
            jdbcTemplate.update("UPDATE alert_event SET recovered_at=? WHERE id=?", Timestamp.from(now), open.id());
            return null;
        }
        if (open != null) {
            if (!repeatDue(open, site.repeatMinutes())) return null;
            String message = lagMinutes == null
                ? site.name() + " · 수신된 데이터가 계속 없습니다."
                : site.name() + " · 수집 " + missedCount + "회 연속 누락 (" + site.collectionIntervalMinutes() + "분 주기, 마지막 수신 " + lagMinutes + "분 전)";
            jdbcTemplate.update("UPDATE alert_event SET measured_value=?,threshold_max=?,message=? WHERE id=?", measured, site.noDataMinutes(), message, open.id());
            return new Transition(open.id(), site.siteid(), site.name(), "__data__", missedCount == null ? "데이터 수집 기록 없음" : "데이터 수집 " + missedCount + "회 연속 누락", "분",
                "NO_DATA", measured, null, (double) site.noDataMinutes(), message);
        }
        Instant now = Instant.now();
        String message = lagMinutes == null
            ? site.name() + " · 수신된 데이터가 없습니다."
            : site.name() + " · 수집 " + missedCount + "회 연속 누락 (" + site.collectionIntervalMinutes() + "분 주기, 마지막 수신 " + lagMinutes + "분 전)";
        long eventId = insertEvent(ruleId, site.siteid(), "NO_DATA", measured, message, now, null);
        return new Transition(eventId, site.siteid(), site.name(), "__data__", missedCount == null ? "데이터 수집 기록 없음" : "데이터 수집 " + missedCount + "회 연속 누락", "분",
            "NO_DATA", measured, null, (double) site.noDataMinutes(), message);
    }

    @Transactional
    public Transition evaluateMetricMissing(long userId, SiteAlertSettings site, AlertThreshold threshold, int count) {
        if(count<0 || !site.dashboardVisible() || !site.alertsEnabled() || !threshold.missingActive()) return null;
        jdbcTemplate.update("""
            INSERT INTO alert_rule(user_id,site_id,metric_key,rule_type,max_value,severity,is_enabled,created_at,updated_at)
            VALUES(?,?,?,'METRIC_MISSING',?,'WARNING',TRUE,CURRENT_TIMESTAMP(6),CURRENT_TIMESTAMP(6))
            ON DUPLICATE KEY UPDATE max_value=VALUES(max_value),is_enabled=TRUE,updated_at=CURRENT_TIMESTAMP(6)
            """,userId,site.siteid(),threshold.key(),threshold.missingThreshold());
        long ruleId=jdbcTemplate.queryForObject("SELECT id FROM alert_rule WHERE user_id=? AND site_id=? AND metric_key=? AND rule_type='METRIC_MISSING' FOR UPDATE",Long.class,userId,site.siteid(),threshold.key());
        OpenEvent open=openEvent(ruleId,"METRIC_MISSING");
        if(count<threshold.missingThreshold()) {
            if(open!=null)jdbcTemplate.update("UPDATE alert_event SET recovered_at=? WHERE id=?",Timestamp.from(Instant.now()),open.id());
            return null;
        }
        String message=site.name()+" · "+threshold.label()+" 측정값이 "+count+"회 연속 누락되었습니다. 측정 연결 상태를 확인해주세요.";
        long eventId;
        if(open!=null) {
            jdbcTemplate.update("UPDATE alert_event SET measured_value=?,threshold_max=?,message=? WHERE id=?",count,threshold.missingThreshold(),message,open.id());
            if(!repeatDue(open,site.repeatMinutes()))return null;
            eventId=open.id();
        } else eventId=insertEvent(ruleId,site.siteid(),"METRIC_MISSING",(double)count,message,Instant.now(),null);
        return new Transition(eventId,site.siteid(),site.name(),threshold.key(),threshold.label()+" 측정 누락","회","METRIC_MISSING",(double)count,null,(double)threshold.missingThreshold(),message);
    }

    /** The rule row serializes concurrent workers, preserving one incident until two good measurements. */
    @Transactional
    public Transition evaluateCompanyIncident(long userId, SiteAlertSettings site, CompanyAlertEvaluation.Signal signal) {
        if (!site.alertsEnabled() || !site.dashboardVisible()) return null;
        String ruleType = signal.type().equals("HIGH") ? "RANGE" : signal.type();
        dbCompanyRule(userId,site.siteid(),signal,ruleType);
        long ruleId = jdbcTemplate.queryForObject(
            "SELECT id FROM alert_rule WHERE user_id=? AND site_id=? AND metric_key=? AND rule_type=? FOR UPDATE",
            Long.class,userId,site.siteid(),signal.key(),ruleType);
        OpenEvent open = openEvent(ruleId, signal.type());
        if (signal.recovered()) {
            if (open != null) jdbcTemplate.update("UPDATE alert_event SET recovered_at=CURRENT_TIMESTAMP(6) WHERE id=?",open.id());
            return null;
        }
        if (!signal.triggered()) return null;
        String message = site.name() + " · " + signal.label() + " · " +
            (signal.type().equals("METRIC_MISSING") ? signal.value().intValue() + "회 연속 누락" :
             signal.type().equals("NO_DATA") ? "수집 주기 " + site.collectionIntervalMinutes() + "분 · 데이터 수집 중단" :
             signal.key().equals("__cold_chiller__") ? "IN·OUT 온도 차이 0.1°C 이하" : signal.limit() + " " + signal.unit() + " 초과 2회 이상 연속");
        long eventId;
        if (open == null) {
            eventId = insertEvent(ruleId,site.siteid(),signal.type(),signal.value(),message,Instant.now(),null);
        } else {
            jdbcTemplate.update("UPDATE alert_event SET measured_value=?,threshold_max=?,message=? WHERE id=?",signal.value(),signal.limit(),message,open.id());
            if (!repeatDue(open,0)) {
                if (!"SENT".equals(open.deliveryStatus()) || !repeatDue(open,1440)
                    || !Boolean.TRUE.equals(jdbcTemplate.queryForObject("""
                        SELECT EXISTS (SELECT 1 FROM user_alert_channel c
                          WHERE c.user_id=? AND c.channel='KAKAO_ALIMTALK' AND c.enabled AND c.daily_reminder
                          AND NOT EXISTS (SELECT 1 FROM alert_event_acknowledgement a WHERE a.user_id=c.user_id AND a.event_id=?)
                          AND NOT EXISTS (SELECT 1 FROM user_alert_excluded_site x WHERE x.user_id=c.user_id AND x.site_id=?))
                        """, Boolean.class,userId,open.id(),site.siteid()))) return null;
            }
            eventId = open.id();
        }
        return new Transition(eventId,site.siteid(),site.name(),signal.key(),signal.label(),signal.unit(),signal.type(),signal.value(),null,signal.limit(),message);
    }
    private void dbCompanyRule(long userId,String siteId,CompanyAlertEvaluation.Signal signal,String ruleType) {
        jdbcTemplate.update("""
            INSERT INTO alert_rule(user_id,site_id,metric_key,rule_type,max_value,no_data_minutes,severity,is_enabled,created_at,updated_at)
            VALUES(?,?,?,?,?,?,'WARNING',TRUE,CURRENT_TIMESTAMP(6),CURRENT_TIMESTAMP(6))
            ON DUPLICATE KEY UPDATE min_value=NULL,max_value=VALUES(max_value),no_data_minutes=VALUES(no_data_minutes),is_enabled=TRUE
            """,userId,siteId,signal.key(),ruleType,signal.limit(),signal.type().equals("NO_DATA") ? signal.limit().intValue() : null);
    }

    public void markDelivery(List<Long> eventIds, String status, String error) {
        markDelivery(eventIds, status, error, 0);
    }

    public void markDelivery(List<Long> eventIds, String status, String error, int recipientCount) {
        String snapshot = "{\"channel\":\"KAKAO_ALIMTALK\",\"count\":" + recipientCount + "}";
        for (Long eventId : eventIds) {
            jdbcTemplate.update("""
                UPDATE alert_event
                   SET delivery_status=?,delivery_error=?,recipient_snapshot=?,
                       delivery_batch_id=NULL,delivery_started_at=NULL,
                       last_notified_at=CASE WHEN ?='SKIPPED' THEN last_notified_at ELSE CURRENT_TIMESTAMP(6) END,
                       notification_count=notification_count+CASE WHEN ?='SKIPPED' THEN 0 ELSE 1 END
                 WHERE id=? AND delivery_status NOT IN ('SENDING','UNKNOWN') AND (last_notified_at IS NULL OR ?<>'SKIPPED')
                """, status, error, snapshot, status, status, eventId,status);
        }
    }

    @Transactional
    public AlertEventSummary acknowledge(CurrentUser actor, long eventId) {
        requireEventAccess(eventId,actor);
        String siteId = jdbcTemplate.query("SELECT site_id FROM alert_event WHERE id=?",
            rs -> rs.next() ? rs.getString(1) : null, eventId);
        if (siteId == null) throw new NotFoundException("알림 이력을 찾을 수 없습니다.");
        currentUsers.requireSiteAccess(actor, siteId);
        jdbcTemplate.update("""
            INSERT INTO alert_event_acknowledgement (user_id,event_id,repeat_until) VALUES (?,?,NULL)
            ON DUPLICATE KEY UPDATE acknowledged_at=CURRENT_TIMESTAMP(6),repeat_until=VALUES(repeat_until)
            """, actor.id(), eventId);
        audit.record(actor, "ALERT_ACKNOWLEDGED", "ALERT_EVENT", Long.toString(eventId),
            java.util.Map.of("siteId", siteId));
        return events(Set.of(siteId), 1, actor.id(), eventId).stream()
            .findFirst().orElseThrow(() -> new NotFoundException("알림 이력을 찾을 수 없습니다."));
    }

    @Transactional
    public int acknowledgeMany(CurrentUser actor, List<Long> eventIds) {
        if (eventIds == null || eventIds.isEmpty()) throw new BadRequestException("확인할 알림을 선택해주세요.");
        if (eventIds.size() > 500 || eventIds.stream().anyMatch(java.util.Objects::isNull))
            throw new BadRequestException("확인할 알림은 최대 500건까지 올바른 번호로 지정해주세요.");
        int updated = 0;
        for (Long eventId : new java.util.LinkedHashSet<>(eventIds)) {
            AlertEventSummary event = acknowledge(actor, eventId);
            if (event.acknowledgedAt() != null) updated++;
        }
        return updated;
    }

    public Transition retryTransition(CurrentUser actor, long eventId) {
        requireEventAccess(eventId,actor);
        RetryEvent event = jdbcTemplate.query("""
            SELECT e.id,e.site_id,s.name,r.metric_key,e.event_type,e.measured_value,
                   e.threshold_min AS min_value,e.threshold_max AS max_value,e.message,e.delivery_status
              FROM alert_event e
              JOIN alert_rule r ON r.id=e.rule_id
              LEFT JOIN site s ON s.site=e.site_id
             WHERE e.id=? AND e.recovered_at IS NULL AND r.is_enabled=TRUE
            """, rs -> rs.next() ? new RetryEvent(rs.getLong("id"), rs.getString("site_id"),
                rs.getString("name"), rs.getString("metric_key"), rs.getString("event_type"),
                number(rs.getObject("measured_value")), number(rs.getObject("min_value")),
                number(rs.getObject("max_value")), WaterChiller.display(rs.getString("message")), rs.getString("delivery_status")) : null,
            eventId);
        if (event == null) throw new NotFoundException("알림 이력을 찾을 수 없습니다.");
        currentUsers.requireSiteAccess(actor, event.siteId());
        currentUsers.requireVisibleSiteAccess(actor, event.siteId());
        if ("__cold_chiller__".equals(event.metricKey()) && airCooled(event.siteId())) throw new BadRequestException("공냉식 병원은 워터칠러 정지 알림을 발송하지 않습니다.");
        if (!List.of("FAILED", "PARTIAL", "SKIPPED").contains(event.deliveryStatus()))
            throw new BadRequestException("미발송 또는 전송에 실패한 알림만 재전송할 수 있습니다.");
        if (!"__data__".equals(event.metricKey()) && DashboardService.isUnmeasured(event.value()))
            throw new BadRequestException("미측정 값으로 발생한 알림은 재전송할 수 없습니다.");
        return new Transition(event.id(), event.siteId(), event.siteName(), event.metricKey(),
            "METRIC_MISSING".equals(event.eventType()) ? event.metricKey()+" 측정 누락" : "__cold_chiller__".equals(event.metricKey()) ? "워터칠러 정지 의심 (온도 차이 ≤ 0.1°C)" : event.metricKey(),
            "METRIC_MISSING".equals(event.eventType()) ? "회" : "__cold_chiller__".equals(event.metricKey()) ? "°C" : null,
            event.eventType(), event.value(), event.min(), event.max(), event.message());
    }

    @Transactional
    public void disableRule(String siteId, String metricKey) {
        jdbcTemplate.update("""
            UPDATE alert_rule SET is_enabled=FALSE,updated_at=CURRENT_TIMESTAMP(6)
             WHERE user_id=0 AND site_id=? AND metric_key=? AND rule_type='RANGE' AND is_enabled=TRUE
            """, siteId, metricKey);
        jdbcTemplate.update("""
            UPDATE alert_event e JOIN alert_rule r ON r.id=e.rule_id
               SET e.recovered_at=CURRENT_TIMESTAMP(6)
             WHERE r.user_id=0 AND r.site_id=? AND r.metric_key=? AND r.rule_type='RANGE'
               AND e.recovered_at IS NULL AND e.event_type IN ('LOW','HIGH')
            """, siteId, metricKey);
    }

    @Transactional
    public void disableNoDataRule(String siteId) {
        jdbcTemplate.update("""
            UPDATE alert_rule SET is_enabled=FALSE,updated_at=CURRENT_TIMESTAMP(6)
             WHERE user_id=0 AND site_id=? AND metric_key='__data__' AND rule_type='NO_DATA' AND is_enabled=TRUE
            """, siteId);
        jdbcTemplate.update("""
            UPDATE alert_event e JOIN alert_rule r ON r.id=e.rule_id
               SET e.recovered_at=CURRENT_TIMESTAMP(6)
             WHERE r.user_id=0 AND r.site_id=? AND r.metric_key='__data__' AND r.rule_type='NO_DATA'
               AND e.recovered_at IS NULL AND e.event_type='NO_DATA'
            """, siteId);
    }

    @Transactional
    public void disableSite(String siteId) {
        jdbcTemplate.update("DELETE p FROM alert_pending_state p JOIN alert_rule r ON r.id=p.rule_id WHERE r.site_id=?", siteId);
        jdbcTemplate.update("""
            UPDATE alert_event e JOIN alert_rule r ON r.id=e.rule_id
               SET e.recovered_at=CURRENT_TIMESTAMP(6)
             WHERE r.site_id=? AND e.recovered_at IS NULL AND e.event_type IN ('LOW','HIGH','NO_DATA','METRIC_MISSING')
            """, siteId);
    }

    private OpenEvent openEvent(long ruleId) {
        return openEvent(ruleId, "LOW", "HIGH");
    }

    private OpenEvent openEvent(long ruleId, String... eventTypes) {
        String placeholders = String.join(",", Collections.nCopies(eventTypes.length, "?"));
        List<Object> args = new ArrayList<>();
        args.add(ruleId);
        args.addAll(List.of(eventTypes));
        return jdbcTemplate.query("""
            SELECT id,event_type,occurred_at,last_notified_at,delivery_status FROM alert_event
             WHERE rule_id=? AND recovered_at IS NULL AND event_type IN (%s)
             ORDER BY id DESC LIMIT 1 FOR UPDATE
            """.formatted(placeholders),
            rs -> rs.next() ? new OpenEvent(rs.getLong("id"), rs.getString("event_type"),
                instant(rs.getTimestamp("occurred_at")), instant(rs.getTimestamp("last_notified_at")), rs.getString("delivery_status")) : null,
            args.toArray());
    }

    private boolean sustained(long ruleId, String eventType, int minutes, Instant now) {
        if (minutes <= 0) return true;
        PendingState pending = jdbcTemplate.query("""
            SELECT event_type,first_seen_at FROM alert_pending_state WHERE rule_id=? FOR UPDATE
            """, rs -> rs.next() ? new PendingState(rs.getString("event_type"),
                instant(rs.getTimestamp("first_seen_at"))) : null, ruleId);
        if (pending == null || !eventType.equals(pending.eventType())) {
            jdbcTemplate.update("""
                INSERT INTO alert_pending_state (rule_id,event_type,first_seen_at,last_seen_at)
                VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE event_type=VALUES(event_type),
                    first_seen_at=VALUES(first_seen_at),last_seen_at=VALUES(last_seen_at)
                """, ruleId, eventType, Timestamp.from(now), Timestamp.from(now));
            return false;
        }
        jdbcTemplate.update("UPDATE alert_pending_state SET last_seen_at=? WHERE rule_id=?", Timestamp.from(now), ruleId);
        return pending.firstSeenAt() != null && Duration.between(pending.firstSeenAt(), now).toMinutes() >= minutes;
    }

    private boolean repeatDue(OpenEvent open, int repeatMinutes) {
        if ("UNKNOWN".equals(open.deliveryStatus()) || "SENDING".equals(open.deliveryStatus())) return false;
        // A quiet-hours/no-recipient skip is not a notification, including one-shot rules.
        if ("SKIPPED".equals(open.deliveryStatus()) && open.lastNotifiedAt() == null) return true;
        if ("PENDING".equals(open.deliveryStatus()) && open.lastNotifiedAt() == null) return true;
        if (repeatMinutes <= 0) return false;
        if (open.lastNotifiedAt() == null) return true;
        return Duration.between(open.lastNotifiedAt(), Instant.now()).toMinutes() >= repeatMinutes;
    }

    private void clearPending(long ruleId) {
        jdbcTemplate.update("DELETE FROM alert_pending_state WHERE rule_id=?", ruleId);
    }

    private long insertEvent(long ruleId, String siteId, String eventType, Double value, String message,
                             Instant occurredAt, Instant recoveredAt) {
        jdbcTemplate.update("""
            INSERT INTO alert_event
                (rule_id,site_id,event_type,severity,measured_value,message,recipient_snapshot,
                 delivery_status,occurred_at,recovered_at,created_at,threshold_min,threshold_max)
            SELECT ?,? ,?,'WARNING',?,?,'{}','PENDING',?,?,CURRENT_TIMESTAMP(6),
                   min_value,COALESCE(max_value,no_data_minutes) FROM alert_rule WHERE id=?
            """, ruleId, siteId, eventType, value, message, Timestamp.from(occurredAt),
            recoveredAt == null ? null : Timestamp.from(recoveredAt), ruleId);
        return jdbcTemplate.queryForObject("SELECT LAST_INSERT_ID()", Long.class);
    }

    static String direction(Double value, Double min, Double max) {
        if (value == null) return null;
        if (DashboardService.isUnmeasured(value)) return null;
        if (min != null && value < min) return "low";
        if (max != null && value > max) return "high";
        return null;
    }

    private static Double number(Object value) { return value == null ? null : ((Number) value).doubleValue(); }
    private static Instant instant(Timestamp value) { return value == null ? null : value.toInstant(); }
    private record OpenEvent(long id, String eventType, Instant occurredAt, Instant lastNotifiedAt, String deliveryStatus) {}
    private record PendingState(String eventType, Instant firstSeenAt) {}
    private record RetryEvent(long id, String siteId, String siteName, String metricKey, String eventType,
                              Double value, Double min, Double max, String message, String deliveryStatus) {}
    public record Transition(long eventId, String siteId, String siteName, String metricKey, String metricLabel,
                             String unit, String eventType, Double value, Double min, Double max, String message) {}
}
