package com.pentaworks.monitoring.alert;

import com.pentaworks.monitoring.auth.CurrentUserService;
import com.pentaworks.monitoring.auth.CurrentUserService.CurrentUser;
import com.pentaworks.monitoring.common.NotFoundException;
import com.pentaworks.monitoring.company.CompanyMetricService;
import java.time.*;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class MetricDetailControllerTest {
    final CurrentUserService users = mock(CurrentUserService.class);
    final CompanyMetricService metrics = mock(CompanyMetricService.class);
    final PersonalAlertService alerts = mock(PersonalAlertService.class);
    final CompanyAlertPolicyService policies = mock(CompanyAlertPolicyService.class);
    final JdbcTemplate db = mock(JdbcTemplate.class);
    final MetricDetailController controller = new MetricDetailController(db, users, metrics, alerts, policies);
    final CurrentUser user = new CurrentUser(3,1,"admin@example.com","관리자","ADMIN","ACTIVE");

    MetricDetailControllerTest() {
        when(users.require(null)).thenReturn(user);
        when(metrics.metrics(1)).thenReturn(List.of(
            new CompanyMetricService.Metric("hepres","Pressure","psi",1,true),
            new CompanyMetricService.Metric("heleve","Level","%",2,false)));
    }

    @Test void restrictsSiteAndColumnsBeforeQuery() {
        assertThrows(NotFoundException.class, () -> controller.detail(null,"022","heleve"));
        assertThrows(NotFoundException.class, () -> controller.detail(null,"022","hepres_value"));
        doThrow(SecurityException.class).when(users).requireSiteAccess(user,"023");
        assertThrows(SecurityException.class, () -> controller.detail(null,"023","hepres"));
        verifyNoInteractions(db, alerts);
    }

    @Test void usesPressureBaselineAndCompanyPolicy() {
        var site = mock(SiteAlertSettings.class);
        var threshold = mock(AlertThreshold.class);
        when(threshold.key()).thenReturn("hepres");
        when(site.thresholds()).thenReturn(List.of(threshold));
        when(alerts.settings(user,"022")).thenReturn(site);
        var policy = CompanyAlertPolicyService.Policy.defaults();
        when(policies.saved(1)).thenReturn(new CompanyAlertPolicyService.Saved(1,policy));
        var end = LocalDateTime.of(2026,12,17,9,0);
        when(policies.pressureAverage(1,"022",null)).thenReturn(
            new CompanyAlertPolicyService.AverageCache(null,Instant.now(),1.3,900,end.minusDays(7),end,2));
        var detail = controller.detail(null,"022","hepres");
        assertEquals(900,detail.samples());
        assertEquals(2,detail.excluded());
        assertEquals(Instant.parse("2026-12-10T00:00:00Z"),detail.averageStart());
        assertEquals(policy.pressureCritical(),detail.pressureCritical());
    }
}
