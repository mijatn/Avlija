package com.avlija.mock;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.HashMap;
import java.util.Map;

/**
 * Mock-profile-only helper for demoing POS reversals in the UI. The real POS hard-deletes
 * bill/billdetails rows mid-session and no endpoint in this app can do that, so manual testing
 * of the reversed-bill guard needs this. Lives in test sources: it is on the classpath only for
 * mock runs and tests, never in the production jar.
 */
@RestController
@Profile("mock")
@RequestMapping("/mock")
public class MockReversalController {

    @Autowired
    private JdbcTemplate jdbc;

    /** Simulates the POS reversal: hard-delete the bill and its details (as the POS does). */
    @PostMapping("/reverse")
    public Map<String, Object> reverse(
            @RequestParam(value = "bill_id", required = false) Integer billId,
            @RequestParam(value = "waiter_id", required = false) Integer waiterId,
            @RequestParam(value = "bill_number", required = false) Integer billNumber) {
        Integer id = billId != null ? billId : resolve(waiterId, billNumber);
        if (id == null) return error("bill not found");
        int details = jdbc.update("DELETE FROM avlija.dbo.billdetails WHERE billid = ?", id);
        int bills = jdbc.update("DELETE FROM avlija.dbo.bill WHERE id = ?", id);
        Map<String, Object> r = new HashMap<>();
        r.put("reversed_bill_id", id);
        r.put("deleted_bill_rows", bills);
        r.put("deleted_detail_rows", details);
        return r;
    }

    /** Puts a reversed mock bill back so the demo can continue without restarting the app. */
    @PostMapping("/restore")
    public Map<String, Object> restore(
            @RequestParam(value = "bill_id", required = false) Integer billId,
            @RequestParam(value = "waiter_id", required = false) Integer waiterId,
            @RequestParam(value = "bill_number", required = false) Integer billNumber) {
        Integer id = billId;
        if (id == null && waiterId != null && billNumber != null) {
            // the bill row is (usually) gone — that's the point — so resolve from the mock data
            // layout instead of querying: id = 30 * (waiter - 1) + number, valid ids are 1..60
            id = 30 * (waiterId - 1) + billNumber;
        }
        if (id == null || id < 1 || id > 60) return error("bill_id or waiter_id+bill_number (1..30) required");
        Integer exists = jdbc.queryForObject(
                "SELECT COUNT(*) FROM avlija.dbo.bill WHERE id = ?", Integer.class, id);
        if (exists > 0) {
            Map<String, Object> r = new HashMap<>();
            r.put("restored_bill_id", id);
            r.put("restored", false);
            return r;
        }
        // mock data layout (data-mock.sql): id = 30 * (waiter - 1) + number, all on 2026-12-08
        int number = ((id - 1) % 30) + 1;
        int waiter = ((id - 1) / 30) + 1;
        jdbc.update("INSERT INTO avlija.dbo.bill (id, \"number\", ddate, total, waiterid, nightauditid) " +
                "VALUES (?, ?, DATE '2026-12-08', 1000, ?, 1)", id, number, waiter);
        jdbc.update("INSERT INTO avlija.dbo.billdetails (billid, articleid, articlename, quantity, price) " +
                "VALUES (?, 1, 'Pivo', 2, 200)", id);
        jdbc.update("INSERT INTO avlija.dbo.billdetails (billid, articleid, articlename, quantity, price) " +
                "VALUES (?, 2, 'Cevapi', 1, 600)", id);
        Map<String, Object> r = new HashMap<>();
        r.put("restored_bill_id", id);
        r.put("restored", true);
        return r;
    }

    private Integer resolve(Integer waiterId, Integer billNumber) {
        if (waiterId == null || billNumber == null) return null;
        java.util.List<Integer> ids = jdbc.queryForList(
                "SELECT TOP 1 id FROM avlija.dbo.bill WHERE waiterid = ? AND \"number\" = ?",
                Integer.class, waiterId, billNumber);
        return ids.isEmpty() ? null : ids.get(0);
    }

    private static Map<String, Object> error(String msg) {
        Map<String, Object> r = new HashMap<>();
        r.put("error", msg);
        return r;
    }
}
