package com.pentaworks.monitoring.alert;

import java.util.List;
import com.pentaworks.monitoring.alert.AlertEventService.Transition;

/** One selected outbound channel per batch. A destination may be a phone or a registered device. */
public interface NotificationChannel {
    enum Kind { KAKAO_ALIMTALK, ANDROID_PUSH }
    Kind kind();
    List<String> targets(String siteId, long userId, Long eventId);
    String send(String target, List<Transition> messages);
    default String key(String target) { return kind().name() + ":" + target; }
    default String unavailable() { return "수신 채널과 병원별 수신 설정을 확인해주세요."; }
}
