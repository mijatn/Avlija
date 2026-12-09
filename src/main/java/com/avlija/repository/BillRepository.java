package com.avlija.repository;

import com.avlija.model.BillSummary;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

@Repository
public class BillRepository {

    private static final Logger log = LoggerFactory.getLogger(BillRepository.class);

    private static final String NIGHTAUDIT_FILTER =
            "b.nightauditid = (SELECT TOP 1 id FROM avlija.dbo.nightaudit WHERE ddate = ? " +
            "ORDER BY CASE WHEN closingttime IS NULL THEN 0 ELSE 1 END, id DESC) ";

    private final JdbcTemplate jdbc;

    public BillRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public List<BillSummary> getSummary(String targetDate, int waiterId, List<Integer> billNumbers, String racunDate) {
        String placeholders = String.join(",", Collections.nCopies(billNumbers.size(), "?"));
        StringBuilder sql = new StringBuilder(
                "SELECT bd.articleid, bd.articlename, a.code AS article_code, SUM(bd.quantity) AS total_qty, " +
                "bd.price AS total_price, SUM(bd.quantity * bd.price) AS total " +
                "FROM avlija.dbo.bill b " +
                "INNER JOIN avlija.dbo.billdetails bd ON b.id = bd.billid " +
                "INNER JOIN avlija.dbo.article a ON a.id = bd.articleid " +
                "WHERE " + NIGHTAUDIT_FILTER +
                "AND b.waiterid = ? AND b.[number] IN (" + placeholders + ")");
        List<Object> params = new ArrayList<>();
        params.add(targetDate);
        params.add(waiterId);
        params.addAll(billNumbers);
        if (racunDate != null && !racunDate.isEmpty()) {
            sql.append(" AND b.ddate = ?");
            params.add(racunDate);
        }
        sql.append(" GROUP BY bd.articleid, bd.articlename, a.code, bd.price");

        log.debug("Executing bill summary query for date={} waiter={} racun={}", targetDate, waiterId, racunDate);
        return jdbc.query(sql.toString(), params.toArray(), (rs, rowNum) -> {
            BillSummary b = new BillSummary();
            b.setArticleId(rs.getInt("articleid"));
            b.setArticleName(rs.getString("articlename"));
            b.setArticleCode(rs.getString("article_code"));
            b.setTotalQty(rs.getBigDecimal("total_qty"));
            b.setTotalPrice(rs.getBigDecimal("total_price"));
            b.setTotal(rs.getBigDecimal("total"));
            return b;
        });
    }

    public List<Integer> findExistingBillNumbers(String targetDate, int waiterId, List<Integer> billNumbers, String racunDate) {
        String placeholders = String.join(",", Collections.nCopies(billNumbers.size(), "?"));
        StringBuilder sql = new StringBuilder(
                "SELECT b.[number] FROM avlija.dbo.bill b " +
                "WHERE " + NIGHTAUDIT_FILTER +
                "AND b.waiterid = ? AND b.[number] IN (" + placeholders + ")");
        List<Object> params = new ArrayList<>();
        params.add(targetDate);
        params.add(waiterId);
        params.addAll(billNumbers);
        if (racunDate != null && !racunDate.isEmpty()) {
            sql.append(" AND b.ddate = ?");
            params.add(racunDate);
        }

        return jdbc.queryForList(sql.toString(), Integer.class, params.toArray());
    }

    /** Ids of the given bills that still exist; used to detect bills reversed (deleted) by the POS. */
    public List<Integer> findExistingBillIds(List<Integer> billIds) {
        if (billIds == null || billIds.isEmpty()) return Collections.emptyList();
        String placeholders = String.join(",", Collections.nCopies(billIds.size(), "?"));
        String sql = "SELECT id FROM avlija.dbo.bill WHERE id IN (" + placeholders + ")";
        log.debug("Checking which bill IDs still exist: {}", billIds);
        return jdbc.queryForList(sql, Integer.class, billIds.toArray());
    }

