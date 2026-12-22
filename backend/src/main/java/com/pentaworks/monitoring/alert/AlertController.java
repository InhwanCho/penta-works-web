package com.pentaworks.monitoring.alert;

import com.pentaworks.monitoring.auth.CurrentUserService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import java.util.List;
import java.time.LocalTime;
import java.time.LocalDate;
import java.util.Map;
import com.pentaworks.monitoring.monitoring.MonitorService;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.PostMapping;

@RestController
@RequestMapping("/api/v1/alerts")
public class AlertController {
    private final AlertService alertService;
    private final PersonalAlertService personal;
    private final AlertEventService alertEvents;
    private final CurrentUserService currentUsers;
    private final MonitorService monitorService;
    private final AlertDeliveryService deliveries;
    public AlertController(AlertService alertService, AlertEventService alertEvents, CurrentUserService currentUsers,
                           MonitorService monitorService, AlertDeliveryService deliveries, PersonalAlertService personal) {
        this.personal=personal;
        this.alertService = alertService;
        this.alertEvents = alertEvents;
        this.currentUsers = currentUsers;
        this.monitorService = monitorService;
        this.deliveries = deliveries;
    }
    @GetMapping("/psi-thresholds")
    public List<PsiThreshold> psiThresholds(Authentication authentication) {
        var user = currentUsers.require(authentication);
        return personal.settings(user).stream().map(s->{var t=s.thresholds().stream().filter(v->v.key().equals("hepres")).findFirst().orElseThrow();return new PsiThreshold(s.siteid(),s.name(),t.effectiveMin(),t.effectiveMax(),t.active());}).toList();
    }

    @GetMapping("/thresholds")
    public List<SiteAlertSettings> thresholds(Authentication authentication) {
        var user = currentUsers.require(authentication);
        return personal.settings(user);
    }

    @GetMapping("/cooling-types")
    public Map<String,Boolean> coolingTypes(Authentication authentication) {
        return alertEvents.coolingTypes(currentUsers.require(authentication));
    }

    @PatchMapping("/cooling-types/{siteId}")
    public Map<String,Boolean> coolingType(@PathVariable String siteId, @RequestBody CoolingType request, Authentication authentication) {
        alertEvents.saveCoolingType(currentUsers.require(authentication),siteId,request.airCooled());
        return Map.of("airCooled",request.airCooled());
    }
    public record CoolingType(boolean airCooled) {}

    @GetMapping("/delivery-options")
    public PersonalAlertService.DeliveryOptions options(Authentication auth) {
        return personal.deliveryOptions(currentUsers.require(auth));
    }

    @PatchMapping("/delivery-options")
    public PersonalAlertService.DeliveryOptions saveOptions(Authentication auth,
            @RequestBody PersonalAlertService.DeliveryChange change) {
        return personal.changeDelivery(currentUsers.require(auth), change);
    }

    @GetMapping("/notification-preferences")
    public PersonalAlertService.PreferenceView notificationPreferences(Authentication authentication) {
        return personal.notificationPreferences(currentUsers.require(authentication));
    }

    @PatchMapping("/notification-preferences")
    public PersonalAlertService.PreferenceView updateNotificationPreferences(
            @RequestBody NotificationPreferences preferences, Authentication authentication) {
        return personal.saveNotificationPreferences(currentUsers.require(authentication),preferences);
    }

    @GetMapping("/company-thresholds")
    public List<AlertThreshold> companyThresholds(Authentication authentication) {
        return alertService.companyThresholds(currentUsers.require(authentication));
    }

    @PatchMapping("/company-thresholds")
    public List<AlertThreshold> updateCompanyThresholds(
        @Valid @RequestBody @NotEmpty List<@Valid ThresholdUpdateRequest> request,
        Authentication authentication) {
        return alertService.updateCompanyThresholds(currentUsers.require(authentication),
            request.stream().map(value -> new AlertService.ThresholdUpdate(
                value.key(), value.min(), value.max(), value.active())).toList());
    }

    @PostMapping("/thresholds/{siteId}/restore-company")
    public SiteAlertSettings restoreCompanyThresholds(@PathVariable String siteId,
                                                       Authentication authentication) {
        return personal.reset(currentUsers.require(authentication), siteId);
    }

    @PatchMapping("/policy/{siteId}")
    public SiteAlertSettings updatePolicy(@PathVariable String siteId,
                                          @Valid @RequestBody UpdatePolicyRequest request,
                                          Authentication authentication) {
        return personal.enabled(currentUsers.require(authentication), siteId, request.enabled());
    }

    @PatchMapping("/thresholds/{siteId}/metrics/{metricKey}")
    public SiteAlertSettings updateMetric(@PathVariable String siteId, @PathVariable String metricKey,
                                           @Valid @RequestBody ThresholdRequest request, Authentication authentication) {
        return personal.metric(currentUsers.require(authentication), siteId, metricKey, request);
    }

    @PatchMapping("/thresholds/{siteId}")
    public SiteAlertSettings updateThresholds(@PathVariable String siteId,
                                              @Valid @RequestBody UpdateAlertThresholdsRequest request,
                                              Authentication authentication) {
        return personal.save(currentUsers.require(authentication),siteId,request);
    }

    @GetMapping("/snoozes")
    public List<AlertEventService.SnoozeView> snoozes(Authentication authentication) {
        return alertEvents.snoozes(currentUsers.require(authentication));
    }

    public record SnoozeRequest(java.time.Instant until) {}

    @PatchMapping("/events/{eventId}/snooze")
    public Map<String,Boolean> snooze(@PathVariable long eventId, @RequestBody SnoozeRequest request, Authentication authentication) {
        alertEvents.snooze(currentUsers.require(authentication),eventId,request.until());
        return Map.of("ok",true);
    }

