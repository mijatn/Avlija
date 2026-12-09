package com.avlija.service;

import com.avlija.model.BillSummary;
import com.avlija.repository.BillRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;

@Service
public class BillService {

    private static final Logger log = LoggerFactory.getLogger(BillService.class);

    private final BillRepository billRepository;

    public BillService(BillRepository billRepository) {
        this.billRepository = billRepository;
    }

    public List<BillSummary> getSummary(String targetDate, int waiterId, List<Integer> billNumbers, String racunDate) {
        log.debug("Getting bill summary for date={} waiter={} bills={} racun={}", targetDate, waiterId, billNumbers, racunDate);
        List<Integer> missing = getMissingBillNumbers(targetDate, waiterId, billNumbers, racunDate);
        if (!missing.isEmpty()) {
            throw new BillReversedException(Collections.<Integer>emptyList(), missing);
        }
        List<BillSummary> result = billRepository.getSummary(targetDate, waiterId, billNumbers, racunDate);
        log.debug("Found {} article rows", result.size());
        return result;
    }

    public List<Integer> getMissingBillNumbers(String targetDate, int waiterId, List<Integer> billNumbers, String racunDate) {
        log.debug("Validating bill numbers for date={} waiter={} bills={} racun={}", targetDate, waiterId, billNumbers, racunDate);
        List<Integer> found = billRepository.findExistingBillNumbers(targetDate, waiterId, billNumbers, racunDate);
        List<Integer> missing = new ArrayList<>();
        for (int num : billNumbers) {
            if (!found.contains(num)) missing.add(num);
        }
        if (!missing.isEmpty()) {
            log.warn("Missing bill numbers for date={} waiter={}: {}", targetDate, waiterId, missing);
        }
        return missing;
    }

    public String getMaxDate() {
        String date = billRepository.getMaxDate();
        log.debug("Max bill date: {}", date);
        return date;
    }

    public String getActiveNightAuditDate() {
        String date = billRepository.getActiveNightAuditDate();
        log.debug("Active night audit date: {}", date);
        return date;
    }

    public Integer getInvoiceNumberForBill(String targetDate, int waiterId, int billNumber, String racunDate) {
        log.debug("Checking if bill {} waiter {} on {} is already linked", billNumber, waiterId, targetDate);
        Integer invoiceNumber = billRepository.getInvoiceNumberForBill(targetDate, waiterId, billNumber, racunDate);
        if (invoiceNumber != null) {
            log.info("Bill {} waiter {} on {} is already linked to invoice #{}", billNumber, waiterId, targetDate, invoiceNumber);
        }
        return invoiceNumber;
    }

    public java.math.BigDecimal getBillTotal(String targetDate, int waiterId, int billNumber, String racunDate) {
        log.debug("Getting total for bill {} waiter {} on {}", billNumber, waiterId, targetDate);
        return billRepository.getBillTotal(targetDate, waiterId, billNumber, racunDate);
    }

    public Integer resolveBillId(String targetDate, int waiterId, int billNumber, String racunDate) {
        log.debug("Resolving bill ID for date={} waiter={} number={} racun={}", targetDate, waiterId, billNumber, racunDate);
        return billRepository.resolveBillId(targetDate, waiterId, billNumber, racunDate);
    }

    public List<BillSummary> getSummaryByIds(List<Integer> billIds) {
        log.debug("Getting bill summary by IDs: {}", billIds);
        assertBillsExist(billIds);
        return billRepository.getSummaryByIds(billIds);
    }

    /**
     * Rejects the request if any bill no longer exists: the POS reverses (deletes) bills, so a
     * bill selected earlier in the session may be gone by the time the summary/print runs.
     */
    public void assertBillsExist(List<Integer> billIds) {
        if (billIds == null || billIds.isEmpty()) return;
        List<Integer> existing = billRepository.findExistingBillIds(billIds);
        List<Integer> missing = new ArrayList<>();
        for (Integer id : billIds) {
            if (!existing.contains(id)) missing.add(id);
        }
        if (!missing.isEmpty()) {
            log.warn("Rejected: bill ids {} were reversed (deleted) by the POS", missing);
            throw new BillReversedException(missing, Collections.<Integer>emptyList());
        }
    }

    public List<Integer> getBillIdsByNumbers(String targetDate, int waiterId, List<Integer> billNumbers, String racunDate) {
        log.debug("Resolving bill IDs for date={} waiter={} numbers={}", targetDate, waiterId, billNumbers);
        return billRepository.getBillIdsByNumbers(targetDate, waiterId, billNumbers, racunDate);
    }

    public List<Map<String, Object>> getBillsByDateAndWaiter(String targetDate, int waiterId, String racunDate) {
        log.debug("Resolving bills for date={} waiter={} racun={}", targetDate, waiterId, racunDate);
        List<Map<String, Object>> bills = billRepository.getBillsByDateAndWaiter(targetDate, waiterId, racunDate);
        log.debug("Found {} bill(s) for {} waiter={}", bills.size(), targetDate, waiterId);
        return bills;
    }

    public List<Integer> getWaitersByDate(String targetDate, String racunDate) {
        log.debug("Resolving waiters with bills for date={} racun={}", targetDate, racunDate);
        List<Integer> waiters = billRepository.getWaitersByDate(targetDate, racunDate);
        log.debug("Found {} waiter(s) with bills on {}", waiters.size(), targetDate);
        return waiters;
    }
}