    public Integer getBillNumberById(int billId) {
        List<Integer> r = jdbc.queryForList("SELECT [number] FROM avlija.dbo.bill WHERE id = ?", Integer.class, billId);
        return r.isEmpty() ? null : r.get(0);
    }

    public String getMaxDate() {
        String sql = "SELECT CONVERT(varchar, MAX(ddate), 23) FROM avlija.dbo.bill";
        return jdbc.queryForObject(sql, String.class);
    }

    public Integer getInvoiceNumberForBill(String targetDate, int waiterId, int billNumber, String racunDate) {
        StringBuilder sql = new StringBuilder(
                "SELECT TOP 1 i.[number] FROM avlija.dbo.bill b " +
                "INNER JOIN avlija.dbo.invoice_bill ib ON ib.billid = b.id " +
                "INNER JOIN avlija.dbo.invoice i ON i.id = ib.invoiceid " +
                "WHERE " + NIGHTAUDIT_FILTER +
                "AND b.waiterid = ? AND b.[number] = ?");
        List<Object> params = new ArrayList<>();
        params.add(targetDate);
        params.add(waiterId);
        params.add(billNumber);
        if (racunDate != null && !racunDate.isEmpty()) {
            sql.append(" AND b.ddate = ?");
            params.add(racunDate);
        }
        List<Integer> results = jdbc.queryForList(sql.toString(), Integer.class, params.toArray());
        return results.isEmpty() ? null : results.get(0);
    }

    public java.math.BigDecimal getBillTotal(String targetDate, int waiterId, int billNumber, String racunDate) {
        StringBuilder sql = new StringBuilder(
                "SELECT TOP 1 b.total FROM avlija.dbo.bill b " +
                "WHERE " + NIGHTAUDIT_FILTER +
                "AND b.waiterid = ? AND b.[number] = ?");
        List<Object> params = new ArrayList<>();
        params.add(targetDate);
        params.add(waiterId);
        params.add(billNumber);
        if (racunDate != null && !racunDate.isEmpty()) {
            sql.append(" AND b.ddate = ?");
            params.add(racunDate);
        }
        List<java.math.BigDecimal> results = jdbc.queryForList(sql.toString(), java.math.BigDecimal.class, params.toArray());
        return results.isEmpty() ? null : results.get(0);
    }

    public Integer resolveBillId(String targetDate, int waiterId, int billNumber, String racunDate) {
        StringBuilder sql = new StringBuilder(
                "SELECT TOP 1 b.id FROM avlija.dbo.bill b " +
                "WHERE " + NIGHTAUDIT_FILTER +
                "AND b.waiterid = ? AND b.[number] = ?");
        List<Object> params = new ArrayList<>();
        params.add(targetDate);
        params.add(waiterId);
        params.add(billNumber);
        if (racunDate != null && !racunDate.isEmpty()) {
            sql.append(" AND b.ddate = ?");
            params.add(racunDate);
        }
        List<Integer> results = jdbc.queryForList(sql.toString(), Integer.class, params.toArray());
        return results.isEmpty() ? null : results.get(0);
    }

    public List<BillSummary> getSummaryByIds(List<Integer> billIds) {
        String placeholders = String.join(",", Collections.nCopies(billIds.size(), "?"));
        String sql = "SELECT bd.articleid, bd.articlename, a.code AS article_code, SUM(bd.quantity) AS total_qty, " +
                "bd.price AS total_price, SUM(bd.quantity * bd.price) AS total " +
                "FROM avlija.dbo.bill b " +
                "INNER JOIN avlija.dbo.billdetails bd ON b.id = bd.billid " +
                "INNER JOIN avlija.dbo.article a ON a.id = bd.articleid " +
                "WHERE b.id IN (" + placeholders + ") " +
                "GROUP BY bd.articleid, bd.articlename, a.code, bd.price";
        Object[] params = billIds.stream().map(id -> (Object) id).toArray();
        log.debug("Executing bill summary by IDs: {}", billIds);
        return jdbc.query(sql, params, (rs, rowNum) -> {
            BillSummary b = new BillSummary();
            b.setArticleId(rs.getInt("articleid"));
            b.setArticleName(rs.getString("articlename"));
            b.setArticleCode(rs.getString("article_code"));
            b.setTotalQty(rs.getBigDecimal("total_qty"));
            b.setTotalPrice(rs.getBigDecimal("total_price"));
            b.setTotal(rs.getBigDecimal("total"));
            return b;
        });
    }

