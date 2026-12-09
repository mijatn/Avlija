package com.avlija.controller;

import com.avlija.model.BillSummary;
import com.avlija.service.BillLockService;
import com.avlija.service.BillService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/bills")
@CrossOrigin(origins = "*")
public class BillController {

    private static final Logger log = LoggerFactory.getLogger(BillController.class);

    private final BillService billService;
    private final BillLockService billLockService;

    public BillController(BillService billService, BillLockService billLockService) {
        this.billService = billService;
        this.billLockService = billLockService;
    }

    /** Reserves a bill for the client; 409 if another client already holds it. */
    @PostMapping("/lock")
    public ResponseEntity<Map<String, Object>> lockBill(
            @RequestParam("bill_id") int billId,
            @RequestParam("client_id") String clientId) {
        boolean locked = billLockService.tryLock(billId, clientId);
        log.debug("POST /bills/lock bill={} client={} -> {}", billId, clientId, locked);
        Map<String, Object> result = new HashMap<>();
        result.put("locked", locked);
        if (!locked) {
            result.put("message", "Račun je već u upotrebi u drugom grupnom računu.");
        }
        return ResponseEntity.status(locked ? HttpStatus.OK : HttpStatus.CONFLICT).body(result);
    }

    /** Releases the client's reservations on the given bills, or all of them when bill_ids is omitted. */
    @PostMapping("/unlock")
    public void unlockBills(
            @RequestParam("client_id") String clientId,
            @RequestParam(value = "bill_ids", required = false) List<Integer> billIds) {
        log.debug("POST /bills/unlock client={} ids={}", clientId, billIds);
        billLockService.unlock(clientId, billIds);
    }

    @PostMapping("/heartbeat")
    public void heartbeat(@RequestParam("client_id") String clientId) {
        billLockService.heartbeat(clientId);
    }

    @GetMapping("/resolve")
    public Map<String, Object> resolveBill(
            @RequestParam("target_date") String targetDate,
            @RequestParam("waiter_id") int waiterId,
            @RequestParam("bill_number") int billNumber,
            @RequestParam(value = "racun_date", required = false) String racunDate) {
        log.debug("GET /bills/resolve date={} waiter={} bill={} racun={}", targetDate, waiterId, billNumber, racunDate);
        Integer id = billService.resolveBillId(targetDate, waiterId, billNumber, racunDate);
        Map<String, Object> result = new HashMap<>();
        result.put("id", id);
        return result;
    }

    @GetMapping("/summary-by-ids")
    public List<BillSummary> getSummaryByIds(
            @RequestParam("bill_ids") List<Integer> billIds) {
        log.info("GET /bills/summary-by-ids ids={}", billIds);
        return billService.getSummaryByIds(billIds);
    }

    @GetMapping("/summary")
    public List<BillSummary> getSummary(
            @RequestParam("target_date") String targetDate,
            @RequestParam("waiter_id") int waiterId,
            @RequestParam("bill_numbers") List<Integer> billNumbers,
            @RequestParam(value = "racun_date", required = false) String racunDate) {
        log.info("GET /bills/summary date={} waiter={} bills={} racun={}", targetDate, waiterId, billNumbers, racunDate);
        return billService.getSummary(targetDate, waiterId, billNumbers, racunDate);
    }

    @GetMapping("/validate")
    public Map<String, Object> validate(
            @RequestParam("target_date") String targetDate,
            @RequestParam("waiter_id") int waiterId,
            @RequestParam("bill_numbers") List<Integer> billNumbers,
            @RequestParam(value = "racun_date", required = false) String racunDate) {
        log.debug("GET /bills/validate date={} waiter={} bills={} racun={}", targetDate, waiterId, billNumbers, racunDate);
        List<Integer> missing = billService.getMissingBillNumbers(targetDate, waiterId, billNumbers, racunDate);
        Map<String, Object> result = new HashMap<>();
        result.put("missing", missing);
        return result;
    }

    @GetMapping("/max-date")
    public Map<String, String> getMaxDate() {
        log.debug("GET /bills/max-date");
        Map<String, String> result = new HashMap<>();
        result.put("max_date", billService.getMaxDate());
        return result;
    }

    @GetMapping("/active-audit")
    public Map<String, String> getActiveAudit() {
        log.debug("GET /bills/active-audit");
        Map<String, String> result = new HashMap<>();
        result.put("date", billService.getActiveNightAuditDate());
        return result;
    }

    @GetMapping("/check-linked")
    public Map<String, Object> checkLinked(
            @RequestParam("target_date") String targetDate,
            @RequestParam("waiter_id") int waiterId,
            @RequestParam("bill_number") int billNumber,
            @RequestParam(value = "racun_date", required = false) String racunDate) {
        log.debug("GET /bills/check-linked date={} waiter={} bill={} racun={}", targetDate, waiterId, billNumber, racunDate);
        Integer invoiceNumber = billService.getInvoiceNumberForBill(targetDate, waiterId, billNumber, racunDate);
        Map<String, Object> result = new HashMap<>();
        result.put("invoice_number", invoiceNumber);
        return result;
    }

    @GetMapping("/waiters")
    public Map<String, Object> getWaitersByDate(
            @RequestParam("target_date") String targetDate,
            @RequestParam(value = "racun_date", required = false) String racunDate) {
        log.debug("GET /bills/waiters date={} racun={}", targetDate, racunDate);
        List<Integer> waiters = billService.getWaitersByDate(targetDate, racunDate);
        Map<String, Object> result = new HashMap<>();
        result.put("waiters", waiters);
        return result;
    }

    @GetMapping("/by-waiter")
    public Map<String, Object> getBillsByDateAndWaiter(
            @RequestParam("target_date") String targetDate,
            @RequestParam("waiter_id") int waiterId,
            @RequestParam(value = "racun_date", required = false) String racunDate,
            @RequestParam(value = "client_id", required = false) String clientId) {
        log.debug("GET /bills/by-waiter date={} waiter={} racun={}", targetDate, waiterId, racunDate);
        List<Map<String, Object>> bills = billService.getBillsByDateAndWaiter(targetDate, waiterId, racunDate);
        // "locked" = reserved by someone other than the caller, so the picker can grey the bill out
        for (Map<String, Object> bill : bills) {
            bill.put("locked", !billLockService.lockedByOthers(
                    java.util.Collections.singletonList((Integer) bill.get("id")), clientId).isEmpty());
        }
        Map<String, Object> result = new HashMap<>();
        result.put("bills", bills);
        return result;
    }

    @GetMapping("/total")
    public Map<String, Object> getBillTotal(
            @RequestParam("target_date") String targetDate,
            @RequestParam("waiter_id") int waiterId,
            @RequestParam("bill_number") int billNumber,
            @RequestParam(value = "racun_date", required = false) String racunDate) {
        log.debug("GET /bills/total date={} waiter={} bill={} racun={}", targetDate, waiterId, billNumber, racunDate);
        java.math.BigDecimal total = billService.getBillTotal(targetDate, waiterId, billNumber, racunDate);
        Map<String, Object> result = new HashMap<>();
        result.put("total", total);
        return result;
    }
}