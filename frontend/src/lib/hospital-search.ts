const initials = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";

const keys = "rRseEfaqQtTdwWczxvg";

function initialQuery(query: string) {
  let result = "";
  for (const char of query.replace(/\s/g, "")) {
    if (initials.includes(char)) {
      result += char;
      continue;
    }
    const index = keys.includes(char) ? keys.indexOf(char) : keys.indexOf(char.toLowerCase());
    if (index < 0) return "";
    result += initials[index];
  }
  return result;
}

// Only hospital names participate in initial matching. Equipment and address keep literal matching.
export function hospitalNameMatcher(query: string) {
  const normalized = query.trim().normalize("NFC");
  const term = normalized.toLowerCase();
  const compact = initialQuery(normalized);
  return (name: string) => {
    const value = name.normalize("NFC").toLowerCase();
    if (value.includes(term)) return true;
    return !!compact && value.replace(/\s/g, "").replace(/[가-힣]/g, c =>
      initials[Math.floor((c.charCodeAt(0) - 0xac00) / 588)]
    ).includes(compact);
  };
}
