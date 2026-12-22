package com.pentaworks.monitoring.alert;

import java.util.List;
import com.pentaworks.monitoring.alert.AlertEventService.Transition;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClientResponseException;

@Component
public record KakaoChannel(AlertRecipientService recipients, BaroKakaoService sender) implements NotificationChannel {
    public Kind kind() { return Kind.KAKAO_ALIMTALK; }
    public List<String> targets(String siteId, long userId, Long eventId) {
        return recipients.personalPhones(siteId,userId,eventId);
    }
    public String unavailable() { return "내 카카오톡 수신 설정, 수신 병원 및 휴대폰 번호를 확인해주세요."; }
    public String send(String target, List<Transition> messages) {
        try {
            return messages.size()==1 ? sender.send(target,messages.get(0)) : sender.sendBundle(target,messages);
        } catch (RestClientResponseException error) {
            throw new IllegalStateException("바로빌 접수 거부 (HTTP " + error.getStatusCode().value() + ")",error);
        }
    }
}
