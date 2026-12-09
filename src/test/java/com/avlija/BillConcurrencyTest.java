package com.avlija;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Two (or more) users against the real controllers/services/SQL, on the in-memory "mock" database
 * (see src/test/resources). Each test uses its own bill ids, so tests don't interfere.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("mock")
class BillConcurrencyTest {

    private static final String DATE = "2026-12-08";

    @Autowired TestRestTemplate http;
    @Autowired JdbcTemplate jdbc;

    private ResponseEntity<Map> post(String path) { return http.postForEntity(path, null, Map.class); }

    private ResponseEntity<Map> lock(int billId, String client) {
        return post("/bills/lock?bill_id=" + billId + "&client_id=" + client);
    }

    private ResponseEntity<Map> save(String client, int... billIds) {
        StringBuilder q = new StringBuilder("/invoice/save-by-ids?target_date=" + DATE + "&total=1000&client_id=" + client);
        for (int id : billIds) q.append("&bill_ids=").append(id);
        return post(q.toString());
    }

    private ResponseEntity<Map> update(int invoiceId, String client, int... billIds) {
        StringBuilder q = new StringBuilder("/invoice/update-by-ids?invoice_id=" + invoiceId + "&total=1000&client_id=" + client);
        for (int id : billIds) q.append("&bill_ids=").append(id);
        return post(q.toString());
    }

    private int linkCount(int billId) {
        return jdbc.queryForObject("SELECT COUNT(*) FROM avlija.dbo.invoice_bill WHERE billid = ?", Integer.class, billId);
    }

    private static void assertInUseMessage(ResponseEntity<Map> r) {
        assertEquals(HttpStatus.CONFLICT, r.getStatusCode());
        assertTrue(String.valueOf(r.getBody().get("message")).contains("već u upotrebi u drugom grupnom računu"),
                "Serbian message expected, got: " + r.getBody());
    }

    @Test
    void existingSqlRunsOnMockDatabase() {
        assertEquals(DATE, http.getForObject("/bills/active-audit", Map.class).get("date"));
        assertEquals(DATE, http.getForObject("/bills/max-date", Map.class).get("max_date"));
        assertEquals(java.util.Arrays.asList(1, 2),
                http.getForObject("/bills/waiters?target_date=" + DATE, Map.class).get("waiters"));
        assertTrue(((List<?>) http.getForObject("/bills/validate?target_date=" + DATE + "&waiter_id=1&bill_numbers=1&bill_numbers=999", Map.class)
                .get("missing")).contains(999));
        Integer id = (Integer) http.getForObject("/bills/resolve?target_date=" + DATE + "&waiter_id=2&bill_number=5", Map.class).get("id");
        assertEquals(35, id.intValue());
        List<?> summary = http.getForObject("/bills/summary-by-ids?bill_ids=35", List.class);
        assertEquals(2, summary.size());
        assertNotNull(http.getForObject("/invoice/next-number?target_date=" + DATE, Map.class).get("number"));
    }

    @Test
    void secondUserCannotSelectBillHeldByFirstUser() {
        assertEquals(HttpStatus.OK, lock(1, "userA").getStatusCode());
        ResponseEntity<Map> b = lock(1, "userB");
        assertEquals(HttpStatus.CONFLICT, b.getStatusCode());
        assertTrue(String.valueOf(b.getBody().get("message")).contains("već u upotrebi"));
        assertEquals(HttpStatus.OK, lock(1, "userA").getStatusCode(), "owner may re-lock");
    }

    @Test
    void billBecomesAvailableAgainWhenFirstUserReleasesIt() {
        lock(2, "userA");
        assertEquals(HttpStatus.CONFLICT, lock(2, "userB").getStatusCode());
        post("/bills/unlock?client_id=userA&bill_ids=2");
        assertEquals(HttpStatus.OK, lock(2, "userB").getStatusCode());
        post("/bills/unlock?client_id=userB");
    }

    @Test
    void secondUserCannotSaveBillHeldByFirstUser() {
        lock(3, "userA");
        assertInUseMessage(save("userB", 3));
        assertEquals(0, linkCount(3));
    }

