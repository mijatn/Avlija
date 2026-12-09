package com.avlija;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import java.util.Collections;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * A bill can be reversed (hard-deleted by the POS) while a group invoice is being built on it.
 * Every save/print path must then reject the request with 409 and name the reversed bill instead
 * of silently dropping it from the totals. Uses waiter 2's bills (ids 41-44 = numbers 11-14),
 * which BillConcurrencyTest doesn't touch; each test restores whatever it reversed, so the two
 * classes can share the Spring context in any order.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("mock")
class ReversedBillTest {

    private static final String DATE = "2026-12-08";
    /** Waiter 2, bills 11-14 -> ids 41-44 (mock data: id = 30 + number). */
    private static final int[] IDS = {41, 42, 43, 44};

    @Autowired TestRestTemplate http;
    @Autowired JdbcTemplate jdbc;

    /** Simulates the POS reversal: bill + billdetails rows are hard-deleted (the schema has no FKs). */
    private void reverseBill(int billId) {
        jdbc.update("DELETE FROM avlija.dbo.billdetails WHERE billid = ?", billId);
        jdbc.update("DELETE FROM avlija.dbo.bill WHERE id = ?", billId);
    }

    @AfterEach
    void restoreReversedBills() {
        for (int id : IDS) {
            if (count("SELECT COUNT(*) FROM avlija.dbo.bill WHERE id = " + id) == 0) {
                int number = ((id - 1) % 30) + 1;
                int waiter = ((id - 1) / 30) + 1;
                jdbc.update("INSERT INTO avlija.dbo.bill (id, \"number\", ddate, total, waiterid, nightauditid) " +
                        "VALUES (" + id + ", " + number + ", DATE '" + DATE + "', 1000, " + waiter + ", 1)");
                jdbc.update("INSERT INTO avlija.dbo.billdetails (billid, articleid, articlename, quantity, price) " +
                        "VALUES (" + id + ", 1, 'Pivo', 2, 200)");
                jdbc.update("INSERT INTO avlija.dbo.billdetails (billid, articleid, articlename, quantity, price) " +
                        "VALUES (" + id + ", 2, 'Cevapi', 1, 600)");
            }
            // drop any link a test may have left behind
            jdbc.update("DELETE FROM avlija.dbo.invoice_bill WHERE billid = ?", id);
        }
    }

    private ResponseEntity<Map> post(String path) {
        return http.postForEntity(path, null, Map.class);
    }

    private int count(String sql) {
        return jdbc.queryForObject(sql, Integer.class);
    }

    private static void assertReversed(ResponseEntity<Map> r, String mustName) {
        assertEquals(HttpStatus.CONFLICT, r.getStatusCode(), "expected 409, body: " + r.getBody());
        String message = String.valueOf(r.getBody().get("message"));
        assertTrue(message.contains("storniran"), "reversal message expected, got: " + message);
        if (mustName != null) {
            assertTrue(message.contains(mustName), "message must name bill " + mustName + ", got: " + message);
        }
    }

    private static List<?> missingIds(ResponseEntity<Map> r) {
        return (List<?>) r.getBody().get("missing_bill_ids");
    }

    private static List<?> missingNumbers(ResponseEntity<Map> r) {
        return (List<?>) r.getBody().get("missing_bill_numbers");
    }

    @Test
    void summaryByIdsRejectsReversedBill() {
        reverseBill(41);

        ResponseEntity<Map> r = http.getForEntity(
                "/bills/summary-by-ids?bill_ids=41&bill_ids=42", Map.class);
        assertReversed(r, null);   // row is gone, so the server can only report the id
        assertEquals(Collections.singletonList(41), missingIds(r));
        assertEquals(Collections.emptyList(), missingNumbers(r));

        // the surviving bill still summarizes
        List<?> ok = http.getForObject("/bills/summary-by-ids?bill_ids=42", List.class);
        assertEquals(2, ok.size());
    }

    @Test
    void saveByIdsRejectsReversedBillWithoutCreatingInvoice() {
        int invoicesBefore = count("SELECT COUNT(*) FROM avlija.dbo.invoice");
        reverseBill(41);

        ResponseEntity<Map> r = post("/invoice/save-by-ids?target_date=" + DATE +
                "&bill_ids=41&total=1000&client_id=rev-save");
        assertReversed(r, null);
        assertEquals(Collections.singletonList(41), missingIds(r));
        assertEquals(invoicesBefore, count("SELECT COUNT(*) FROM avlija.dbo.invoice"),
                "no invoice may be created for a reversed bill");
        assertEquals(0, count("SELECT COUNT(*) FROM avlija.dbo.invoice_bill WHERE billid = 41"),
                "no link may be created for a reversed bill");
    }

    @Test
    void updateByIdsRejectsReversedBillAndLeavesInvoiceUntouched() {
        ResponseEntity<Map> saved = post("/invoice/save-by-ids?target_date=" + DATE +
                "&bill_ids=42&total=1000&client_id=rev-update");
        assertEquals(HttpStatus.OK, saved.getStatusCode());
        int invoiceId = (Integer) saved.getBody().get("id");

        reverseBill(43);
        ResponseEntity<Map> r = post("/invoice/update-by-ids?invoice_id=" + invoiceId +
                "&bill_ids=42&bill_ids=43&total=2000&client_id=rev-update");
        assertReversed(r, null);
        assertEquals(Collections.singletonList(43), missingIds(r));

        // unlink/total update must not have run: the invoice still holds only bill 42, total 1000
        assertEquals(1, count("SELECT COUNT(*) FROM avlija.dbo.invoice_bill " +
                "WHERE invoiceid = " + invoiceId + " AND billid = 42"));
        assertEquals(0, count("SELECT COUNT(*) FROM avlija.dbo.invoice_bill " +
                "WHERE invoiceid = " + invoiceId + " AND billid = 43"));
        Object total = jdbc.queryForObject(
                "SELECT total FROM avlija.dbo.invoice WHERE id = " + invoiceId, Object.class);
        assertEquals(1000.0, ((Number) total).doubleValue(), 0.001);

        http.delete("/invoice/" + invoiceId);
    }

    @Test
    void saveByNumbersRejectsReversedBillAndNamesItsNumber() {
        int invoicesBefore = count("SELECT COUNT(*) FROM avlija.dbo.invoice");
        reverseBill(41);   // waiter 2, bill number 11

        ResponseEntity<Map> r = post("/invoice/save?target_date=" + DATE +
                "&waiter_id=2&total=2000&bill_numbers=11&bill_numbers=12");
        assertReversed(r, "11");
        assertEquals(Collections.singletonList(11), missingNumbers(r));
        assertEquals(Collections.emptyList(), missingIds(r));
        assertEquals(invoicesBefore, count("SELECT COUNT(*) FROM avlija.dbo.invoice"),
                "no invoice may be created for a reversed bill");
    }

    @Test
    void summaryByNumbersRejectsReversedBillAndNamesItsNumber() {
        reverseBill(44);   // waiter 2, bill number 14

        ResponseEntity<Map> r = http.getForEntity("/bills/summary?target_date=" + DATE +
                "&waiter_id=2&bill_numbers=14&bill_numbers=15", Map.class);
        assertReversed(r, "14");
        assertEquals(Collections.singletonList(14), missingNumbers(r));

        // the surviving bill still summarizes
        List<?> ok = http.getForObject("/bills/summary?target_date=" + DATE +
                "&waiter_id=2&bill_numbers=15", List.class);
        assertEquals(2, ok.size());
    }
}
