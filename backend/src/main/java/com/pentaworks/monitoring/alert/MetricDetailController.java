package com.pentaworks.monitoring.alert;

import com.pentaworks.monitoring.auth.CurrentUserService;
import com.pentaworks.monitoring.common.NotFoundException;
import com.pentaworks.monitoring.company.CompanyMetricService;
import com.pentaworks.monitoring.dashboard.DashboardService;
import java.sql.Timestamp;
import java.time.*;
import java.util.List;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/dashboard/metrics")
public class MetricDetailController {
    private static final Set<String> SERIES = Set.of("hepres", "heleve", "actemp", "achumi",
        "gctemp", "gcflow", "cctemp", "ccflow", "recosi", "recoru", "coldtp");
    private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    private final JdbcTemplate db;
    private final CurrentUserService users;
    private final CompanyMetricService metrics;
    private final PersonalAlertService alerts;
    private final CompanyAlertPolicyService policies;

    public MetricDetailController(JdbcTemplate db, CurrentUserService users, CompanyMetricService metrics,
                                  PersonalAlertService alerts, CompanyAlertPolicyService policies) {
        this.db = db;
        this.users = users;
        this.metrics = metrics;
        this.alerts = alerts;
        this.policies = policies;
    }

    public record Point(long time, Double value) {}
    public record Detail(long until, List<Point> points, Instant averageStart, Instant averageEnd,
                         int samples, int excluded, boolean historical, boolean active, boolean chiller,
                         double tolerance, double pressureWarning, double pressureCritical,
                         double gradientCritical, int missingWarning, int missingCritical) {}

    @GetMapping("/{siteId}/{key}")
    public Detail detail(Authentication authentication, @PathVariable String siteId, @PathVariable String key) {
        var user = users.require(authentication);
        users.requireSiteAccess(user, siteId);
        if (!SERIES.contains(key) || metrics.metrics(user.companyId()).stream()
                .noneMatch(m -> m.visible() && m.key().equals(key))) {
            throw new NotFoundException("표시할 측정 항목이 없습니다.");
        }
        var site = alerts.settings(user, siteId);
        var threshold = site.thresholds().stream().filter(t -> t.key().equals(key)).findFirst()
            .orElseThrow(() -> new NotFoundException("측정 항목이 없습니다."));
        var policy = policies.saved(user.companyId()).policy();
        Instant until = Instant.now();
        // The column identifier is restricted to SERIES. All other parameters are bound.
        var points = db.query("SELECT date, " + key + "_value, " + key + "_unmeasured FROM mrtb WHERE siteid=? AND date>=? AND date<=? ORDER BY date, `index`",
            (rs, index) -> {
                Double value = rs.getObject(2, Double.class);
                return new Point(rs.getTimestamp(1).toInstant().toEpochMilli(),
                    rs.getBoolean(3) || value == null || DashboardService.isUnmeasured(value) ? null : value);
            }, siteId, Timestamp.from(until.minus(Duration.ofDays(7))), Timestamp.from(until));
        LocalDateTime end = threshold.averageCapturedAt();
        LocalDateTime start = end == null ? null : end.minusDays(1);
        int samples = threshold.averageSampleCount();
        int excluded = threshold.excludedZeroCount();
        if ("hepres".equals(key)) {
            var baseline = policies.pressureAverage(user.companyId(), siteId, policies.replacements(user.companyId()).get(siteId));
            start = baseline.start();
            end = baseline.end();
            samples = baseline.samples();
            excluded = baseline.excluded();
        }
        return new Detail(until.toEpochMilli(), points,
            start == null ? null : start.atZone(SEOUL).toInstant(), end == null ? null : end.atZone(SEOUL).toInstant(),
            samples, excluded, threshold.historicalAverage(), threshold.active(), site.coldChillerActive(),
            policy.tolerancePercent(), policy.pressureWarning(), policy.pressureCritical(), policy.gradientCritical(),
            policy.missingWarning(), policy.missingCritical());
    }
}