    @GetMapping("/events")
    public List<AlertEventSummary> events(@RequestParam(defaultValue = "200") int limit,
                                          Authentication authentication) {
        var user = currentUsers.require(authentication);
        return alertEvents.events(user.isAdmin()
            ? currentUsers.allowedSiteIds(user) : currentUsers.visibleSiteIds(user), limit, user.id());
    }

    @GetMapping("/events/search")
    public AlertEventService.EventPage searchEvents(
        @RequestParam(defaultValue="1") int page, @RequestParam(defaultValue="20") int size,
        @RequestParam(defaultValue="") String query, @RequestParam(defaultValue="") String siteId,
        @RequestParam(defaultValue="unacknowledged") String status, @RequestParam(defaultValue="all") String kind,
        @RequestParam(required=false) java.time.Instant from, @RequestParam(required=false) java.time.Instant to,
        Authentication authentication) {
        var user = currentUsers.require(authentication);
        return alertEvents.search(user.isAdmin() ? currentUsers.allowedSiteIds(user) : currentUsers.visibleSiteIds(user),
            user.id(), page, size, query, siteId, status, kind, from, to);
    }

    @PatchMapping("/events/{eventId}/acknowledge")
    public AlertEventSummary acknowledge(@PathVariable long eventId, Authentication authentication) {
        return alertEvents.acknowledge(currentUsers.require(authentication), eventId);
    }

    @GetMapping("/events/{eventId}/deliveries")
    public List<AlertDeliveryService.Result> deliveryResults(@PathVariable long eventId, Authentication authentication) {
        var user = currentUsers.require(authentication);
        var allowed = user.isAdmin() ? currentUsers.allowedSiteIds(user) : currentUsers.visibleSiteIds(user);
        alertEvents.requireEventAccess(eventId, user);
        return deliveries.results(eventId);
    }

    @PatchMapping("/events/acknowledge")
    public Map<String, Object> acknowledgeMany(@Valid @RequestBody AcknowledgeEventsRequest request,
                                                Authentication authentication) {
        int count = alertEvents.acknowledgeMany(currentUsers.require(authentication), request.eventIds());
        return Map.of("ok", true, "count", count);
    }

    @PatchMapping("/events/{eventId}/deliveries/{resultId}")
    public Map<String, Boolean> resolveDelivery(@PathVariable long eventId, @PathVariable long resultId,
                                               @Valid @RequestBody DeliveryConfirmation request,
                                               Authentication authentication) {
        var user = currentUsers.require(authentication);
        alertEvents.requireEventAccess(eventId, user);
        deliveries.resolve(user, eventId, resultId, request.received());
        return Map.of("ok", true);
    }

    public record DeliveryConfirmation(@NotNull Boolean received) {}

    @PostMapping("/events/{eventId}/retry")
    public Map<String, Object> retry(@PathVariable long eventId, Authentication authentication) {
        return monitorService.retry(currentUsers.require(authentication), eventId);
    }

    @PatchMapping("/psi-thresholds/{siteId}")
    public PsiThreshold updatePsiThreshold(@PathVariable String siteId,
                                           @Valid @RequestBody UpdatePsiThresholdRequest request,
                                           Authentication authentication) {
        var s=personal.metric(currentUsers.require(authentication),siteId,"hepres",new ThresholdRequest(request.min(),request.max(),request.active(),null,null));
        var t=s.thresholds().stream().filter(v->v.key().equals("hepres")).findFirst().orElseThrow();
        return new PsiThreshold(s.siteid(),s.name(),t.effectiveMin(),t.effectiveMax(),t.active());
    }

    public record UpdatePsiThresholdRequest(@NotNull Double min, @NotNull Double max,
                                            @NotNull Boolean active) {}
    public record UpdateAlertThresholdsRequest(@NotEmpty List<@Valid ThresholdUpdateRequest> thresholds,
                                               @NotNull Integer noDataMinutes,
                                               @NotNull Boolean noDataActive,
                                               @NotNull Boolean alertsEnabled,
                                               @NotNull Integer triggerAfterMinutes,
                                               @NotNull Integer repeatMinutes,
                                               LocalTime quietStart,
                                               LocalTime quietEnd,
                                               @NotNull Boolean suppressWeekends,
                                               @NotNull List<@NotNull LocalDate> holidayDates,
                                               Boolean coldChillerActive,
                                               Integer collectionIntervalMinutes,
                                               Integer missingCollectionThreshold) {}
    public record ThresholdUpdateRequest(@NotBlank String key, @NotNull Double min, @NotNull Double max,
                                         @NotNull Boolean active, Boolean useAverage,
                                         Double tolerancePercent, Boolean missingActive, Integer missingThreshold) {
        public ThresholdUpdateRequest(String key, Double min, Double max, Boolean active, Boolean useAverage, Double tolerancePercent) {
            this(key,min,max,active,useAverage,tolerancePercent,null,null);
        }
    }
    public record ThresholdRequest(@NotNull Double min, @NotNull Double max, @NotNull Boolean active,
                                   Boolean useAverage, Double tolerancePercent, Boolean missingActive, Integer missingThreshold) {
        public ThresholdRequest(Double min, Double max, Boolean active, Boolean useAverage, Double tolerancePercent) {
            this(min,max,active,useAverage,tolerancePercent,null,null);
        }
    }
    public record UpdatePolicyRequest(@NotNull Boolean enabled) {}
    public record AcknowledgeEventsRequest(@NotEmpty List<@NotNull Long> eventIds) {}
}
