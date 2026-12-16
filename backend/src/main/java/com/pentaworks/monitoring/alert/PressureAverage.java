package com.pentaworks.monitoring.alert;

import java.util.Arrays;
import java.util.List;

/** Only the company pressure baseline is filtered. Live readings and incident history stay intact. */
record PressureAverage(Double value, int samples) {
    private static final double RELATIVE_MARGIN = 0.10;

    // Input is ordered by measurement time, after the normal missing-value exclusions.
    static PressureAverage calculate(List<Double> readings) {
        int size = readings.size();
        if (size < RollingAverageService.MIN_SAMPLES) return new PressureAverage(null, size);
        double[] sorted = readings.stream().mapToDouble(Double::doubleValue).toArray();
        Arrays.sort(sorted);
        double median = (sorted[(size - 1) / 2] + sorted[size / 2]) / 2;
        double sum = 0;
        int count = 0;
        for (int i = 0; i < size; i++) {
            double raw = readings.get(i);
            if (raw >= 100 && raw == Math.rint(raw)
                    && (matchesScale(readings, i, median, raw / 100) ||
                        matchesScale(readings, i, median, raw / 1000))) {
                continue;
            }
            sum += raw;
            count++;
        }
        return new PressureAverage(count >= RollingAverageService.MIN_SAMPLES ? sum / count : null, count);
    }

    // At a window boundary only one neighbor exists. Never discard a sustained rise.
    private static boolean matchesScale(List<Double> readings, int i, double median, double candidate) {
        return near(candidate, median)
            && (i == 0 || near(candidate, readings.get(i - 1)))
            && (i + 1 == readings.size() || near(candidate, readings.get(i + 1)));
    }

    private static boolean near(double candidate, double reference) {
        return Math.abs(candidate - reference) <= RELATIVE_MARGIN * reference;
    }
}
