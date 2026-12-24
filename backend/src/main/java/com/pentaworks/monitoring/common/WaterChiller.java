package com.pentaworks.monitoring.common;

public final class WaterChiller {
    private WaterChiller() {}

    // Existing company column names and alert history may still use either legacy label.
    public static String display(String text) {
        return text == null ? null : text.replace("콜드칠러", "워터칠러").replace("실드쿨러", "워터칠러");
    }
}