    @Test
    void billCannotBeSavedTwiceEvenAfterFirstUserReleasedIt() {
        lock(4, "userA");
        ResponseEntity<Map> first = save("userA", 4);
        assertEquals(HttpStatus.OK, first.getStatusCode());
        assertEquals(1, linkCount(4));

        // reservation was released on save; the bill is now blocked because it is in an invoice,
        // and the rejection names that grupni račun (number + date)
        ResponseEntity<Map> rejected = save("userB", 4);
        assertEquals(HttpStatus.CONFLICT, rejected.getStatusCode());
        String msg = String.valueOf(rejected.getBody().get("message"));
        assertTrue(msg.contains("Račun 4 je već u grupnom računu " + first.getBody().get("number")),
                "message should name the grupni račun, got: " + msg);
        assertTrue(msg.contains("za datum 08.12.2026"), "message should name the date, got: " + msg);
        assertEquals(1, linkCount(4));
        assertEquals(first.getBody().get("number"),
                http.getForObject("/bills/check-linked?target_date=" + DATE + "&waiter_id=1&bill_number=4", Map.class).get("invoice_number"));
        assertEquals(HttpStatus.OK, lock(4, "userB").getStatusCode(), "reservation itself is free again after save");
    }

    @Test
    void saveReacquiresAnExpiredReservation() {
        // nobody holds bill 5 (as if userA's reservation expired); userA saves anyway and wins it
        assertEquals(HttpStatus.OK, save("userA", 5).getStatusCode());
        assertEquals(1, linkCount(5));
    }

    @Test
    void concurrentSavesOfSameBillOnlyOneSucceeds() throws Exception {
        int users = 8;
        ExecutorService pool = Executors.newFixedThreadPool(users);
        CountDownLatch start = new CountDownLatch(1);
        List<Future<HttpStatus>> results = new ArrayList<>();
        for (int i = 0; i < users; i++) {
            final String client = "racer" + i;
            results.add(pool.submit((Callable<HttpStatus>) () -> {
                start.await();
                return save(client, 6, 7).getStatusCode();
            }));
        }
        start.countDown();
        int ok = 0, conflict = 0;
        for (Future<HttpStatus> f : results) {
            HttpStatus s = f.get();
            if (s == HttpStatus.OK) ok++; else if (s == HttpStatus.CONFLICT) conflict++;
        }
        pool.shutdown();
        assertEquals(1, ok, "exactly one save may succeed");
        assertEquals(users - 1, conflict);
        assertEquals(1, linkCount(6));
        assertEquals(1, linkCount(7));
    }

    @Test
    void editingAnInvoiceKeepsItsOwnBillsButRejectsBillsTakenByOthers() {
        lock(8, "userA");
        ResponseEntity<Map> saved = save("userA", 8);
        int invoiceId = (Integer) saved.getBody().get("id");

        assertEquals(HttpStatus.OK, update(invoiceId, "userA", 8).getStatusCode(), "own bill is not 'elsewhere'");

        lock(9, "userB");
        assertInUseMessage(update(invoiceId, "userA", 8, 9));
        assertEquals(0, linkCount(9));

        post("/bills/unlock?client_id=userB");
        assertEquals(HttpStatus.OK, update(invoiceId, "userA", 8, 9).getStatusCode());
        assertEquals(1, linkCount(9));
    }

    @Test
    void billListMarksBillsHeldByOthersAndRejectionNamesTheBill() {
        lock(20, "userA");   // bill id 20 = number 20 of waiter 1

        java.util.function.Function<String, Boolean> lockedFor = client -> {
            ResponseEntity<Map> r = http.getForEntity(
                    "/bills/by-waiter?target_date=" + DATE + "&waiter_id=1&client_id=" + client, Map.class);
            for (Object o : (List<?>) r.getBody().get("bills")) {
                Map<?, ?> b = (Map<?, ?>) o;
                if (((Integer) b.get("number")) == 20) return (Boolean) b.get("locked");
            }
            throw new AssertionError("bill 20 missing from list");
        };
        assertEquals(true, lockedFor.apply("userB"), "other user sees it as in use");
        assertEquals(false, lockedFor.apply("userA"), "holder does not");

        ResponseEntity<Map> r = save("userB", 19, 20);
        assertEquals(HttpStatus.CONFLICT, r.getStatusCode());
        assertEquals("Račun 20 je već u upotrebi u drugom grupnom računu.", r.getBody().get("message"));
    }
}
