package com.pentaworks.monitoring.config;

import java.util.Arrays;
import java.util.List;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

@Configuration
@EnableWebSecurity
@EnableConfigurationProperties(AppProperties.class)
public class SecurityConfig {
    @Bean
    PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder(12);
    }

    @Bean
    SecurityFilterChain securityFilterChain(HttpSecurity http, com.pentaworks.monitoring.auth.JwtTokens tokens,
                                            com.pentaworks.monitoring.auth.SessionRegistry sessions) throws Exception {
        return http
            .csrf(csrf -> csrf.disable())
            .cors(cors -> {})
            .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .addFilterBefore(new com.pentaworks.monitoring.auth.JwtAuthenticationFilter(tokens, sessions),
                org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter.class)
            .exceptionHandling(errors -> errors.authenticationEntryPoint((request, response, error) -> {
                response.setStatus(401);
                response.setContentType("application/json");
                response.getWriter().write("{\"message\":\"Unauthorized\"}");
            }))
            .authorizeHttpRequests(auth -> auth
                .requestMatchers(org.springframework.http.HttpMethod.POST,
                    "/api/v1/integrations/google-calendar/webhook",
                    "/api/v1/auth/login", "/api/v1/auth/refresh", "/api/v1/auth/logout",
                    "/api/v1/auth/invitations/*/accept", "/api/v1/auth/password-resets/*").permitAll()
                .requestMatchers(org.springframework.http.HttpMethod.GET,
                    "/api/v1/auth/invitations/*", "/api/v1/auth/password-resets/*",
                    "/api/v1/integrations/google-calendar/callback").permitAll()
                .requestMatchers(org.springframework.http.HttpMethod.GET, "/actuator/health", "/api/v1/monitor").permitAll()
                .requestMatchers("/api/v1/platform/**").hasRole("PLATFORM_ADMIN")
                .requestMatchers(org.springframework.http.HttpMethod.PATCH, "/api/v1/alerts/cooling-types/*").hasRole("PLATFORM_ADMIN")
                .requestMatchers(org.springframework.http.HttpMethod.PATCH, "/api/v1/alerts/events/*/acknowledge")
                    .authenticated()
                .requestMatchers(org.springframework.http.HttpMethod.PATCH, "/api/v1/alerts/events/acknowledge")
                    .authenticated()
                .requestMatchers("/api/v1/alerts/recipients", "/api/v1/alerts/recipients/**")
                    .authenticated()
                .requestMatchers(org.springframework.http.HttpMethod.PATCH,
                    "/api/v1/alerts/thresholds/*", "/api/v1/alerts/thresholds/*/metrics/*",
                    "/api/v1/alerts/policy/*", "/api/v1/alerts/psi-thresholds/*",
                    "/api/v1/alerts/notification-preferences", "/api/v1/alerts/delivery-options").authenticated()
                .requestMatchers(org.springframework.http.HttpMethod.PATCH, "/api/v1/alerts/**")
                    .hasAnyRole("PLATFORM_ADMIN", "SUPER_ADMIN", "ADMIN")
                .requestMatchers("/api/v1/admin/**").hasAnyRole("PLATFORM_ADMIN", "SUPER_ADMIN", "ADMIN")
                .requestMatchers("/api/v1/**").authenticated()
                .anyRequest().denyAll())
            .build();
    }

    @Bean
    CorsConfigurationSource corsConfigurationSource(AppProperties properties) {
        CorsConfiguration config = new CorsConfiguration();
        config.setAllowedOrigins(Arrays.stream(properties.cors().allowedOrigins().split(","))
            .map(String::trim).filter(value -> !value.isBlank()).toList());
        config.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        config.setAllowedHeaders(List.of("Authorization", "Content-Type", "X-Request-Id"));
        config.setExposedHeaders(List.of("Authorization", "X-Request-Id"));
        config.setAllowCredentials(true);
        config.setMaxAge(3600L);
        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", config);
        return source;
    }
}