    public List<Integer> getWaitersByDate(String targetDate, String racunDate) {
        StringBuilder sql = new StringBuilder(
                "SELECT DISTINCT b.waiterid FROM avlija.dbo.bill b " +
                "WHERE " + NIGHTAUDIT_FILTER);
        List<Object> params = new ArrayList<>();
        params.add(targetDate);
        if (racunDate != null && !racunDate.isEmpty()) {
            sql.append("AND b.ddate = ?");
            params.add(racunDate);
        }
        sql.append(" ORDER BY b.waiterid");
        log.debug("Resolving waiters with bills for date={} racun={}", targetDate, racunDate);
        return jdbc.queryForList(sql.toString(), Integer.class, params.toArray());
    }

    public List<Map<String, Object>> getBillsByDateAndWaiter(String targetDate, int waiterId, String racunDate) {
        StringBuilder sql = new StringBuilder(
                "SELECT b.id AS bid, b.[number] AS num, b.total AS tot, i.[number] AS inv " +
                "FROM avlija.dbo.bill b " +
                "LEFT JOIN avlija.dbo.invoice_bill ib ON ib.billid = b.id " +
                "LEFT JOIN avlija.dbo.invoice i ON i.id = ib.invoiceid " +
                "WHERE " + NIGHTAUDIT_FILTER +
                "AND b.waiterid = ?");
        List<Object> params = new ArrayList<>();
        params.add(targetDate);
        params.add(waiterId);
        if (racunDate != null && !racunDate.isEmpty()) {
            sql.append(" AND b.ddate = ?");
            params.add(racunDate);
        }
        sql.append(" ORDER BY b.[number]");
        log.debug("Resolving bills for date={} waiter={} racun={}", targetDate, waiterId, racunDate);
        return jdbc.query(sql.toString(), (rs, rowNum) -> {
            Map<String, Object> m = new HashMap<>();
            m.put("id", rs.getInt("bid"));
            m.put("number", rs.getInt("num"));
            m.put("total", rs.getBigDecimal("tot"));
            int inv = rs.getInt("inv");
            m.put("invoice_number", rs.wasNull() ? null : inv);
            return m;
        }, params.toArray());
    }

    public List<Integer> getBillIdsByNumbers(String targetDate, int waiterId, List<Integer> billNumbers, String racunDate) {
        String placeholders = String.join(",", Collections.nCopies(billNumbers.size(), "?"));
        StringBuilder sql = new StringBuilder(
                "SELECT b.id FROM avlija.dbo.bill b " +
                "WHERE " + NIGHTAUDIT_FILTER +
                "AND b.waiterid = ? AND b.[number] IN (" + placeholders + ")");
        List<Object> params = new ArrayList<>();
        params.add(targetDate);
        params.add(waiterId);
        params.addAll(billNumbers);
        if (racunDate != null && !racunDate.isEmpty()) {
            sql.append(" AND b.ddate = ?");
            params.add(racunDate);
        }

        log.debug("Resolving bill IDs for date={} waiter={} numbers={} racun={}", targetDate, waiterId, billNumbers, racunDate);
        return jdbc.queryForList(sql.toString(), Integer.class, params.toArray());
    }

    public String getActiveNightAuditDate() {
        String sql = "SELECT TOP 1 CONVERT(varchar, ddate, 23) FROM avlija.dbo.nightaudit " +
                "WHERE closingttime IS NULL ORDER BY id DESC";
        List<String> results = jdbc.queryForList(sql, String.class);
        return results.isEmpty() ? null : results.get(0);
    }
}