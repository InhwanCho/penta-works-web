package com.pentaworks.monitoring.common;

import java.util.List;

public enum HospitalSearch {
    WORKSPACE("COALESCE(h.name,s.name)"), ALERT("s.name"), CALENDAR("hospital.name");

    private final String nameColumn;
    HospitalSearch(String nameColumn) { this.nameColumn = nameColumn; }

    /** Append inside the existing text-search group, leaving access and date filters outside. */
    public String orInitials(String term, List<Object> args) {
        if (term.isBlank()) return "";
        // Generate ranges exclusively from known initial consonants, never from raw regex input.
        String initials="ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
        String keys="rRseEfaqQtTdwWczxvg";
        var pattern=new StringBuilder();
        for (char c:term.toCharArray()) {
            if (Character.isWhitespace(c)) continue;
            int index=initials.indexOf(c);
            if (index<0) index=keys.indexOf(c);
            if (index<0) index=keys.indexOf(Character.toLowerCase(c));
            if (index<0) return "";
            int first=0xAC00+index*588;
            pattern.append('[').append((char)first).append('-').append((char)(first+587)).append(']');
        }
        args.add(pattern.toString());
        return " OR REPLACE("+nameColumn+",' ','') REGEXP ?";
    }
}
