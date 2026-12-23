const initials = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";

// Only hospital names participate in initial matching. Equipment and address keep literal matching.
export function hospitalNameMatcher(query: string) {
  const term = query.trim().normalize("NFC").toLowerCase();
  const compact = term.replace(/\s/g, "");
  const initialOnly = !!compact && [...compact].every(c => initials.includes(c));
  return (name: string) => {
    const value = name.normalize("NFC").toLowerCase();
    if (value.includes(term)) return true;
    return initialOnly && value.replace(/\s/g, "").replace(/[가-힣]/g, c =>
      initials[Math.floor((c.charCodeAt(0) - 0xac00) / 588)]
    ).includes(compact);
  };
}
