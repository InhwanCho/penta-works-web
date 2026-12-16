package com.pentaworks.monitoring.alert;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class PressureAverageTest {
    private List<Double> samples(int n) {
        return new ArrayList<>(Collections.nCopies(n, 1.0));
    }

    @Test void isolatedDecimalLossIsExcludedWithoutRewritingMeasurements() {
        var values = samples(14);
        values.set(4, 1.007);
        values.set(5, 1007.0);
        values.set(6, 0.998);
        values.set(10, 103.0);
        var result = PressureAverage.calculate(values);
        assertEquals(12, result.samples());
        assertEquals(12.005 / 12, result.value(), 1e-10);
        assertEquals(1007.0, values.get(5));
    }

    @Test void windowEdgesAndMinimumNumberOfUsableSamples() {
        for (int index : List.of(0, 6, 11)) {
            var values = samples(12);
            values.set(index, 1007.0);
            assertEquals(new PressureAverage(null, 11), PressureAverage.calculate(values));
        }
        assertEquals(new PressureAverage(null, 0), PressureAverage.calculate(List.of()));
    }

    @Test void keepRealRisesAndAmbiguousSpikes() {
        for (double spike : List.of(2.5, 3.4, 10.0, 99.0, 1234.0, 1007.5)) {
            var values = samples(13);
            values.set(4, spike);
            assertEquals((12 + spike) / 13, PressureAverage.calculate(values).value(), 1e-10);
        }
        var values = samples(14);
        values.set(4, 1007.0);
        values.set(5, 1010.0);
        assertEquals(14, PressureAverage.calculate(values).samples());
        values.set(5, 1.5);
        assertEquals(14, PressureAverage.calculate(values).samples());
        assertEquals(14, PressureAverage.calculate(Collections.nCopies(14, 1007.0)).samples());
    }
}
