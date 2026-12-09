package com.avlija.repository;

import org.springframework.context.annotation.Primary;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.util.List;

/**
 * Test/"mock" profile only. H2 can't parse SQL Server's {@code CONVERT(varchar, x, 23)}, so the two
 * queries that use it are replaced with an H2 equivalent. Every other query runs unchanged.
 */
@Repository
@Primary
@Profile("mock")
public class MockBillRepository extends BillRepository {

    private final JdbcTemplate jdbc;

    public MockBillRepository(JdbcTemplate jdbc) {
        super(jdbc);
        this.jdbc = jdbc;
    }

    @Override
    public String getMaxDate() {
        return jdbc.queryForObject("SELECT FORMATDATETIME(MAX(ddate), 'yyyy-MM-dd') FROM avlija.dbo.bill", String.class);
    }

    @Override
    public String getActiveNightAuditDate() {
        List<String> results = jdbc.queryForList(
                "SELECT TOP 1 FORMATDATETIME(ddate, 'yyyy-MM-dd') FROM avlija.dbo.nightaudit " +
                "WHERE closingttime IS NULL ORDER BY id DESC", String.class);
        return results.isEmpty() ? null : results.get(0);
    }
}
