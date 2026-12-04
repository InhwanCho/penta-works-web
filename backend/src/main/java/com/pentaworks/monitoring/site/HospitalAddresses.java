package com.pentaworks.monitoring.site;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pentaworks.monitoring.common.BadRequestException;
import java.io.IOException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.Map;
import org.locationtech.proj4j.CRSFactory;
import org.locationtech.proj4j.CoordinateTransformFactory;
import org.locationtech.proj4j.ProjCoordinate;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class HospitalAddresses {
    private static final String HOST = "https://business.juso.go.kr/addrlink/";
    private static final String[] BUILDING_KEYS = {"admCd", "rnMgtSn", "udrtYn", "buldMnnm", "buldSlno"};
    private static final java.util.regex.Pattern ROAD_ADDRESS_PREFIX =
        java.util.regex.Pattern.compile("^(.+?(?:대로|로|길)\\s+\\d+(?:-\\d+)?)(?=\\s|[,(:]|$)");
    private final JdbcTemplate db;
    private final ObjectMapper json;
    private final String addressKey;
    private final String coordinateKey;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();

    public HospitalAddresses(JdbcTemplate db, ObjectMapper json,
                             @Value("${JUSO_ADDRESS_KEY:}") String addressKey,
                             @Value("${JUSO_COORDINATE_KEY:}") String coordinateKey) {
        this.db = db;
        this.json = json;
        this.addressKey = addressKey;
        this.coordinateKey = coordinateKey;
    }

    public record Address(String base, String detail, BigDecimal latitude, BigDecimal longitude) {
        public String display() {
            return detail == null ? base : base + " " + detail;
        }
    }

    public boolean configured() {
        return !addressKey.isBlank() && !coordinateKey.isBlank();
    }

    public record Codes(String bcode, String sigunguCode, String roadnameCode, String buildingCode) {}

    private Address fromSelection(String base, String detail, Codes codes) {
        var number = java.util.regex.Pattern.compile("\\s+(지하\\s*)?(\\d+)(?:-(\\d+))?$").matcher(base);
        if (!number.find() || codes.bcode() == null || codes.sigunguCode() == null ||
            codes.roadnameCode() == null || codes.buildingCode() == null || codes.buildingCode().isBlank()) {
            throw new UnmatchedAddressException();
        }
        var parameters = Map.of("admCd", codes.bcode(), "rnMgtSn", codes.sigunguCode() + codes.roadnameCode(),
            "udrtYn", number.group(1) == null ? "0" : "1", "buldMnnm", number.group(2),
            "buldSlno", number.group(3) == null ? "0" : number.group(3));
        for (var row : request("addrCoordApi.do", coordinateKey, parameters)) {
            if (codes.buildingCode().equals(row.path("bdMgtSn").asText())) {
                return project(base, detail, row.path("entX").asDouble(Double.NaN), row.path("entY").asDouble(Double.NaN));
            }
        }
        throw new UnmatchedAddressException();
    }

    public Address forSave(String siteId, String submittedBase, String submittedDetail, Codes codes) {
        if (submittedBase == null || submittedBase.isBlank()) {
            if (submittedDetail != null && !submittedDetail.isBlank()) {
                throw new BadRequestException("기본주소를 먼저 검색해주세요.");
            }
            return null;
        }
        String base = submittedBase.trim();
        String detail = submittedDetail == null || submittedDetail.isBlank() ? null : submittedDetail.trim();
        if (base.length() + (detail == null ? 0 : detail.length() + 1) > 255) {
            throw new BadRequestException("기본주소와 상세주소를 합쳐 255자 이내로 입력해주세요.");
        }

        if (codes != null) return fromSelection(base, detail, codes);
        Address stored = db.query("""
            SELECT address,base_address,address_detail,latitude,longitude FROM site_profile
            WHERE site_id=? FOR UPDATE
            """, rs -> {
            if (!rs.next()) return null;
            String storedBase = rs.getString("base_address");
            if (base.equals(storedBase) && rs.getBigDecimal("latitude") != null && rs.getBigDecimal("longitude") != null) {
                return new Address(base, detail, rs.getBigDecimal("latitude"), rs.getBigDecimal("longitude"));
            }
            if (detail == null && base.equals(rs.getString("address"))) {
                return new Address(storedBase == null ? base : storedBase, rs.getString("address_detail"),
                    rs.getBigDecimal("latitude"), rs.getBigDecimal("longitude"));
            }
            return null;
        }, siteId);
        if (stored != null) return stored;
        if (detail == null && Boolean.TRUE.equals(db.queryForObject("""
            SELECT EXISTS(SELECT 1 FROM workspace_office_snapshot o
                LEFT JOIN site_profile p ON p.site_id=o.site_id
                WHERE o.site_id=? AND NULLIF(p.address,'') IS NULL
                  AND TRIM(JSON_UNQUOTE(JSON_EXTRACT(o.response_json,'$.site.address')))=?)
            """, Boolean.class, siteId, base))) {
            return new Address(base, null, null, null);
        }
        return lookup(base, detail, false);
    }

    public void saveCoordinates(String siteId, Address address) {
        db.update("UPDATE site_profile SET base_address=?,address_detail=?,latitude=?,longitude=? WHERE site_id=?",
            address == null ? null : address.base(), address == null ? null : address.detail(),
            address == null ? null : address.latitude(), address == null ? null : address.longitude(), siteId);
    }

    Address lookup(String base, String detail, boolean legacy) {
        if (!configured()) throw new BadRequestException("주소 좌표 조회 설정이 필요합니다. 관리자에게 문의해주세요.");

        // Legacy addresses may have floor, suite or building notes after the road address.
        var keywords = new ArrayList<String>();
        keywords.add(base);
        if (legacy) {
            var road = ROAD_ADDRESS_PREFIX.matcher(base);
            if (road.find() && !road.group(1).equals(base)) keywords.add(road.group(1));
        }
        for (String keyword : keywords) {
            JsonNode rows = request("addrLinkApi.do", addressKey, Map.of("keyword", keyword, "currentPage", "1", "countPerPage", "20"));
            var matches = new LinkedHashMap<String, JsonNode>();
            for (JsonNode row : rows) {
                if (same(keyword, row.path("roadAddrPart1").asText()) ||
                    same(keyword, row.path("roadAddr").asText()) || same(keyword, row.path("jibunAddr").asText())) {
                    matches.put(row.path("bdMgtSn").asText(), row);
                }
            }
            if (matches.size() != 1 || matches.containsKey("")) continue;
            JsonNode building = matches.values().iterator().next();
            Map<String, String> ids = new LinkedHashMap<>();
            for (String key : BUILDING_KEYS) ids.put(key, building.path(key).asText());
            if (ids.values().stream().anyMatch(String::isBlank)) break;
            JsonNode coordinates = request("addrCoordApi.do", coordinateKey, ids);
            if (!coordinates.isArray() || coordinates.isEmpty()) break;
            JsonNode point = coordinates.get(0);
            double x = point.path("entX").asDouble(Double.NaN);
            double y = point.path("entY").asDouble(Double.NaN);
            if (!Double.isFinite(x) || !Double.isFinite(y)) break;
            String extra = keyword.equals(base) ? detail : base.substring(keyword.length()).stripLeading();
            if (extra != null && extra.isBlank()) extra = null;
            return project(building.path("roadAddrPart1").asText(keyword), extra, x, y);
        }
        throw new UnmatchedAddressException();
    }

    private static boolean same(String left, String right) {
        return left.replaceAll("\\s+", "").equals(right.replaceAll("\\s+", ""));
    }

    static Address project(String base, String detail, double x, double y) {
        var crs = new CRSFactory();
        var source = crs.createFromParameters("Korea 2000 Unified CS",
            "+proj=tmerc +lat_0=38 +lon_0=127.5 +k=0.9996 +x_0=1000000 +y_0=2000000 +ellps=GRS80 +units=m");
        var target = crs.createFromParameters("WGS84", "+proj=longlat +datum=WGS84");
        var output = new ProjCoordinate();
        new CoordinateTransformFactory().createTransform(source, target).transform(new ProjCoordinate(x, y), output);
        if (!(output.x >= 124 && output.x <= 132 && output.y >= 32 && output.y <= 40)) {
            throw new BadRequestException("주소 좌표가 국내 범위를 벗어났습니다.");
        }
        return new Address(base, detail, BigDecimal.valueOf(output.y).setScale(7, RoundingMode.HALF_UP),
            BigDecimal.valueOf(output.x).setScale(7, RoundingMode.HALF_UP));
    }

    private JsonNode request(String endpoint, String key, Map<String, String> parameters) {
        var query = new StringBuilder("resultType=json&confmKey=").append(encode(key));
        parameters.forEach((name, value) -> query.append('&').append(name).append('=').append(encode(value)));
        try {
            var request = HttpRequest.newBuilder(URI.create(HOST + endpoint + "?" + query))
                .timeout(Duration.ofSeconds(5)).GET().build();
            var response = http.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (response.statusCode() != 200) throw unavailable();
            JsonNode results = json.readTree(response.body()).path("results");
            if (!"0".equals(results.path("common").path("errorCode").asText())) throw unavailable();
            return results.path("juso");
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw unavailable();
        } catch (IOException error) {
            throw unavailable();
        }
    }

    private static String encode(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8);
    }

    static class UnmatchedAddressException extends BadRequestException {
        UnmatchedAddressException() {
            super("주소의 좌표를 확인할 수 없습니다. 주소를 다시 검색해주세요.");
        }
    }

    private static BadRequestException unavailable() {
        return new BadRequestException("행정안전부 주소 좌표 조회에 실패했습니다. 잠시 후 다시 시도해주세요.");
    }
}
