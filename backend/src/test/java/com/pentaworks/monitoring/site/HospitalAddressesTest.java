package com.pentaworks.monitoring.site;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import com.pentaworks.monitoring.common.BadRequestException;
import org.junit.jupiter.api.Test;

class HospitalAddressesTest {
    @Test
    void convertsUnifiedKoreanGridOriginToLatitudeAndLongitude() {
        var address = HospitalAddresses.project("기본주소", "2층", 1_000_000, 2_000_000);
        assertEquals(38.0, address.latitude().doubleValue(), 0.000001);
        assertEquals(127.5, address.longitude().doubleValue(), 0.000001);
        assertEquals("기본주소 2층", address.display());
    }

    @Test
    void rejectsCoordinatesOutsideKorea() {
        assertThrows(BadRequestException.class, () -> HospitalAddresses.project("기본주소", null, 0, 0));
    }
}
