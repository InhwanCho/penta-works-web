package com.pentaworks.monitoring.alert;

import java.util.*;
import com.pentaworks.monitoring.alert.AlertEventService.Transition;
import com.pentaworks.monitoring.common.BadRequestException;
import org.springframework.stereotype.Service;

@Service
public record NotificationDispatcher(AlertEventService alertEvents, AlertDeliveryService deliveries,
                                     NotificationChannel channel) {
    private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(NotificationDispatcher.class);
    public void dispatch(String site, long userId, List<Transition> siteAlerts, boolean manual) {
        List<Long> eventIds = siteAlerts.stream().map(Transition::eventId).toList();
        List<String> targets = channel.targets(site, userId, null);
        if (targets.isEmpty()) {
            String reason = channel.unavailable();
            if (manual) throw new BadRequestException(reason);
            alertEvents.markDelivery(eventIds, "SKIPPED", reason, 0);
            return;
        }
        Map<Long, AlertDeliveryService.Batch> batches = new LinkedHashMap<>();
        Map<Long, List<String>> eligible = new LinkedHashMap<>();
        for (Transition alert : siteAlerts) {
            List<String> eventTargets = channel.targets(site, userId, alert.eventId());
            eligible.put(alert.eventId(), eventTargets);
            if (eventTargets.isEmpty()) continue;
            var batch = deliveries.begin(alert.eventId(), eventTargets.stream().map(target -> channel.key(target)).toList(), manual);
            if (batch != null) batches.put(alert.eventId(), batch);
        }
        if (manual && batches.size() != siteAlerts.size()) {
            throw new BadRequestException("이미 처리 중이거나 현재 재시도할 수 없는 알림입니다.");
        }
        for (String target : targets) {
            String destination = channel.key(target);
            List<Transition> claimed = new ArrayList<>();
            for (Transition alert : siteAlerts) {
                var batch = batches.get(alert.eventId());
                if (!eligible.getOrDefault(alert.eventId(), List.of()).contains(target)) continue;
                if (batch != null && deliveries.claim(batch, destination)) claimed.add(alert);
            }
            if (claimed.isEmpty()) continue;
            try {
                var displayed = alertEvents.notificationTransitions(userId, claimed);
                if (displayed == null || displayed.isEmpty()) displayed = claimed;
                String receipt = channel.send(target, displayed);
                for (Transition alert : claimed) deliveries.accepted(batches.get(alert.eventId()), destination, receipt);
            } catch (IllegalStateException error) {
                for (Transition alert : claimed) deliveries.complete(batches.get(alert.eventId()), destination, "FAILED", error.getMessage());
            } catch (RuntimeException error) {
                for (Transition alert : claimed) deliveries.complete(batches.get(alert.eventId()), destination, "UNKNOWN",
                    "전송 응답을 확인할 수 없습니다. 중복 발송 방지를 위해 도착 여부를 확인해주세요.");
                log.warn("Notification delivery response unavailable for site {}", site);
            }
        }
        batches.values().forEach(deliveries::finish);
    }
}
