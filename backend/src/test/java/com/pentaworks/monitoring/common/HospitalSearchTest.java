package com.pentaworks.monitoring.common;

import java.util.ArrayList;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class HospitalSearchTest {
    @Test void workspaceMatchesDubeolsikAndHangulInitials() {
        for (String term : new String[]{"qftf", "ㅂㄹㅅㄹ", "qㄹ tf"}) {
            var args = new ArrayList<Object>();
            assertTrue(HospitalSearch.WORKSPACE.orInitials(term, args).contains("REGEXP ?"));
            String pattern = (String) args.get(0);
            assertTrue("바른사랑".matches(pattern));
            assertFalse("바른서울".matches(pattern));
        }
        var args = new ArrayList<Object>();
        assertEquals("", HospitalSearch.WORKSPACE.orInitials("q.*", args));
        assertTrue(args.isEmpty());
    }
}
