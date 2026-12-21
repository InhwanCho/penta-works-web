package com.pentaworks.monitoring.config;

import jakarta.servlet.ServletException;
import java.io.IOException;
import java.util.concurrent.TimeUnit;
import org.apache.catalina.connector.Request;
import org.apache.catalina.connector.Response;
import org.apache.catalina.valves.ValveBase;
import org.slf4j.LoggerFactory;
import org.springframework.boot.web.embedded.tomcat.TomcatServletWebServerFactory;
import org.springframework.boot.web.server.WebServerFactoryCustomizer;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerMapping;

/** Only mapped route templates, never query strings, identifiers or payloads. */
@Component
public class ApiPerformance implements WebServerFactoryCustomizer<TomcatServletWebServerFactory> {
    private static final org.slf4j.Logger LOG = LoggerFactory.getLogger(ApiPerformance.class);

    // Measure only the named read, including JDBC mapping. No SQL or parameters in logs.
    public static <T> T read(String operation, java.util.function.Supplier<T> query) {
        long start = System.nanoTime();
        try {
            return query.get();
        } finally {
            long ms = TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-start);
            if (ms >= 250) LOG.warn("slow_read operation={} ms={}",operation,ms);
        }
    }

    @Override public void customize(TomcatServletWebServerFactory factory) {
        factory.addContextValves(new ValveBase(true) {
            @Override public void invoke(Request request, Response response) throws IOException, ServletException {
                long start = System.nanoTime();
                try {
                    getNext().invoke(request,response);
                } finally {
                    Object route = request.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE);
                    if (route != null && route.toString().startsWith("/api/")) {
                        long ms = TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-start);
                        long bytes = response.getContentWritten();
                        var event = ms >= 1000 ? LOG.atWarn() : LOG.atInfo();
                        event.log("api_perf method={} route={} status={} ms={} bytes={} slow={}",
                            request.getMethod(),route,response.getStatus(),ms,bytes,ms>=1000);
                    }
                }
            }
        });
    }
}
